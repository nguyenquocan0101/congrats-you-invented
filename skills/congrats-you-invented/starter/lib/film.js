// Joins the scenes into one film: timing, one camera path through all scenes, captions, and `window.film`,
// which the render tool drives.
import * as THREE from 'three';
import { clamp, smoothPath } from './ease.js';
import { createStage, HEIGHT, WIDTH } from './stage.js';
import { checkTitles, drawCaption, loadFonts, startSafeZoneCheck } from './text.js';

/**
 * Build the film, show it on the page and set `window.film`:
 * `{ ready, canvas, duration, draw(t, { samples, shutter }) }`.
 *
 * A scene is an async function `(ctx) => ({ from, to, update, draw2D, camera, focus })`:
 * - `from`, `to`: seconds in which the scene is on.
 * - `update(t, visible)`: place everything for second t, or hide it all. It must depend on `t` alone, because
 *   frames are drawn in any order and by several processes.
 * - `draw2D(g, t, camera)`: optional; labels on the finished frame.
 * - `camera`: keys `[t, x, y, z, lookX, lookY, lookZ, fov]`, fov in degrees; `view` makes one from angles.
 * - `focus`: keys `[t, x, y, z, radius]`, the part of the scene that has shadows.
 *
 * Keys go forward in time, through all scenes. `ctx` has `stage`, `font`, `timing`, `cue(name)` → second,
 * `line(id)` → `{ start, end }` and `string(name)` → text for the screen.
 *
 * @param {object} options
 * @param {((ctx: object) => Promise<object>)[]} options.scenes in the order of the film
 * @param {string} options.lang selects `timing.<lang>.json`
 */
export async function createFilm({ scenes: createScenes, lang }) {
  const [timing, font] = await Promise.all([loadTiming(lang), loadFonts()]);
  const { duration, captions } = timing;
  const stage = createStage();
  const { camera, overlay, overlayCamera, light } = stage;
  const ctx = { stage, font, timing, ...createLookups(timing, lang) };

  const scenes = [];
  for (const createScene of createScenes) scenes.push(await createScene(ctx));
  const cameraPath = smoothPath(
    joinKeys(scenes, 'camera', ['t', 'x', 'y', 'z', 'lookX', 'lookY', 'lookZ', 'fov']),
  );
  const focusPath = smoothPath(joinKeys(scenes, 'focus', ['t', 'x', 'y', 'z', 'radius']));

  const lookAt = new THREE.Vector3();

  function placeCamera(t) {
    const [x, y, z, lookX, lookY, lookZ, fov] = cameraPath(t);
    // a slight drift, as if somebody held the camera
    camera.position.set(x + 0.05 * Math.sin(t * 0.9), y + 0.04 * Math.sin(t * 1.23 + 1), z);
    camera.fov = fov;
    camera.lookAt(lookAt.set(lookX, lookY, lookZ));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  const isOn = (scene, t) => t >= scene.from && t < scene.to;

  function update(t) {
    // Sub-frames of the first frame begin before second 0, where no scene is on.
    const time = clamp(t, 0, duration - 0.001);
    for (const scene of scenes) scene.update(time, isOn(scene, time));
    placeCamera(time);
    const [x, y, z, radius] = focusPath(time);
    light.center.set(x, y, z);
    light.radius = radius;
  }

  /** How many pixels the picture moves while the shutter is open: the most of three points near the subject. */
  function cameraTravel(t, shutter) {
    placeCamera(t);
    const subject = lookAt.clone();
    camera.clearViewOffset();
    const project = (time, point) => {
      placeCamera(time);
      return point.clone().project(camera);
    };
    return Math.max(
      ...[0, 2, -2].map((shift) => {
        const point = subject.clone().add(new THREE.Vector3(shift, shift, 0));
        const before = project(t - shutter / 2, point);
        const after = project(t + shutter / 2, point);
        return Math.hypot(((before.x - after.x) * WIDTH) / 2, ((before.y - after.y) * HEIGHT) / 2);
      }),
    );
  }

  /**
   * When the camera whips, open the shutter longer, up to twice, and add sub-frames, up to 40. The blur then
   * joins from frame to frame; otherwise a whip looks like a row of separate flashes. Quick previews with fewer
   * than 8 samples stay as they are.
   */
  function exposureFor(t, samples, shutter) {
    if (samples < 8) return { samples, shutter };
    const travel = cameraTravel(t, shutter);
    const widening = 1 + clamp((travel - 30) / 90);
    const needed = Math.round((travel * widening) / 7); // at most 7 pixels between two sub-frames
    return { samples: Math.max(samples, Math.min(40, needed)), shutter: shutter * widening };
  }

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const g = canvas.getContext('2d', { alpha: false });

  function draw(t, { samples = 8, shutter = 1 / 60 } = {}) {
    stage.draw(t, update, exposureFor(t, samples, shutter));
    g.drawImage(stage.canvas, 0, 0);

    // The flat layer has no motion blur: it uses the exact second and a camera without the sub-pixel shift.
    update(t);
    camera.clearViewOffset();
    overlayCamera.clearViewOffset();
    startSafeZoneCheck(g, captions, t);
    checkTitles(overlay, overlayCamera);
    for (const scene of scenes) if (isOn(scene, t)) scene.draw2D?.(g, t, camera);
    drawCaption(g, captions, t);
  }

  canvas.style.cssText = 'display: block; height: 100vh; margin: 0 auto';
  document.body.append(canvas);
  draw(0, { samples: 1 }); // compiles the shaders, and a mistake in a scene shows up now
  window.film = { ready: Promise.resolve(), canvas, duration, draw };
}

/**
 * A camera key on a circle around the point it looks at, for the `camera` keys of a scene.
 * @param {number} t second
 * @param {number} turn degrees around the target: 0 is straight from the front (+Z), 90 from the right (+X)
 * @param {number} lift degrees above the target: 0 is level with it, 90 straight from above
 * @param {number} distance units from the target
 * @param {[number, number, number]} target the point in the middle of the picture
 * @param {number} [fov] height of the picture in degrees
 */
export function view(t, turn, lift, distance, [x, y, z], fov = 32) {
  const a = THREE.MathUtils.degToRad(turn);
  const b = THREE.MathUtils.degToRad(lift);
  const flat = distance * Math.cos(b);
  return [t, x + Math.sin(a) * flat, y + distance * Math.sin(b), z + Math.cos(a) * flat, x, y, z, fov];
}

async function loadTiming(lang) {
  const name = `timing.${lang}.json`;
  const response = await fetch(name);
  if (!response.ok)
    throw new Error(`${name} not found; make it from script.${lang}.json with tools/timing.mjs`);
  return response.json();
}

/** `cue`, `line` and `string`: look up a name in the timing file. An unknown name throws. */
function createLookups(timing, lang) {
  const lookup = (kind, table) => (name) => {
    if (!Object.hasOwn(table, name)) {
      const known = Object.keys(table).join(', ') || 'none';
      throw new Error(`Unknown ${kind} "${name}". Names in timing.${lang}.json: ${known}`);
    }
    return table[name];
  };
  const lines = Object.fromEntries(timing.lines.map(({ id, start, end }) => [id, { start, end }]));
  return {
    cue: lookup('cue', timing.cues),
    line: lookup('line', lines),
    string: lookup('string', timing.strings),
  };
}

/** The keys of all scenes in one list. Wrong keys would only show as a black picture, so they throw here. */
function joinKeys(scenes, kind, fields) {
  const keys = scenes.flatMap((scene) => scene[kind]);
  keys.forEach((key, i) => {
    if (key?.length !== fields.length || !key.every(Number.isFinite)) {
      throw new Error(`Every ${kind} key must be [${fields.join(', ')}], but one is ${JSON.stringify(key)}`);
    }
    if (i > 0 && key[0] <= keys[i - 1][0]) {
      throw new Error(
        `${kind} keys must go forward in time, but ${key[0]} s comes after ${keys[i - 1][0]} s`,
      );
    }
  });
  return keys;
}
