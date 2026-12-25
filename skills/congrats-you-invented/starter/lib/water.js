// Water and what holds it: water in a vessel, glass, bubbles, tubes with running water, falling streams.
//
// Transparent things are drawn in a fixed order (`renderOrder`), because sorting by distance fails for things
// that stand inside each other: water body 3, veil and murk 4, water surface 5, glass wall 6, tube 7, bubbles
// 8, smell 9.
import * as THREE from 'three';
import { clamp, lerp, random } from './ease.js';

/** A MeshPhysicalMaterial that looks like thin glass: clear in the middle, brighter towards its outline. */
export function glassMaterial(options = {}) {
  const material = new THREE.MeshPhysicalMaterial({
    color: '#d9f1fb',
    roughness: 0.05,
    transparent: true,
    opacity: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    ...options,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float edge = pow(1. - abs(dot(normalize(vViewPosition), normalize(vNormal))), 2.2);
       diffuseColor.a *= mix(.22, 2.6, edge);
       #include <opaque_fragment>`,
    );
  };
  return material;
}

/**
 * Inside of a body of water. It multiplies what is behind it by its colour, as real water absorbs light, so
 * things in the water keep their contrast. Ordinary transparency would make them look washed out.
 */
export const waterBodyMaterial = () =>
  new THREE.MeshBasicMaterial({
    color: '#a8dcf4',
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });

/** Brown haze over a water body. Its opacity (0 at first) says how dirty the water is. */
export const murkMaterial = () =>
  new THREE.MeshBasicMaterial({
    color: '#75602a',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });

/**
 * Blue veil over a water body. The body can only take colours away, so in front of grass it looks green and
 * in front of earth brown. The veil adds the blue that people expect. See the option `veil` of
 * `createWaterLayers`.
 */
const veilMaterial = () =>
  new THREE.MeshBasicMaterial({
    color: '#3fa9ea',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });

/** Glossy water surface seen from above or below. Use it with `ripple`. */
export const waterSurfaceMaterial = () =>
  new THREE.MeshPhysicalMaterial({
    color: '#8fd6f5',
    roughness: 0.04,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    depthWrite: false,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });

/**
 * Make a flat horizontal surface move in small waves. It patches the vertex shader of a standard or physical
 * material; the geometry needs enough vertices to bend.
 * @param {THREE.Material} material
 * @param {number} amplitude height of the waves in units
 * @param {number} frequency waves per unit, times 2π
 * @returns {{ time, amplitude, frequency }} uniforms; set `time.value` to the second for every frame
 */
export function ripple(material, amplitude = 0.035, frequency = 2.2) {
  const uniforms = { time: { value: 0 }, amplitude: { value: amplitude }, frequency: { value: frequency } };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rippleTime = uniforms.time;
    shader.uniforms.rippleAmplitude = uniforms.amplitude;
    shader.uniforms.rippleFrequency = uniforms.frequency;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float rippleTime, rippleAmplitude, rippleFrequency;
         // three waves in different directions: x = height, yz = slope along x and z
         vec3 rippleAt(vec2 p) {
           vec2 d1 = vec2(.8, .6) * rippleFrequency;
           vec2 d2 = vec2(-.55, .83) * rippleFrequency * 1.7;
           vec2 d3 = vec2(.2, -.98) * rippleFrequency * 2.6;
           float a1 = dot(p, d1) + rippleTime * 3.1;
           float a2 = dot(p, d2) + rippleTime * 4.3;
           float a3 = dot(p, d3) + rippleTime * 5.9;
           return vec3(
             sin(a1) + .55 * sin(a2) + .3 * sin(a3),
             d1.x * cos(a1) + .55 * d2.x * cos(a2) + .3 * d3.x * cos(a3),
             d1.y * cos(a1) + .55 * d2.y * cos(a2) + .3 * d3.y * cos(a3));
         }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 wave = rippleAt((modelMatrix * vec4(position, 1.)).xz);
         vec3 objectNormal = normalize(vec3(-wave.y * rippleAmplitude, 1., -wave.z * rippleAmplitude));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
         transformed.y += wave.x * rippleAmplitude;`,
      );
  };
  return uniforms;
}

const CLEAR_TINT = new THREE.Color(0.76, 0.93, 0.99);
const CLEAR_TINT_WITH_VEIL = new THREE.Color('#79c6ee'); // over earth, a weaker tint and the veil make grey
const MURKY_TINT = new THREE.Color(0.55, 0.43, 0.13);
const CLEAR_SURFACE = new THREE.Color('#4fb6ea');
const MURKY_SURFACE = new THREE.Color('#8f7838');
const WHITE = new THREE.Color('#ffffff');

/**
 * The three layers of water in a vessel: body, murk and rippling surface. The bucket and the tank use it; they
 * place the layers themselves.
 * @param {THREE.BufferGeometry} bodyGeometry shared by the body and the murk
 * @param {THREE.BufferGeometry} surfaceGeometry flat, facing up
 * @param {object} options
 * @param {number} options.frequency see `ripple`
 * @param {number} options.murkOpacity opacity of the murk in the dirtiest water
 * @param {[number, number]} options.surfaceOpacity opacity of the surface in clear and in the dirtiest water
 * @param {number} [options.veil] opacity 0…1 of a blue veil for water outdoors, 0.3 to 0.5; it hangs on the
 *   body and needs no placing. 0 is right in front of a plain grey or blue background
 * @returns {{ body, murk, surface, update }} three meshes, and
 *   `update({ murk: 0…1, t: seconds, wave: wave height in units, opacity: 0…1 })`
 */
export function createWaterLayers(
  bodyGeometry,
  surfaceGeometry,
  { frequency, murkOpacity, surfaceOpacity, veil = 0 },
) {
  const body = new THREE.Mesh(bodyGeometry, waterBodyMaterial());
  const murkLayer = new THREE.Mesh(bodyGeometry, murkMaterial());
  const surface = new THREE.Mesh(surfaceGeometry, waterSurfaceMaterial());
  const waves = ripple(surface.material, 0, frequency);
  [body, murkLayer, surface].forEach((mesh, i) => {
    mesh.renderOrder = 3 + i;
    mesh.frustumCulled = false; // the shapes change after three.js has measured them
  });
  const veilLayer = new THREE.Mesh(bodyGeometry, veilMaterial());
  veilLayer.renderOrder = 4;
  veilLayer.frustumCulled = false;
  if (veil > 0) body.add(veilLayer);

  function update({ murk, t, wave, opacity = 1 }) {
    const dirt = Math.pow(murk, 0.7);
    body.material.color.copy(veil > 0 ? CLEAR_TINT_WITH_VEIL : CLEAR_TINT).lerp(MURKY_TINT, dirt);
    if (opacity < 1) body.material.color.lerp(WHITE, 1 - opacity); // white changes nothing behind it
    murkLayer.visible = murk > 0.01;
    murkLayer.material.opacity = murkOpacity * murk * opacity;
    veilLayer.material.opacity = veil * (1 - murk) * opacity;
    surface.material.color
      .copy(CLEAR_SURFACE)
      .lerp(MURKY_SURFACE, dirt)
      .lerp(WHITE, (veil > 0 ? 0.08 : 0.35) * (1 - murk));
    surface.material.opacity = lerp(surfaceOpacity[0], surfaceOpacity[1], murk) * opacity;
    waves.time.value = t;
    waves.amplitude.value = wave;
  }

  return { body, murk: murkLayer, surface, update };
}

// ── Water that stays level in a vessel that leans or turns over

/** Radius at height `y` on an outline of [radius, height] points; 0 above and below it. */
function outlineRadius(outline, y) {
  for (let i = 1; i < outline.length; i++) {
    const [[r0, y0], [r1, y1]] = [outline[i - 1], outline[i]];
    if (y >= y0 && y <= y1 && y1 > y0) return lerp(r0, r1, (y - y0) / (y1 - y0));
  }
  return 0;
}

/** Area of the part of a circle (radius r, middle at 0) where x < d. */
function circlePart(r, d) {
  if (d <= -r) return 0;
  if (d >= r) return Math.PI * r * r;
  return r * r * (Math.PI - Math.acos(d / r)) + d * Math.sqrt(r * r - d * d);
}

const SLICES = 80; // of the vessel, to add up its volume

/**
 * Water in a closed round vessel (a bottle, a jar, a barrel). It stays level and keeps its volume, whatever
 * way the vessel leans. Add `group` to the vessel; it takes part in everything the vessel does.
 *
 * `update({ fill, t, wave, murk })`: `fill` 0…1 is the share of the inside that holds water, `t` the second
 * (for the waves), `wave` the height of the waves in units, `murk` 0…1 how dirty the water is. It returns the
 * height of the water level in the world, for bubbles and splashes. Call it after the vessel has its place:
 * the level depends on it.
 *
 * @param {[number, number][]} outline inside of the vessel as [radius, height], from its lowest to its
 *   highest point. Stay about 0.05 away from the wall. The vessel must have the same scale along all axes
 * @param {object} [options]
 * @param {number} [options.veil] see `createWaterLayers`
 * @returns {{ group, volume, update }} `volume` of the whole inside in litres (1 litre is 1 unit³)
 */
export function createVesselWater(outline, { veil = 0 } = {}) {
  const [bottom, top] = [outline[0][1], outline.at(-1)[1]];
  const sliceHeight = (top - bottom) / SLICES;
  const slices = Array.from({ length: SLICES }, (_, i) => {
    const y = bottom + (i + 0.5) * sliceHeight;
    return { y, radius: outlineRadius(outline, y) };
  });
  const volume = slices.reduce((sum, { radius }) => sum + Math.PI * radius ** 2, 0) * sliceHeight;
  const reach = Math.hypot(Math.max(...outline.map(([r]) => r)), Math.max(Math.abs(bottom), Math.abs(top)));

  const points = outline.map(([radius, y]) => new THREE.Vector2(radius, y));
  const sides = 64;
  const surfaceGeometry = new THREE.RingGeometry(0.001, 1, sides, 10).rotateX(-Math.PI / 2);
  const flatRing = surfaceGeometry.attributes.position.clone(); // radius 1; `shapeSurface` stretches it
  const layers = createWaterLayers(new THREE.LatheGeometry(points, sides), surfaceGeometry, {
    frequency: 4,
    murkOpacity: 0.6,
    surfaceOpacity: [0.66, 0.9],
    veil,
  });
  const { body, murk: murkLayer, surface } = layers;
  const levelPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0)); // in the world; hides what is above it
  body.traverse((mesh) => (mesh.material.clippingPlanes = [levelPlane]));
  murkLayer.material.clippingPlanes = [levelPlane];
  surface.matrixAutoUpdate = false;
  const group = new THREE.Group();
  group.add(body, murkLayer, surface);

  const up = new THREE.Vector3(); // the world's up, seen from the vessel
  const slope = new THREE.Vector3(); // in the water surface, along the lean of the vessel
  const across = new THREE.Vector3(); // in the water surface, level in the vessel too
  const [centre, point, sidewards] = Array.from({ length: 3 }, () => new THREE.Vector3());
  const turn = new THREE.Quaternion();
  const fromWorld = new THREE.Matrix4();

  /** Volume below the level `c`, measured from the origin of the vessel along `up`. */
  function volumeBelow(c) {
    const lean = Math.hypot(up.x, up.z); // 0 upright, 1 lying
    let area = 0;
    for (const { y, radius } of slices) {
      if (radius === 0) continue;
      // Never less than this lean: in an upright vessel the level would jump from slice to slice.
      area += circlePart(radius, (c - up.y * y) / Math.max(lean, sliceHeight / (2 * radius)));
    }
    return area * sliceHeight;
  }

  function levelFor(fill) {
    let [low, high] = [-reach, reach];
    for (let i = 0; i < 24; i++) {
      const c = (low + high) / 2;
      if (volumeBelow(c) < fill * volume) low = c;
      else high = c;
    }
    return (low + high) / 2;
  }

  const isInside = (p) => Math.hypot(p.x, p.z) <= outlineRadius(outline, p.y);

  /** How far the surface reaches from `centre` towards `direction` before it meets the wall. */
  function distanceToWall(direction) {
    const stillInside = (way) => isInside(point.copy(centre).addScaledVector(direction, way));
    const step = reach / 20;
    let low = 0;
    while (stillInside(low + step)) low += step;
    let high = low + step;
    for (let i = 0; i < 9; i++) {
      const middle = (low + high) / 2;
      if (stillInside(middle)) low = middle;
      else high = middle;
    }
    return low;
  }

  /** Put `centre` in the middle of the water surface; false when there is no surface. */
  function findCentre(c) {
    let [first, last] = [Infinity, -Infinity];
    for (let i = 0; i <= 120; i++) {
      const way = lerp(-reach, reach, i / 120);
      if (!isInside(point.copy(up).multiplyScalar(c).addScaledVector(slope, way))) continue;
      first = Math.min(first, way);
      last = Math.max(last, way);
    }
    centre
      .copy(up)
      .multiplyScalar(c)
      .addScaledVector(slope, (first + last) / 2);
    return last >= first;
  }

  function shapeSurface() {
    const position = surfaceGeometry.attributes.position;
    const reaches = Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      sidewards.copy(slope).multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
      return distanceToWall(sidewards);
    });
    for (let i = 0; i < position.count; i++) {
      const [x, z] = [flatRing.getX(i), flatRing.getZ(i)];
      const r = reaches[(i % (sides + 1)) % sides];
      // written in the axes of the world, because `ripple` moves the points along y
      sidewards
        .copy(slope)
        .multiplyScalar(x * r)
        .addScaledVector(across, -z * r)
        .applyQuaternion(turn);
      position.setXYZ(i, sidewards.x, 0, sidewards.z);
    }
    position.needsUpdate = true;
  }

  function update({ fill, t = 0, wave = 0.012, murk = 0 }) {
    group.updateWorldMatrix(true, false);
    const world = group.matrixWorld;
    const scale = world.getMaxScaleOnAxis();
    turn.setFromRotationMatrix(fromWorld.extractRotation(world));
    up.set(0, 1, 0).applyQuaternion(turn.clone().invert());
    // The lean of the vessel, within the surface. Any direction will do when it stands upright.
    slope.set(0, 1, 0).addScaledVector(up, -up.y);
    if (slope.lengthSq() < 1e-8) slope.set(1, 0, 0).addScaledVector(up, -up.x);
    slope.normalize();
    across.crossVectors(up, slope);

    const c = levelFor(clamp(fill));
    const height = world.elements[13] + c * scale;
    group.visible = fill > 0.001;
    surface.visible = findCentre(c) && fill < 0.999;
    if (surface.visible) {
      shapeSurface();
      point.copy(centre).applyMatrix4(world);
      surface.matrix.makeScale(scale, scale, scale).setPosition(point.x, height, point.z);
      surface.matrix.premultiply(fromWorld.copy(world).invert());
      surface.matrixWorldNeedsUpdate = true;
    }
    levelPlane.constant = height;
    layers.update({ murk, t, wave });
    return height;
  }

  return { group, volume, update };
}

/**
 * Air bubbles: bright outline, clear inside. For spheres, alone or in an `InstancePool`.
 * @param {THREE.ColorRepresentation} color
 * @param {number} base opacity in the middle of the bubble, 0…1
 */
export const bubbleMaterial = (color = '#ffffff', base = 0.08) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { color: { value: new THREE.Color(color) }, base: { value: base } },
    vertexShader: `
      varying vec3 vNormal, vToCamera;
      void main() {
        mat4 instance = mat4(1.);
        #ifdef USE_INSTANCING
          instance = instanceMatrix;
        #endif
        vec4 viewPosition = modelViewMatrix * instance * vec4(position, 1.);
        vNormal = normalize(normalMatrix * mat3(instance) * normal);
        vToCamera = normalize(-viewPosition.xyz);
        gl_Position = projectionMatrix * viewPosition;
      }`,
    fragmentShader: `
      varying vec3 vNormal, vToCamera;
      uniform vec3 color;
      uniform float base;
      void main() {
        vec3 n = normalize(vNormal);
        float edge = pow(1. - abs(dot(n, normalize(vToCamera))), 1.7);
        float glint = pow(max(dot(n, normalize(vec3(-.4, .7, .6))), 0.), 26.);
        gl_FragColor = vec4(color * (.75 + .6 * edge + 1.4 * glint), min(1., base + .72 * edge + glint));
      }`,
  });

// ── Running water

const STREAK_LENGTH = 3.2; // the streak picture repeats after this many units

/** Light streaks on grey; moving them along a tube makes the water look as if it runs. */
const streakCanvas = (() => {
  const width = 256;
  const height = 32;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#9a9a9a';
  g.fillRect(0, 0, width, height);
  const next = random(5);
  for (let i = 0; i < 26; i++) {
    const x = next() * width;
    const length = 18 + next() * 60;
    g.fillStyle = `rgba(255,255,255,${0.25 + next() * 0.5})`;
    // drawn twice, so that a streak that leaves on the right comes back on the left
    for (const shift of [0, -width]) {
      g.beginPath();
      g.ellipse(x + shift + length / 2, next() * height, length / 2, 1.5 + next() * 3, 0, 0, 7);
      g.fill();
    }
  }
  return canvas;
})();

/**
 * A soft clear tube with water running through it.
 *
 * `update(t, { from, to, color, speed })`: the water fills the tube between `from` and `to` (0 = first point,
 * 1 = last point), so raising `to` from 0 to 1 lets the water run in. `speed` is in units per second.
 *
 * `bend(points)`: gives the tube another shape, for a hose that moves. Pass as many points as at the start,
 * each a `Vector3` or `[x, y, z]`, and call it in every update, because the tube keeps its last shape.
 *
 * @param {(THREE.Vector3 | [number, number, number])[]} points the tube passes through all of them, smoothly
 * @param {number} radius outer radius in units
 * @param {object} [options]
 * @param {boolean} [options.shell] false draws only the water
 * @param {number} [options.wallOpacity] 0…1; more for a hose that must be seen while it is empty
 * @param {number} [options.segments] steps along the tube
 * @returns {{ group, curve, update, bend }} `curve.getPointAt(0…1)` is a point on the middle line of the tube
 */
export function createTube(points, radius = 0.17, { shell = true, wallOpacity = 0.26, segments = 140 } = {}) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
    false,
    'centripetal',
  );
  const group = new THREE.Group();
  const layers = []; // [mesh, radius, sides], for `bend`
  if (shell) {
    const wall = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, radius, 16),
      glassMaterial({ opacity: wallOpacity, side: THREE.FrontSide, clearcoat: 1 }),
    );
    wall.renderOrder = 7;
    group.add(wall);
    layers.push([wall, radius, 16]);
  }

  const streaks = new THREE.CanvasTexture(streakCanvas);
  streaks.wrapS = streaks.wrapT = THREE.RepeatWrapping;
  streaks.repeat.set(curve.getLength() / STREAK_LENGTH, 1);
  const material = new THREE.MeshStandardMaterial({
    map: streaks,
    emissiveMap: streaks,
    emissiveIntensity: 0.5,
    roughness: 0.3,
  });
  const sides = 12;
  const water = new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius * 0.74, sides), material);
  group.add(water);
  layers.push([water, radius * 0.74, sides]);

  function update(t, { from = 0, to = 1, color = '#39b3f2', speed = 2.2 } = {}) {
    streaks.offset.x = -(((t * speed) / STREAK_LENGTH) % 1);
    material.color.set(color);
    material.emissive.set(color);
    const indicesPerSegment = sides * 6;
    const first = Math.floor(clamp(from) * segments) * indicesPerSegment;
    const end = Math.floor(clamp(to) * segments) * indicesPerSegment;
    water.visible = end > first;
    water.geometry.setDrawRange(first, end - first);
  }

  function bend(newPoints) {
    curve.points.forEach((point, i) => point.set(...newPoints[i]));
    curve.updateArcLengths();
    streaks.repeat.x = curve.getLength() / STREAK_LENGTH;
    for (const [mesh, layerRadius, layerSides] of layers) {
      // The new numbers go into the old buffers, so the graphics card gets no new objects in every frame.
      const bent = new THREE.TubeGeometry(curve, segments, layerRadius, layerSides);
      for (const name of ['position', 'normal']) {
        mesh.geometry.attributes[name].copy(bent.attributes[name]).needsUpdate = true;
      }
      mesh.frustumCulled = false; // three.js has measured the first shape only
    }
  }

  return { group, curve, update, bend };
}

/**
 * Water that falls straight down.
 *
 * `update(t, { x, z, top, bottom, color, amount, speed })`: it falls at `x`, `z` from height `top` to height
 * `bottom`. `amount` 0…1 makes it thinner, 0 hides it. `speed` is in stream heights per second.
 *
 * @param {number} radius radius in units at `amount` 1 (the visible water has 74 % of it, like in a tube)
 */
export function createStream(radius = 0.14) {
  const { group, update: updateWater } = createTube(
    [
      [0, 0, 0],
      [0, -0.5, 0],
      [0, -1, 0],
    ],
    radius,
    {
      shell: false,
      segments: 24,
    },
  );

  function update(t, { x, z, top, bottom, color = '#46b9f5', amount = 1, speed = 6 }) {
    group.visible = amount > 0.02 && top > bottom;
    group.position.set(x, top, z);
    group.scale.set(amount, top - bottom, amount);
    updateWater(t, { color, speed });
  }

  return { group, update };
}
