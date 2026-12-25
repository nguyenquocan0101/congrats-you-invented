#!/usr/bin/env node
// Turns script.<lang>.json into timing.<lang>.json: when every word is spoken, when every cue falls, and
// which words stand together in a caption. Without a voice the times are estimated from the syllables; with a
// words file (the word times of a recorded voice) they are the real ones.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Turn a script into the timing file that the page and the sound script read.

  node tools/timing.mjs script.en.json [script.vi.json ...]
      no voice yet: times are estimated from the syllables -> timing.en.json next to each script
  node tools/timing.mjs script.en.json words=words.json
      times of a recorded voice: a list of { word, start, end }, or Whisper's JSON with word timestamps

  Script: { "lang": "en", "rate": 5, "syllables": { "UV": 2 }, "tail": 1.5, "strings": { "title": "SIPHON" },
            "lines": [{ "id": "tank", "text": "Say you keep a *crab* in a glass tank.", "gap": 0.25,
                        "cues": { "tankIn": "glass", "secondA": "a#2" } }] }
  A line may have its own "rate" (syllables per second without a voice; slower for the congratulation).
  *...* = yellow words. | = caption break; a line that has one is divided only where you put them.
  Paths are relative to the starter folder.`;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_RATE = 5; // syllables per second
const DEFAULT_GAP = 0.25; // seconds of silence after a line
const DEFAULT_TAIL = 1.5; // seconds of film after the last word
const COMMA_PAUSE = 0.2; // seconds, inside a line
const STOP_PAUSE = 0.35; // seconds, after . ! ? … inside a line
const MIN_MATCHED = 0.7; // share of the script's words that must be found in the voice
const MIN_WORD = 0.08; // seconds kept for a word that the recogniser missed between two others

/** Words per caption, letters that still fit at nearly full size, longest word that may not dangle. */
const CAPTION_RULES = {
  vi: { min: 2, max: 4, letters: 16, shortWord: 2 },
  other: { min: 2, max: 3, letters: 16, shortWord: 3 },
};
const CAPTION_AFTER_LINE = 0.22; // seconds a caption stays after the last word of its line
const CAPTION_AFTER_FILM = 0.5; // the same for the last line

/** An error that the user can act on; printed without a stack. */
class Stop extends Error {}

const round = (seconds) => Math.round(seconds * 1000) / 1000;

// ── Words ──────────────────────────────────────────────────────────────────────────────────────────────────

/** "tank," -> "tank": the word as a caption shows it. Signs that are read aloud stay (50%, $5, -3). */
const bare = (word) => word.replace(/^[^\p{L}\p{N}$€£₫+−-]+|[^\p{L}\p{N}%°$€£₫+]+$/gu, '');

/** "Don't," -> "dont": the form in which words are compared. */
const comparable = (word) =>
  word
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Syllables of an English word: groups of vowels, without the silent e of "tube", "tubes" and "filled". */
function englishSyllables(word) {
  const letters = word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z]/g, '');
  const groups = letters.match(/[aeiouy]+/g)?.length ?? 0;
  if (!groups) return /^\p{Lu}+$/u.test(word) ? word.length : 1; // PVC is spelled out, "hmm" is not
  const silentEnd =
    /[^aeiouy]e$/.test(letters) && !/[^aeiouy]le$/.test(letters)
      ? 1
      : /[^aeiouytd]ed$/.test(letters) || /[^aeiouyszxcg]es$/.test(letters.replace(/[sc]hes$/, ''))
        ? 1
        : 0;
  return Math.max(1, groups - silentEnd);
}

function countSyllables(word, script) {
  const known = script.syllableOf.get(comparable(word));
  if (known !== undefined) return known;
  if (/\p{N}/u.test(word)) return null;
  if (script.lang === 'vi') return 1;
  return word
    .split(/[-–/]/)
    .filter(Boolean)
    .reduce((sum, part) => sum + englishSyllables(part), 0);
}

// ── Script ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Splits a line into its spoken words.
 * @returns {{ text, yellow: boolean, phrase: number, breakAfter: boolean }[]} phrase numbers the *…* groups,
 *   0 = none; breakAfter is a | behind the word.
 */
function parseLine(text, id) {
  const words = [];
  let phrase = 0;
  let inside = false;
  for (const token of text.normalize('NFC').replaceAll('|', ' | ').split(/\s+/).filter(Boolean)) {
    if (token === '|') {
      if (words.length) words.at(-1).breakAfter = true;
      continue;
    }
    let plain = '';
    let yellow = false;
    for (const character of token) {
      if (character === '*') {
        inside = !inside;
        if (inside) phrase++;
      } else {
        plain += character;
        yellow ||= inside && /[\p{L}\p{N}]/u.test(character);
      }
    }
    if (comparable(plain))
      words.push({ text: plain, yellow, phrase: yellow ? phrase : 0, breakAfter: false });
    else if (plain && words.length) words.at(-1).text += plain; // a dash is a pause, not a word
  }
  if (inside) throw new Stop(`Line "${id}" has a * without its partner.`);
  if (!words.length) throw new Stop(`Line "${id}" has no words.`);
  return words;
}

/** Finds "word" or "word#2" in a line and returns the word's index. */
function findCue(name, target, line) {
  const [, word, count = '1'] = /^(.*?)(?:#(\d+))?$/s.exec(target);
  const places = line.words.flatMap((w, i) => (comparable(w.text) === comparable(word) ? [i] : []));
  const place = places[Number(count) - 1];
  if (place === undefined) {
    const found = places.length ? `it is there only ${places.length} time(s)` : 'it is not in the line';
    const words = line.words.map((w) => bare(w.text)).join(' ');
    throw new Stop(`Cue "${name}" of line "${line.id}" points to "${target}", but ${found}: ${words}`);
  }
  return place;
}

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    throw new Stop(`Cannot read ${file}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Stop(`${file} is not valid JSON: ${error.message}`);
  }
}

function readScript(file) {
  const raw = readJson(file);
  if (!raw.lang) throw new Stop(`${file} has no "lang".`);
  if (!Array.isArray(raw.lines) || !raw.lines.length) throw new Stop(`${file} has no "lines".`);
  const script = {
    file,
    lang: raw.lang,
    rate: raw.rate ?? DEFAULT_RATE,
    tail: raw.tail ?? DEFAULT_TAIL,
    strings: raw.strings ?? {},
    syllableOf: new Map(Object.entries(raw.syllables ?? {}).map(([word, n]) => [comparable(word), n])),
    lines: [],
    cues: new Map(), // name -> word
  };
  const ids = new Set();
  raw.lines.forEach((entry, i) => {
    if (!entry.id || ids.has(entry.id)) throw new Stop(`${file}: line ${i + 1} needs an "id" of its own.`);
    if (!entry.text) throw new Stop(`${file}: line "${entry.id}" has no "text".`);
    ids.add(entry.id);
    const rate = entry.rate ?? script.rate;
    if (!(rate > 0)) throw new Stop(`${file}: "rate" must be syllables per second, more than 0.`);
    const line = {
      id: entry.id,
      gap: entry.gap ?? DEFAULT_GAP,
      rate,
      words: parseLine(entry.text, entry.id),
    };
    for (const [name, target] of Object.entries(entry.cues ?? {})) {
      if (script.cues.has(name)) throw new Stop(`${file}: the cue "${name}" is defined twice.`);
      script.cues.set(name, line.words[findCue(name, target, line)]);
    }
    script.lines.push(line);
  });
  return script;
}

/** One scene serves all languages, so every script must define the same cues and strings. */
function compareScripts(scripts) {
  const namesOf = { cues: (s) => [...s.cues.keys()], strings: (s) => Object.keys(s.strings) };
  for (const [kind, names] of Object.entries(namesOf)) {
    const all = new Set(scripts.flatMap(names));
    for (const script of scripts) {
      const missing = [...all].filter((name) => !names(script).includes(name));
      if (missing.length)
        throw new Stop(`${script.file} lacks ${kind} of the other script: ${missing.join(', ')}`);
    }
  }
}

// ── Times without a voice ──────────────────────────────────────────────────────────────────────────────────

function pauseAfter(word) {
  const end = /[^\p{L}\p{N}]*$/u.exec(word)[0];
  if (/[.!?…]/.test(end)) return STOP_PAUSE;
  return /[,;:–—]/.test(end) || / ?-$/.test(end) ? COMMA_PAUSE : 0;
}

function estimateTimes(script) {
  const unknown = new Set();
  let t = 0;
  for (const line of script.lines) {
    line.words.forEach((word, i) => {
      const syllables = countSyllables(bare(word.text), script);
      if (syllables === null) unknown.add(bare(word.text));
      word.start = t;
      word.end = t += syllables / line.rate;
      t += i < line.words.length - 1 ? pauseAfter(word.text) : line.gap;
    });
  }
  if (unknown.size) {
    const example = [...unknown].map((word) => `"${word}": ?`).join(', ');
    throw new Stop(
      `${script.file}: how many syllables do these numbers have? Add "syllables": { ${example} }`,
    );
  }
}

// ── Times of a recorded voice ──────────────────────────────────────────────────────────────────────────────

/** Accepts a list of { word, start, end }, Whisper's { segments: [{ words }] }, or { words }. */
function readHeardWords(file) {
  const raw = readJson(file);
  const list = Array.isArray(raw)
    ? raw
    : (raw.words ?? raw.segments?.flatMap((segment) => segment.words ?? []));
  const heard = (list ?? [])
    .filter((w) => typeof w.word === 'string' && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({ key: comparable(w.word), start: w.start, end: Math.max(w.start, w.end) }))
    .filter((w) => w.key);
  if (!heard.length) {
    throw new Stop(
      `${file} has no words with times. Run Whisper with word timestamps (--word_timestamps True).`,
    );
  }
  return heard;
}

/** Longest common subsequence. @returns {[number, number][]} pairs of indices, in order. */
function matchWords(script, heard) {
  const length = Array.from({ length: script.length + 1 }, () => new Uint16Array(heard.length + 1));
  for (let i = script.length - 1; i >= 0; i--) {
    for (let j = heard.length - 1; j >= 0; j--) {
      length[i][j] =
        script[i] === heard[j] ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < script.length && j < heard.length;) {
    if (script[i] === heard[j]) pairs.push([i++, j++]);
    else if (length[i + 1][j] >= length[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Shares the time from start to end among the words by their syllables. */
function spreadWords(words, start, end, syllables) {
  const total = words.reduce((sum, word) => sum + syllables(word), 0);
  let t = start;
  for (const word of words) {
    word.start = t;
    word.end = t += ((end - start) * syllables(word)) / total;
  }
}

function takeVoiceTimes(script, heard) {
  const words = script.lines.flatMap((line) => line.words.map((word) => ({ word, line: line.id })));
  const pairs = matchWords(
    words.map(({ word }) => comparable(word.text)),
    heard.map((w) => w.key),
  );
  const matched = new Set(pairs.map(([i]) => i));
  const missed = words.filter((_, i) => !matched.has(i));
  console.log(`Matched ${pairs.length} of ${words.length} words with the voice.`);
  if (pairs.length < MIN_MATCHED * words.length) {
    throw new Stop(
      `Fewer than ${MIN_MATCHED * 100} % of the words match. Is this the voice of ${script.file}?`,
    );
  }
  if (missed.length) {
    const list = missed.map(({ word, line }) => `${bare(word.text)} (${line})`);
    console.log(`Heard differently or not at all, placed between their neighbours: ${list.join(', ')}`);
  }

  for (const [i, j] of pairs) Object.assign(words[i].word, { start: heard[j].start, end: heard[j].end });
  const syllables = (word) => countSyllables(bare(word.text), script) ?? 2;
  const ends = [[-1, -1], ...pairs, [words.length, heard.length]];
  for (let n = 1; n < ends.length; n++) {
    const [previous, heardBefore] = ends[n - 1];
    const [next, heardAfter] = ends[n];
    const gap = words.slice(previous + 1, next).map(({ word }) => word);
    if (!gap.length) continue;
    const misheard = heard.slice(heardBefore + 1, heardAfter);
    if (misheard.length === gap.length) {
      gap.forEach((word, k) => Object.assign(word, { start: misheard[k].start, end: misheard[k].end }));
    } else if (misheard.length) {
      spreadWords(gap, misheard[0].start, misheard.at(-1).end, syllables);
    } else {
      spreadIntoSilence(gap, words[previous]?.word, words[next]?.word, syllables, script.rate);
    }
  }
}

/** Places words for which the recogniser heard nothing at all; before and after are the words around them. */
function spreadIntoSilence(gap, before, after, syllables, rate) {
  const natural = gap.reduce((sum, word) => sum + syllables(word), 0) / rate;
  if (!before) return spreadWords(gap, Math.max(0, after.start - natural), after.start, syllables);
  if (!after) return spreadWords(gap, before.end, before.end + natural, syllables);
  const needed = MIN_WORD * gap.length;
  if (after.start - before.end < needed) {
    // No room: the recogniser gave their time to the word before, so take some of it back.
    before.end = Math.max((before.start + before.end) / 2, after.start - needed);
  }
  return spreadWords(gap, before.end, Math.max(before.end, after.start), syllables);
}

// ── Captions ───────────────────────────────────────────────────────────────────────────────────────────────

const endsWithPunctuation = (word) => pauseAfter(word) > 0;

/** How bad words[from … to - 1] would be as one caption; Infinity = not allowed. */
function captionCost(words, from, to, rules) {
  const caption = words.slice(from, to);
  if (caption.length > rules.max) return Infinity;
  const texts = caption.map((word) => bare(word.text));
  const letters = texts.join(' ').length;
  const last = caption.at(-1);
  const next = words[to];
  let cost = 1 + 0.3 * (rules.max - caption.length); // fuller captions, so fewer of them
  if (caption.length < rules.min) cost += next || from ? 4 : 0;
  if (caption.length < rules.min && letters <= rules.shortWord) cost += 3; // one lonely short word
  cost += Math.max(0, letters - rules.letters) * 0.5;
  if (next) {
    if (texts.at(-1).length <= rules.shortWord) cost += 1.2; // "a", "of", "và" belong to what follows
    if (last.phrase && last.phrase === next.phrase) cost += phraseFits(words, last.phrase, rules) ? 100 : 2;
  }
  return cost;
}

function phraseFits(words, phrase, rules) {
  return words.filter((word) => word.phrase === phrase).length <= rules.max;
}

/** Cuts words between two punctuation marks into captions with the lowest total cost. */
function divide(words, rules) {
  const best = [{ cost: 0, from: 0 }];
  for (let to = 1; to <= words.length; to++) {
    best[to] = { cost: Infinity, from: to - 1 };
    for (let from = Math.max(0, to - rules.max); from < to; from++) {
      const cost = best[from].cost + captionCost(words, from, to, rules);
      if (cost < best[to].cost) best[to] = { cost, from };
    }
  }
  const captions = [];
  for (let to = words.length; to > 0; to = best[to].from) captions.unshift(words.slice(best[to].from, to));
  return captions;
}

/** Starts a new group after every word for which isEnd(word) holds. */
function splitAfter(words, isEnd) {
  const groups = [[]];
  for (const word of words) {
    groups.at(-1).push(word);
    if (isEnd(word)) groups.push([]);
  }
  return groups.filter((group) => group.length);
}

function captionsOfLine(line, rules) {
  if (line.words.some((word) => word.breakAfter)) {
    const captions = splitAfter(line.words, (word) => word.breakAfter);
    for (const caption of captions) {
      const text = caption.map((word) => bare(word.text)).join(' ');
      if (text.length > rules.letters * 1.5) {
        console.log(
          `Note: the caption "${text}" (${line.id}) is long and will be shown small. Add another |`,
        );
      }
    }
    return captions;
  }
  return splitAfter(line.words, (word) => endsWithPunctuation(word.text)).flatMap((part) =>
    divide(part, rules),
  );
}

function makeCaptions(script) {
  const rules = CAPTION_RULES[script.lang] ?? CAPTION_RULES.other;
  const captions = script.lines.flatMap((line) =>
    captionsOfLine(line, rules).map((words) => ({ line, start: words[0].start, words })),
  );
  return captions.map(({ line, start, words }, i) => {
    const next = captions[i + 1];
    const lineEnd = line.words.at(-1).end;
    let end = lineEnd + CAPTION_AFTER_FILM;
    if (next) end = next.line === line ? next.start : Math.min(next.start, lineEnd + CAPTION_AFTER_LINE);
    return {
      start: round(start),
      end: round(end),
      words: words.map((word) => [bare(word.text).toLocaleUpperCase(script.lang), word.yellow]),
    };
  });
}

// ── Output ─────────────────────────────────────────────────────────────────────────────────────────────────

function makeTiming(script, voice) {
  const lastEnd = script.lines.at(-1).words.at(-1).end;
  return {
    lang: script.lang,
    duration: round(lastEnd + script.tail),
    voice,
    strings: script.strings,
    cues: Object.fromEntries([...script.cues].map(([name, word]) => [name, round(word.start)])),
    lines: script.lines.map(({ id, words }) => ({
      id,
      start: round(words[0].start),
      end: round(words.at(-1).end),
      words: words.map((word) => [word.text, round(word.start), round(word.end)]),
    })),
    captions: makeCaptions(script),
  };
}

/** JSON with one line of text per spoken line and per caption, so that it can be read and compared. */
function formatTiming(timing) {
  const entries = Object.entries(timing).map(([key, value]) => {
    if (!Array.isArray(value)) return `  "${key}": ${JSON.stringify(value)}`;
    return `  "${key}": [\n${value.map((item) => `    ${JSON.stringify(item)}`).join(',\n')}\n  ]`;
  });
  return `{\n${entries.join(',\n')}\n}\n`;
}

function outputFile(script) {
  return path.join(path.dirname(script.file), `timing.${script.lang}.json`);
}

function main(argv) {
  if (!argv.length) {
    console.log(USAGE);
    return;
  }
  const wordsFiles = argv
    .filter((argument) => argument.startsWith('words='))
    .map((a) => a.slice('words='.length));
  const files = argv.filter((argument) => !argument.startsWith('words='));
  const unknown = files.find((file) => /^\w+=/.test(file));
  if (unknown) throw new Stop(`Unknown option ${unknown}\n\n${USAGE}`);
  if (!files.length) throw new Stop(`Which script?\n\n${USAGE}`);
  if (wordsFiles.length && files.length > 1)
    throw new Stop('words= belongs to one script. Run them one by one.');

  const scripts = files.map((file) => readScript(path.resolve(ROOT, file)));
  compareScripts(scripts);
  for (const script of scripts) {
    if (wordsFiles.length) takeVoiceTimes(script, readHeardWords(path.resolve(ROOT, wordsFiles[0])));
    else estimateTimes(script);
    const timing = makeTiming(script, wordsFiles.length > 0);
    fs.writeFileSync(outputFile(script), formatTiming(timing));
    const words = timing.lines.reduce((sum, line) => sum + line.words.length, 0);
    const counts = `${timing.lines.length} lines, ${words} words, ${timing.captions.length} captions`;
    const source = timing.voice ? 'times of the voice' : `estimated at ${script.rate} syllables/s`;
    console.log(`${outputFile(script)}  ${timing.duration} s, ${counts}, ${source}`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Stop ? error.message : error);
  process.exitCode = 1;
}
