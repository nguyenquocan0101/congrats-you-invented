# Story and style

How a "Congratulations, you just invented…" film is written and how it looks. The last part says which numbers were
measured and which are only a starting point.

## Contents

1. [The formula](#the-formula)
2. [Writing the sentences](#writing-the-sentences)
3. [Checking the facts](#checking-the-facts)
4. [The picture](#the-picture)
5. [The beat sheet](#the-beat-sheet)
6. [Rhythm](#rhythm)
7. [How sure these numbers are](#how-sure-these-numbers-are)

## The formula

| Part | Seconds | What happens |
|---|---|---|
| Opening | 0–3 | "You did X…" or "If you…". A simple act that anybody could do. The viewer is already in it. |
| First fix | 3–8 | It works. Name it at once: "You just invented the drain." |
| First failure | 8–12 | "But…". The failure is visible. |
| The turn | 12–16 | "Someone as smart as you…" and a better idea. This phrase appears once in the film. |
| Loops | to the end | A fix, its name, "but" a new problem, a better fix. 4–6 loops in all, 2–3 sentences each. |
| Everything works | 3–6 before the end | One sentence that shows the whole thing running. |
| Congratulation | last line | "So congratulations, you just invented the …". The real name, for the first time. |

Why it holds people:

- **They invent small things first.** Every named step is a small win, so the big name at the end feels earned.
- **The hidden name is the only secret.** Do not say it earlier, not in a caption, a label, the first frame or the
  title of the post. When a step has the same name as the final thing, choose another word for the step.
- **Each problem comes from the last fix.** "And another problem is…" breaks the chain. "But now that the pipe holds
  water, everything you drop settles in it" keeps it.

Do not end with "follow for more". The congratulation is the end; one sentence that explains the name is the most you
may add.

### Length

The length decides the form. The syllables are counted at 5 per second, with all pauses and the end of the film.

| Film | Syllables | Form |
|---|---|---|
| 60–120 seconds | about 280 per minute | 12–20 sentences, or a few more when they are very short; 4–6 loops. Example: [long-script.md](long-script.md) |
| about 20 seconds | 80–90 | six sentences, one loop with a first fix that makes it worse. Example: the film in `starter/` |
| about 15 seconds | about 60 | six short lines, one failure, one fix with several parts, no name for the first step |
| about 10 seconds | about 37 | five short lines, one failure, one fix, no name for the first step |

The five lines of the shortest form, with syllables that came out at 9.9 seconds: the act (5), the failure (6), "someone
as smart as you" with the fix (9), the fix at work (5), the congratulation (11). Give the script `"tail": 1.1` and gaps
of 0.1 to 0.2. The congratulation takes almost a third of the time, so choose a short name for the thing.

A script that is a little too long: give it `"rate": 5.5` before you cut words. Viewers can still read that in a film
without a voice, and the English film of the starter has it. Faster than that, the captions fly past.

## Writing the sentences

- Say "you" in every sentence where it fits. The viewer does everything; nobody else is in the story.
- One idea per sentence, mostly 5–15 words. Read it aloud in one breath.
- Verbs you can draw: bends, leaks, falls, sticks, floats. If you cannot see it, you cannot film it.
- Concrete numbers only when a source gives them.
- No jargon before the thing is on screen. Show it, then name it.
- Mark the words that carry the meaning with `*…*`. They turn yellow in the captions: the problem, the name of the
  step, the verb that fails. One mark per caption; two yellow phrases next to each other cancel out.

The words that join the loops. Vary them, but keep them short:

| Job | English | Vietnamese |
|---|---|---|
| open | You put… / If you… / Say you… | Nếu bạn… / Bạn vừa… |
| name a step | You just invented the… / That is a… / You call it… | Đó chính là… / Thế là bạn có… |
| new problem | But… / The problem is… | Nhưng… / Nhưng chỉ cần… |
| the turn, once | Someone as smart as you… | Người thông minh như bạn… |
| better fix | So you… | Thế là bạn… / Vậy nên bạn… |
| everything works | Now… | Giờ thì… |
| the end | So congratulations, you just invented… | Vậy thì xin chúc mừng bạn, bạn vừa phát minh ra… |

In a second language, write the script again instead of translating it. The jokes, the rhythm and the short words are
different. Keep the same line ids and the same cue names, so one set of scenes serves both.

## Checking the facts

Write a small table, one row for each claim with its source, and show it with the script.
[long-script.md](long-script.md) ends with one.

One encyclopedia page is enough to find a mistake, not enough for a claim about health, money or safety. For those,
go to a primary source, and leave the claim out when you find none.

Simplify, but do not lie. "The smell does not get through" is fine for a minute of film. "The smell can never come
back" is not, because a trap that is not used dries out.

## The picture

**Almost everything is 3D.** Simple shapes with good materials: wood, steel, plastic, glass, water. No stock footage.
A photo of the real thing is allowed in the last 2–3 seconds, if the user has the rights to it.

**No hard cuts.** The camera flies on and things change in place: a pipe bends, a wall turns to glass, a tank slides
in from the side. When two places are far apart, let the camera travel between them in one move of half a second to a
second. Give a view that carries information about one second of calm; a camera that never slows down looks like
flicker. A clip of 10 to 20 seconds has no time for that in every view: there, only the view that explains the trick
gets it.

**Something visibly new every 2–3 seconds:** a new object, a new angle, or a new failure.

**On the word.** The thing appears on the very word that names it, about 0.05 seconds early. Half a second late and
the viewer has already stopped connecting the two. Too early is just as bad: in "you wave your arms, and they fly off",
the birds leave on "fly", not on "wave".

**Big and in the middle.** The subject fills about half of the frame height. For a camera with field of view `fov`
at distance `d`, the visible height is `2 · d · tan(fov / 2)`, and the width is 9/16 of that. With `fov` 32 a subject of
3 units fills half the height from a distance of about 10.5 units.

**Leave room for text.** 3D titles stand around y 300–450 of 1920, and captions begin at y 1320, where the marks of
Vietnamese capitals end. So the subject belongs between y 500 and 1300. The point that the camera looks at is at y 960,
and that gives a rule you can compute: the lowest point of the subject may lie at most **0.19 of the visible height**
below it. With `fov` 32 that is **0.11 · distance**. A wide thing seen from above hangs lower at its front edge: for a
dish, take off half its radius. If the subject is too tall for this, move the camera back.

A person under a title does not fit without getting small. Put the title into one row at y 290 (`y: 3.75`), and let
something nobody looks for go behind the caption: a pole, boots, the leg of a table. Heads, hands and beaks stay clear.

**Titles.** When a step gets its name, a big gold 3D title pops in on that word and leaves with the end of the
sentence. One or two short rows. The final name is the biggest title of the film.

**Captions.** 2–4 words at a time, upper case, white with a black outline, one yellow keyword. The timing tool makes
them; put `|` in the text where you want another break.

**Show failures plainly.** Green smell, brown water, an animal that lies down, a pile that falls over. A viewer
without sound must see that this did not work.

**If the viewer must see inside, open it.** A closed box with an opaque door hides your subject, however well it is
modelled. Use glass, cut the front away, or fade the front to about 15 % when the inside matters.

**Showing "you".** Often nobody has to be seen: in the film of the starter the mug and the hose move by themselves, and
it is still the viewer who does it. Show a person when the story is about their body: they chase crows, carry water,
bend down to look. [person.md](../../threejs-creature/references/person.md) has one, ready to pose. Let them stand with
their back or side to the camera for most of the film, so that the viewer looks at the problem together with them.

## The beat sheet

Write it before you build. One row for every 2–3 seconds. The first rows for [long-script.md](long-script.md):

| Second | Word | New on screen | Camera |
|---|---|---|---|
| 0.6 | You put a **sink** | sink drops onto the counter, small bounce | close, slightly above, already moving in |
| 2.4 | **straight** down | the pipe grows downwards out of the sink, wall is cut open | sinks along with the end of the pipe |
| 4.9 | is **gone** | brown water rushes through the pipe and away | stops at the sewer, one second of calm |
| 7.0 | the **drain** | gold title DRAIN | pulls back until sink and pipe fill the frame |
| 8.3 | works **both ways** | green smell climbs up the same pipe | rises with the smell |
| 10.7 | the kitchen **stinks** | smell fills the kitchen, a plant droops | turns around the sink |

Check the sheet before you go on:

- Two neighbouring rows with the same camera: change one.
- A row whose "new" is only a caption or a title: give it something in the scene.
- A gap of more than three seconds: split it.

## Rhythm

- One sentence straight after the other. Between two sentences 0.05–0.15 seconds, after a named step about 0.3.
- The congratulation is slower: give that line its own `rate` of about 3.8.
- Learn rhythm and structure from other videos, but never take their pictures, words, music or voice.
- A film with a voice: [voice.md](voice.md).

## How sure these numbers are

**Measured** on four 3D videos of this kind, two in Vietnamese and two in English, 77 to 122 seconds long: the opening in
the second person, the loop "fix, but, better fix", the name of the thing in the last line; "someone as smart as you" as
a turn after the first failure (in one of the Vietnamese videos), and no line about what "a normal person" would do; 1–4
hard cuts in a whole video and a clear change every 2–3 seconds; captions of 2–3 words with a black outline; gold 3D
characters when a step gets a name; no gap in the voice longer than 0.25 seconds; about 4.5–5 syllables per second.

**Estimated** from their captions, a starting point: 12–20 sentences and 4–6 loops, and which words are stressed.

**Our own choice**, from making films in this format: the forms of 10, 15 and 20 seconds, captions of up to 4 words, one
second of calm for a view that carries information, the framing numbers and the safe area for text.
