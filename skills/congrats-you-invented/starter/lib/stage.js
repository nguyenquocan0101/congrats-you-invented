// The stage: renderer, lights, sky, floor and the passes that turn the 3D scene into a finished frame.
//
// One frame is the average of N sub-frames. Each sub-frame is shifted by less than a pixel, by a moment within
// the time the shutter is open, and by a small step of the key light. The average therefore gives smooth edges,
// motion blur and soft shadows, all at once.
//
// Units: 1 = 100 mm, Y up, the ground is y = 0.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Frame size in pixels: vertical 9:16. */
export const WIDTH = 1080;
export const HEIGHT = 1920;

// Turning by this angle again and again spreads points evenly over a disc.
const GOLDEN_ANGLE = 2.399963;

/**
 * Create the renderer and an empty lit stage.
 *
 * `draw(t, update, { samples, shutter })` calls `update(time)` once per sub-frame to place everything, then
 * leaves the finished frame of second `t` on `canvas`. `samples` is the number of sub-frames (8 shows some grain
 * in the shadows, 20 is clean), `shutter` is how long the shutter is open, in seconds.
 *
 * An `update` may change `sky`, `keyLight`, `skyLight`, `rimLight`, `light.direction`, `light.softness`,
 * `scene.fog`, `scene.environmentIntensity` and `floor.visible`, for a night shot for example. They go back to
 * their first values before every sub-frame, so set them inside `update`, not once at the start.
 *
 * `light.center` and `light.radius` say which part of the scene has shadows. Like the camera, they keep the last
 * value they were given; a film sets both for every sub-frame from the focus keys of its scenes.
 *
 * @param {object} [options]
 * @param {number} [options.shadowSize] width and height of the shadow map in pixels
 */
export function createStage({ shadowSize = 2048 } = {}) {
  const renderer = createRenderer();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, WIDTH / HEIGHT, 0.15, 420);

  // The 3D titles have their own scene and camera, so they stand in front of everything.
  const overlay = new THREE.Scene();
  const overlayCamera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 100);
  overlayCamera.position.set(0, 0, 20);

  const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = environment;
  scene.environmentIntensity = 0.26;
  overlay.environment = environment;
  overlay.environmentIntensity = 0.35;

  const { keyLight, skyLight, rimLight } = addLights(scene, shadowSize);
  const light = {
    center: new THREE.Vector3(0, 1, 0),
    radius: 8,
    direction: new THREE.Vector3(-5, 11, 7),
    softness: 0.55,
  };
  const overlayKey = new THREE.DirectionalLight(0xffffff, 2.4);
  overlayKey.position.set(-4, 8, 12);
  overlay.add(overlayKey, new THREE.HemisphereLight(0xffffff, 0x8a6a30, 0.7));

  const sky = { top: new THREE.Color('#5f9fc4'), bottom: new THREE.Color('#b9d0da') };
  scene.add(createSkyDome(sky));
  const floor = createFloor();
  scene.add(floor);
  scene.fog = new THREE.Fog(sky.bottom, 70, 230);

  // Render targets: colour + depth → with contact shading → running sum of the sub-frames.
  const halfFloat = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  };
  const colorTarget = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
    ...halfFloat,
    depthTexture: new THREE.DepthTexture(WIDTH, HEIGHT, THREE.UnsignedIntType),
  });
  const shadedTarget = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, halfFloat);
  const sumTarget = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
    ...halfFloat,
    type: THREE.FloatType,
    depthBuffer: false,
  });
  const contactPass = createContactShadingPass(colorTarget);
  const sumPass = createSumPass(shadedTarget.texture);
  const bloom = new UnrealBloomPass(new THREE.Vector2(WIDTH / 2, HEIGHT / 2), 0.22, 0.5, 1.05);
  const outputPass = createOutputPass(sumTarget.texture);

  // A scene that dims the light for a night shot must not darken frames drawn after it: parts of a film are
  // drawn by different processes and in any order.
  const restoreLook = rememberLook({ scene, sky, light, floor, lights: [keyLight, skyLight, rimLight] });

  const offset = new THREE.Vector3();

  /** Aim the lights at the subject. The key light moves inside a small disc, which softens its shadow. */
  function aimLights(index, samples) {
    const { center, radius, direction, softness } = light;
    const angle = index * GOLDEN_ANGLE;
    const reach = Math.sqrt((index + 0.5) / samples) * softness;
    keyLight.target.position.copy(center);
    keyLight.position.copy(center).add(
      offset
        .copy(direction)
        .normalize()
        .multiplyScalar(radius * 3),
    );
    keyLight.position.x += Math.cos(angle) * reach * radius * 0.16;
    keyLight.position.z += Math.sin(angle) * reach * radius * 0.16;

    const shadowCamera = keyLight.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -radius;
    shadowCamera.right = shadowCamera.top = radius;
    shadowCamera.near = radius * 0.6;
    shadowCamera.far = radius * 5.4;
    shadowCamera.updateProjectionMatrix();

    rimLight.target.position.copy(center);
    rimLight.position.copy(center).add(offset.set(7, 5, -9));
  }

  function drawSubFrame(index, samples) {
    const shiftX = halton(index + 1, 2) - 0.5;
    const shiftY = halton(index + 1, 3) - 0.5;
    camera.aspect = WIDTH / HEIGHT;
    for (const cam of [camera, overlayCamera]) {
      cam.setViewOffset(WIDTH, HEIGHT, shiftX, shiftY, WIDTH, HEIGHT);
      cam.updateMatrixWorld();
    }
    aimLights(index, samples);

    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(colorTarget);
    renderer.setClearColor(sky.bottom, 1);
    renderer.clear();
    renderer.render(scene, camera);

    const contact = contactPass.material.uniforms;
    contact.inverseProjection.value.copy(camera.projectionMatrixInverse);
    contact.pixelsPerUnit.value = HEIGHT / 2 / Math.tan((camera.fov * Math.PI) / 360);
    contact.seed.value = (index * 0.618034) % 1;
    renderer.setRenderTarget(shadedTarget);
    renderer.clear();
    contactPass.render(renderer);

    if (overlay.children.some((object) => object.visible && !object.isLight)) {
      renderer.clearDepth();
      renderer.shadowMap.needsUpdate = false;
      renderer.render(overlay, overlayCamera);
    }

    sumPass.material.uniforms.weight.value = 1 / samples;
    renderer.setRenderTarget(sumTarget);
    sumPass.render(renderer);
  }

  function draw(t, update, { samples = 8, shutter = 1 / 60 } = {}) {
    renderer.setRenderTarget(sumTarget);
    renderer.setClearColor(0, 0);
    renderer.clear();
    for (let i = 0; i < samples; i++) {
      restoreLook();
      update(t + (samples > 1 ? ((i + 0.5) / samples - 0.5) * shutter : 0));
      drawSubFrame(i, samples);
    }
    bloom.render(renderer, null, sumTarget, 0, false);
    renderer.setRenderTarget(null);
    outputPass.render(renderer);
  }

  return {
    scene,
    camera,
    overlay,
    overlayCamera,
    light,
    sky,
    floor,
    keyLight,
    skyLight,
    rimLight,
    renderer,
    canvas: renderer.domElement,
    draw,
  };
}

function createRenderer() {
  const renderer = new THREE.WebGLRenderer({
    antialias: false, // the sub-frames do it
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // the page copies the canvas after drawing
  });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.autoClear = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true; // `createVesselWater` in water.js ends its water at a level plane
  renderer.toneMapping = THREE.NoToneMapping; // done once, in the output pass
  return renderer;
}

/** A warm key light with the shadow, a soft light from the sky, and a cool light from behind for the outlines. */
function addLights(scene, shadowSize) {
  const keyLight = new THREE.DirectionalLight(0xfff0da, 2.9);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.radius = 2;
  const skyLight = new THREE.HemisphereLight(0xdcefff, 0xa8a08f, 0.55);
  const rimLight = new THREE.DirectionalLight(0xbfe0ff, 0.9);
  scene.add(keyLight, keyLight.target, skyLight, rimLight, rimLight.target);
  return { keyLight, skyLight, rimLight };
}

/** A sphere around the scene that blends from `sky.bottom` at the horizon to `sky.top`. */
function createSkyDome(sky) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: sky.top }, bottom: { value: sky.bottom } },
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec3 vDirection;
        uniform vec3 top, bottom;
        void main() {
          float height = normalize(vDirection).y;
          gl_FragColor = vec4(mix(bottom, top, smoothstep(-.02, .62, height)), 1.);
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

/** Speckled tiles, 5 units wide each, that fade into the fog. */
function createFloor() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#aab6ba';
  g.fillRect(0, 0, size, size);
  let state = 7;
  const next = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${next() < 0.5 ? '255,255,255' : '104,116,126'},${0.05 + next() * 0.09})`;
    g.beginPath();
    g.arc(next() * size, next() * size, 0.7 + next() * next() * 3.2, 0, 7);
    g.fill();
  }
  g.strokeStyle = '#87969c';
  g.lineWidth = 10;
  g.strokeRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(100, 100);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.82, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  return floor;
}

/** Remember how the stage looks now; the returned function brings that look back. */
function rememberLook({ scene, sky, light, floor, lights }) {
  const { fog, environmentIntensity } = scene;
  const { near, far } = fog;
  const { softness } = light;
  const colors = [
    sky.top,
    sky.bottom,
    fog.color,
    ...lights.map((l) => l.color),
    lights.find((l) => l.groundColor).groundColor,
  ];
  const colorValues = colors.map((color) => color.clone());
  const direction = light.direction.clone();
  const intensities = lights.map((l) => l.intensity);
  return () => {
    colors.forEach((color, i) => color.copy(colorValues[i]));
    lights.forEach((l, i) => {
      l.intensity = intensities[i];
      l.visible = true;
    });
    light.direction.copy(direction);
    light.softness = softness;
    scene.environmentIntensity = environmentIntensity;
    scene.fog = Object.assign(fog, { near, far });
    floor.visible = true;
  };
}

// ── Full-screen passes

const SCREEN_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

/** Darkens corners and the places where things touch (screen-space ambient occlusion, reach 0.55 units). */
function createContactShadingPass(target) {
  return new FullScreenQuad(
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: SCREEN_VERTEX,
      uniforms: {
        colorMap: { value: target.texture },
        depthMap: { value: target.depthTexture },
        inverseProjection: { value: new THREE.Matrix4() },
        pixelsPerUnit: { value: 1 }, // size of 1 unit, 1 unit away from the camera
        seed: { value: 0 }, // turns the sampling pattern, another way for every sub-frame
      },
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D colorMap, depthMap;
        uniform mat4 inverseProjection;
        uniform float pixelsPerUnit, seed;
        const float REACH = .55;

        vec3 viewPosition(vec2 uv) {
          float depth = texture2D(depthMap, uv).x;
          vec4 q = inverseProjection * vec4(vec3(uv, depth) * 2. - 1., 1.);
          return q.xyz / q.w;
        }

        void main() {
          vec3 color = min(texture2D(colorMap, vUv).rgb, vec3(6.));
          float depth = texture2D(depthMap, vUv).x;
          float shade = 0.;
          if (depth < .99999) {
            vec3 p = viewPosition(vUv);
            vec3 normal = normalize(cross(dFdx(p), dFdy(p)));
            float radius = clamp(REACH * pixelsPerUnit / -p.z, 3., 130.);
            float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + seed);
            float start = noise * 6.2831853;
            for (int i = 0; i < 9; i++) {
              float f = (float(i) + fract(seed * 7.13 + .37)) / 9.;
              float angle = start + float(i) * ${GOLDEN_ANGLE};
              vec2 shift = vec2(cos(angle), sin(angle)) * f * radius / vec2(${WIDTH}., ${HEIGHT}.);
              vec3 v = viewPosition(vUv + shift) - p;
              float vv = dot(v, v);
              float vn = dot(v, normal) - .012 - .0016 * -p.z;
              shade += max(vn, 0.) / (vv + .02) * smoothstep(REACH * REACH * 2.2, 0., vv);
            }
            shade = clamp(shade / 9. * REACH * 1.9, 0., .82);
          }
          gl_FragColor = vec4(color * (vec3(1. - shade) + vec3(.05, .03, .02) * shade), 1.);
        }`,
    }),
  );
}

/** Adds one sub-frame, times `weight`, to the running sum. */
function createSumPass(texture) {
  return new FullScreenQuad(
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: SCREEN_VERTEX,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { subFrame: { value: texture }, weight: { value: 1 } },
      fragmentShader: `
        uniform sampler2D subFrame;
        uniform float weight;

        // Now and then the graphics card computes one invalid pixel (NaN or infinity). The bloom pass spreads it
        // over the whole picture, and one such pixel once turned a complete frame black. So an invalid pixel is
        // replaced by a neighbour. The bits are tested because compilers may optimise "x != x" away.
        bool invalid(vec3 c) {
          return any(equal(floatBitsToUint(c) & uvec3(0x7f800000u), uvec3(0x7f800000u)));
        }

        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy);
          vec3 c = texelFetch(subFrame, p, 0).rgb;
          // i = 1, 2: left and right; i = 3, 4: below and above
          for (int i = 1; i < 5 && invalid(c); i++) {
            ivec2 shift = ivec2(i < 3 ? i * 2 - 3 : 0, i < 3 ? 0 : i * 2 - 7);
            c = texelFetch(subFrame, clamp(p + shift, ivec2(0), ivec2(${WIDTH - 1}, ${HEIGHT - 1})), 0).rgb;
          }
          gl_FragColor = vec4(invalid(c) ? vec3(0.) : c * weight, 0.);
        }`,
    }),
  );
}

/** Tone mapping, a little more colour, darker corners, conversion to sRGB. */
function createOutputPass(texture) {
  return new FullScreenQuad(
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: SCREEN_VERTEX,
      toneMapped: false,
      uniforms: { sum: { value: texture }, toneMappingExposure: { value: 1 } }, // the second is used by three's chunk
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D sum;
        #include <tonemapping_pars_fragment>
        void main() {
          vec3 c = NeutralToneMapping(max(texture2D(sum, vUv).rgb, 0.));
          float grey = dot(c, vec3(.2126, .7152, .0722));
          c = max(mix(vec3(grey), c, 1.08), 0.);
          vec2 q = (vUv - .5) * vec2(.8, 1.);
          c *= 1. - .16 * smoothstep(.28, .82, length(q));
          c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
          gl_FragColor = vec4(c, 1.);
        }`,
    }),
  );
}

/** Element `index` (from 1) of the Halton sequence: values 0…1 that fill the range evenly. */
function halton(index, base) {
  let fraction = 1;
  let result = 0;
  while (index > 0) {
    fraction /= base;
    result += fraction * (index % base);
    index = Math.floor(index / base);
  }
  return result;
}
