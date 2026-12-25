// Text: 3D titles that stand in front of the scene, and captions and labels drawn flat on the finished frame.
//
// TikTok covers the edges of the picture with its own buttons, so all text has to stay inside SAFE_AREA. In a
// film, text that leaves it, or a label that touches the caption, gives one console warning "[safe-zone] …".
import * as THREE from 'three';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { clamp, easeIn, easeOut, pop, span } from './ease.js';
import { HEIGHT, WIDTH } from './stage.js';

/** The part of the frame that the app never covers, in pixels. */
export const SAFE_AREA = { left: 60, right: 960, top: 120, bottom: 1600 };

const FAMILY = 'Be Vietnam Pro Film';
const OUTLINE = '#0b0d10';
const YELLOW = '#ffd21f';

/**
 * Load the two weights for `drawCaption` and `drawLabel`.
 * @returns {Promise<Font>} the font for `createTitle3D`
 */
export async function loadFonts() {
  const url = (weight) => new URL(`../fonts/BeVietnamPro-${weight}.ttf`, import.meta.url).href;
  const faces = [
    new FontFace(FAMILY, `url("${url('Black')}")`, { weight: '900' }),
    new FontFace(FAMILY, `url("${url('Bold')}")`, { weight: '700' }),
  ];
  for (const face of await Promise.all(faces.map((f) => f.load()))) document.fonts.add(face);
  const file = await (await fetch(url('Black'))).arrayBuffer();
  return new Font(new TTFLoader().parse(file));
}

// ── Captions

const CAPTION = { x: 540, y: 1420, size: 88, maxWidth: 836, outline: 0.24 };
const CAPTION_LEAD = 0.02; // seconds a caption comes before its first word

const captionAt = (captions, t) => captions.find((c) => t >= c.start - CAPTION_LEAD && t < c.end);

/** Set the font of `g` to the size that fits and place the words relative to the middle of the line. */
function layOutCaption(g, caption) {
  const text = caption.words.map(([word]) => word).join(' ');
  const setSize = (size) => {
    g.font = `900 ${size}px "${FAMILY}"`;
    return g.measureText(text).width;
  };
  let size = CAPTION.size;
  let width = setSize(size);
  if (width > CAPTION.maxWidth) {
    size = Math.floor((CAPTION.size * CAPTION.maxWidth) / width);
    width = setSize(size);
  }
  const space = g.measureText(' ').width;
  let x = -width / 2;
  const words = caption.words.map(([word, yellow]) => {
    const placed = { word, yellow, x };
    x += g.measureText(word).width + space;
    return placed;
  });
  return { text, size, width, words };
}

/**
 * Draw the caption of second `t`, if there is one: one line, centred, white with yellow words.
 * @param {CanvasRenderingContext2D} g
 * @param {{ start: number, end: number, words: [string, boolean][] }[]} captions from the timing file; the flag
 *   marks a yellow word
 * @param {number} t
 */
export function drawCaption(g, captions, t) {
  const caption = captionAt(captions, t);
  if (!caption) return;
  g.save();
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const { size, words } = layOutCaption(g, caption);
  const zoom = 0.84 + 0.16 * easeOut(span(t, caption.start - CAPTION_LEAD, caption.start + 0.1));
  g.translate(CAPTION.x, CAPTION.y);
  g.scale(zoom, zoom);
  g.lineJoin = 'round';
  g.lineWidth = size * CAPTION.outline;
  g.strokeStyle = OUTLINE;
  // all outlines first, so that no outline covers the word before it
  for (const { word, x } of words) g.strokeText(word, x, 0);
  for (const { word, yellow, x } of words) {
    g.fillStyle = yellow ? YELLOW : '#ffffff';
    g.fillText(word, x, 0);
  }
  g.restore();
}

// ── Labels

const LABEL_OUTLINE = 0.26;

/**
 * Draw a short label, such as the name of a thing or a source: one line with a black outline. A centred label is
 * moved sideways if needed to stay inside the safe area.
 * @param {CanvasRenderingContext2D} g
 * @param {string} text
 * @param {number} x pixels
 * @param {number} y pixels, the middle of the line
 * @param {object} [options]
 * @param {number} [options.size] font size in pixels
 * @param {string} [options.color]
 * @param {number} [options.alpha] 0…1; 0 draws nothing
 * @param {700 | 900} [options.weight]
 * @param {'left' | 'center' | 'right'} [options.align] which part of the text is at `x`
 */
export function drawLabel(
  g,
  text,
  x,
  y,
  { size = 44, color = '#fff', alpha = 1, weight = 900, align = 'center' } = {},
) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = alpha;
  g.font = `${weight} ${size}px "${FAMILY}"`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  const metrics = g.measureText(text);
  if (align === 'center')
    x = clamp(x, SAFE_AREA.left + metrics.width / 2, SAFE_AREA.right - metrics.width / 2);
  g.lineJoin = 'round';
  g.lineWidth = size * LABEL_OUTLINE;
  g.strokeStyle = OUTLINE;
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
  g.restore();
  checkLabel(text, metrics, x, y, size, align);
}

const projected = new THREE.Vector3();

/**
 * Where a point of the scene is on the frame, to put a label there.
 * @param {THREE.Camera} camera
 * @param {THREE.Vector3} point
 * @returns {[number, number, boolean]} x and y in pixels, and whether the point is in front of the camera
 */
export function projectToScreen(camera, point) {
  projected.copy(point).project(camera);
  return [((projected.x + 1) / 2) * WIDTH, ((1 - projected.y) / 2) * HEIGHT, projected.z < 1];
}

// ── 3D titles

const MAX_TITLE_WIDTH = 4.55;
const LINE_HEIGHT = 1.12;
const ROW_GAP = 0.06; // of the letter size: the least air between the black outlines of two rows

const GOLD = [
  new THREE.MeshPhysicalMaterial({
    color: '#ffbe00',
    roughness: 0.72,
    clearcoat: 0.12,
    clearcoatRoughness: 0.5,
    emissive: '#ffa800',
    emissiveIntensity: 0.16,
  }),
  new THREE.MeshStandardMaterial({ color: '#a85a00', roughness: 0.5 }),
];
const WHITE = [
  new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.35,
    clearcoat: 0.6,
    emissive: '#ffffff',
    emissiveIntensity: 0.12,
  }),
  new THREE.MeshStandardMaterial({ color: '#7f8b96', roughness: 0.5 }),
];
const BACKING = new THREE.MeshBasicMaterial({ color: '#12161c' });

/** One row: the letters, and wider black letters behind them as an outline. Its middle is at x = 0. */
function createTitleRow(font, text, size, color) {
  const options = {
    font,
    size,
    depth: size * 0.28,
    curveSegments: 6,
    bevelEnabled: true,
    bevelThickness: size * 0.035,
    bevelSize: size * 0.022,
    bevelSegments: 2,
  };
  const letters = new THREE.Mesh(new TextGeometry(text, options), color === 'white' ? WHITE : GOLD);
  const backing = new THREE.Mesh(
    new TextGeometry(text, {
      ...options,
      depth: size * 0.1,
      bevelThickness: size * 0.02,
      bevelSize: size * 0.115,
      bevelSegments: 1,
    }),
    BACKING,
  );
  letters.geometry.computeBoundingBox();
  const { min, max } = letters.geometry.boundingBox;
  const middle = (min.x + max.x) / 2;
  letters.position.set(-middle, 0, 0);
  backing.position.set(-middle, 0, -size * 0.16);
  const row = new THREE.Group();
  row.add(backing, letters);
  return row;
}

/**
 * A title in thick 3D letters. Add its `group` to `stage.overlay`; there 1 unit is 179 pixels and (0, 0) is the
 * middle of the frame. A title that is too wide is made smaller. Rows move apart where accents, or tails such as
 * the one of a Q, need the room.
 *
 * `update(t, from, to)`: it pops in at second `from`, sways a little, and shrinks away until second `to`.
 *
 * @param {Font} font from `loadFonts`
 * @param {[string, number, ('gold' | 'white')?][]} rows text, height of the capitals in units (about 0.4 to 1),
 *   and colour (gold if left out)
 * @param {object} [options]
 * @param {number} [options.y] height of its middle above the middle of the frame, in units
 */
export function createTitle3D(font, rows, { y = 3 } = {}) {
  const block = new THREE.Group();
  let baseline = 0;
  let lowest = 0; // of the row above, from its baseline
  rows.forEach(([text, size, color], i) => {
    const row = createTitleRow(font, text, size, color);
    const outline = new THREE.Box3().setFromObject(row);
    if (i > 0) {
      const forCapitals = size * LINE_HEIGHT + rows[i - 1][1] * 0.28;
      const forMarks = outline.max.y - lowest + size * ROW_GAP;
      baseline -= Math.max(forCapitals, forMarks);
    }
    lowest = outline.min.y;
    row.position.y = baseline;
    block.add(row);
  });

  const bounds = new THREE.Box3().setFromObject(block);
  const fit = Math.min(1, MAX_TITLE_WIDTH / (bounds.max.x - bounds.min.x));
  const firstSize = rows[0][1];
  const toMiddle = (firstSize - baseline) / 2 - firstSize;
  for (const row of block.children) row.position.y += toMiddle;

  const group = new THREE.Group();
  group.add(block);
  group.position.y = y;
  group.visible = false;
  // for the safe-zone check: what the title covers, relative to its position, once it has popped in
  bounds.translate(new THREE.Vector3(0, toMiddle, 0));
  bounds.min.multiplyScalar(fit);
  bounds.max.multiplyScalar(fit);
  group.userData.title = { text: rows.map(([text]) => text).join(' '), bounds };

  function update(t, from, to) {
    group.visible = t > from && t < to;
    if (!group.visible) return;
    const size = pop(span(t, from, from + 0.32)) * (1 - easeIn(span(t, to - 0.18, to)));
    group.scale.setScalar(Math.max(size, 0.001) * fit);
    const turnIn = 0.34 * (1 - easeOut(span(t, from, from + 0.5))) * 2;
    block.rotation.set(-0.1 + 0.05 * Math.sin(t * 2.1), turnIn + 0.1 * Math.sin(t * 1.7), 0);
  }

  return { group, update };
}

// ── Safe-zone check. It never changes the picture; it only tells the author about a mistake, once per text.

const check = { t: null, captionBox: null, warned: new Set() };

/**
 * Turn the check on for the labels that are drawn next. `createFilm` calls it before every frame.
 * @param {CanvasRenderingContext2D} g
 * @param {object[]} captions see `drawCaption`
 * @param {number} t second, for the message
 */
export function startSafeZoneCheck(g, captions, t) {
  check.t = t;
  check.captionBox = null;
  const caption = captionAt(captions, t);
  if (!caption) return;
  g.save();
  g.textBaseline = 'alphabetic';
  const { text, size, width } = layOutCaption(g, caption);
  const metrics = g.measureText(text);
  g.restore();
  const outline = (size * CAPTION.outline) / 2;
  check.captionBox = {
    text,
    left: CAPTION.x - width / 2 - outline,
    right: CAPTION.x + width / 2 + outline,
    top: CAPTION.y - metrics.actualBoundingBoxAscent - outline,
    bottom: CAPTION.y + metrics.actualBoundingBoxDescent + outline,
  };
}

/** Check the titles in `overlay` that are visible now. `createFilm` calls it for every frame. */
export function checkTitles(overlay, overlayCamera) {
  const corner = new THREE.Vector3();
  overlay.traverseVisible(({ userData: { title }, position, parent }) => {
    if (!title) return;
    const { min, max } = title.bounds;
    const xs = [];
    const ys = [];
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          const [px, py] = projectToScreen(
            overlayCamera,
            parent.localToWorld(corner.set(x, y, z).add(position)),
          );
          xs.push(px);
          ys.push(py);
        }
      }
    }
    checkSafeArea('3D title', title.text, {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    });
  });
}

function checkLabel(text, metrics, x, y, size, align) {
  if (check.t === null) return;
  const left = x - metrics.width * { left: 0, center: 0.5, right: 1 }[align];
  const box = {
    left,
    right: left + metrics.width,
    top: y - metrics.actualBoundingBoxAscent,
    bottom: y + metrics.actualBoundingBoxDescent,
  };
  checkSafeArea('label', text, box);

  const caption = check.captionBox;
  const outline = (size * LABEL_OUTLINE) / 2;
  if (
    caption &&
    box.left - outline < caption.right &&
    box.right + outline > caption.left &&
    box.top - outline < caption.bottom &&
    box.bottom + outline > caption.top
  ) {
    warnOnce(`label "${text}"`, `touches the caption "${caption.text}" (${describe(box)})`);
  }
}

function checkSafeArea(kind, text, box) {
  const { left, right, top, bottom } = SAFE_AREA;
  const slack = 0.5; // a label moved to the very edge is still inside
  const inside =
    box.left >= left - slack &&
    box.right <= right + slack &&
    box.top >= top - slack &&
    box.bottom <= bottom + slack;
  if (inside) return;
  const area = `x ${left}–${right}, y ${top}–${bottom}`;
  warnOnce(`${kind} "${text}"`, `leaves the safe area ${area} (${describe(box)})`);
}

const describe = ({ left, right, top, bottom }) =>
  `it covers x ${Math.round(left)}–${Math.round(right)}, y ${Math.round(top)}–${Math.round(bottom)}`;

function warnOnce(subject, problem) {
  const key = `${subject} ${problem.split(' ')[0]}`; // the same text may leave the area and touch the caption
  if (check.warned.has(key)) return;
  check.warned.add(key);
  console.warn(`[safe-zone] ${subject} at ${check.t.toFixed(2)} s ${problem}`);
}
