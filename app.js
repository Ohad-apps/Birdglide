import * as THREE from 'https://esm.sh/three@0.165.0';

const CONFIG = {
  gravity: 9.81, mass: 1.0, wingArea: 0.6, liftCoefficient: 1.4,
  dragCoefficient: 0.07, inducedDragFactor: 0.04, maxLiftAoA: 0.4,
  stallAoA: 0.5, rollRate: 4.0, yawRate: 2.0, pitchRate: 2.5,
  flapImpulse: 10.0, minSpeed: 2.0, maxSpeed: 55.0,
  cameraLerp: 7.0, cameraOffset: new THREE.Vector3(0, 3.2, 9.5), cameraLookAhead: 12.0,
  thermalLift: 14.0, ringScore: 100, comboTime: 3.0,
  maxBankAngle: 0.85, turnFactor: 1.35, stallSpeed: 9.0,
  diveSpeedLimit: 42.0, climbAoA: 0.35
};

let scene, camera, renderer, clock;
let bird, birdRoot, leftWing, rightWing, tail, head, leftTrail, rightTrail;
let velocity = new THREE.Vector3();
let pitch = 0, roll = 0, yaw = 0, speed = 0, altitude = 0, aoa = 0;
let isStalled = false, state = 'menu';
let score = 0, rings = 0, combo = 1, comboTimer = 0, maxAltitude = 0;
let audioCtx, windNoise, windGain, windFilter, audioReady = false;
let input = { joyX: 0, joyY: 0, flap: false };
let keys = { left: false, right: false, up: false, down: false, flap: false };
const thermals = [], skyRings = [], clouds = [], trees = [], mountains = [];
let lastTime = 0, frameId = null;
const tempVec3 = new THREE.Vector3();
const tempVec3_2 = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempEuler = new THREE.Euler();
const trailPositions = { left: new Float32Array(60), right: new Float32Array(60) };

function terrainHeight(x, z) {
  return Math.sin(x * 0.006) * Math.cos(z * 0.006) * 18 +
         Math.sin(x * 0.018 + z * 0.012) * 9 +
         Math.cos(x * 0.01 - z * 0.022) * 5 +
         Math.sin(x * 0.002) * Math.cos(z * 0.003) * 35;
}

async function init() {
  setupRenderer();
  setupScene();
  setupBird();
  setupCamera();
  setupLighting();
  setupTerrain();
  setupTrees();
  setupMountains();
  setupClouds();
  setupThermals();
  setupSkyRings();
  setupJoystick();
  setupAudio();
  setupEventListeners();
  clock = new THREE.Clock();
  lastTime = performance.now();
  showStartScreen();
  document.getElementById('loading-screen').classList.add('hidden');
  animate();
}

function setupRenderer() {
  const canvas = document.getElementById('game-canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x0a0f1a, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  window.addEventListener('resize', onResize, { passive: true });
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}

function setupScene() {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x6ba3d6, 0.0035);

  const skyGeo = new THREE.SphereGeometry(800, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(0x3a6ea5) },
      bottomColor: { value: new THREE.Color(0xf5c6a5) },
      horizonColor: { value: new THREE.Color(0xffb84d) },
      sunDirection: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() }
    },
    vertexShader: `varying vec3 vWorldPosition; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorldPosition = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 topColor; uniform vec3 bottomColor; uniform vec3 horizonColor; uniform vec3 sunDirection; varying vec3 vWorldPosition; void main() { vec3 dir = normalize(vWorldPosition); float h = dir.y; float sunDot = max(dot(dir, sunDirection), 0.0); vec3 color = mix(bottomColor, topColor, smoothstep(-0.15, 0.4, h)); color += horizonColor * smoothstep(0.0, 0.15, h) * (1.0 - smoothstep(0.15, 0.35, h)); color += vec3(1.0, 0.85, 0.6) * pow(sunDot, 32.0) * 0.6; color += vec3(1.0, 0.7, 0.4) * pow(sunDot, 8.0) * 0.3; gl_FragColor = vec4(color, 1.0); }`,
    side: THREE.BackSide, depthWrite: false
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const sunGeo = new THREE.SphereGeometry(40, 16, 8);
  const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0.9, side: THREE.BackSide });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.position.set(300, 250, 150);
  scene.add(sunMesh);
}

function setupBird() {
  birdRoot = new THREE.Group();
  birdRoot.position.set(0, 75, 0);
  scene.add(birdRoot);

  bird = new THREE.Group();
  birdRoot.add(bird);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.1, flatShading: false });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xe8f4f8, roughness: 0.25, metalness: 0.02, side: THREE.DoubleSide, transparent: true, opacity: 0.98 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x4ecdc4, roughness: 0.15, metalness: 0.3, emissive: 0x4ecdc4, emissiveIntensity: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1a2e, roughness: 0.4, metalness: 0.1 });

  const fuselageGeo = new THREE.ConeGeometry(0.32, 2.2, 16, 1, true);
  const fuselage = new THREE.Mesh(fuselageGeo, bodyMat);
  fuselage.rotation.x = Math.PI / 2; fuselage.rotation.z = Math.PI;
  fuselage.position.set(0, 0, 0);
  fuselage.castShadow = fuselage.receiveShadow = true;
  bird.add(fuselage);

  const chestGeo = new THREE.SphereGeometry(0.38, 12, 10);
  const chest = new THREE.Mesh(chestGeo, bodyMat);
  chest.position.set(0, 0.12, -0.6);
  chest.scale.set(1.1, 0.9, 1.3);
  chest.castShadow = true;
  bird.add(chest);

  head = new THREE.Group();
  head.position.set(0, 0.18, -1.15);
  bird.add(head);

  const headGeo = new THREE.SphereGeometry(0.18, 10, 10);
  const headMesh = new THREE.Mesh(headGeo, bodyMat);
  headMesh.castShadow = true;
  head.add(headMesh);

  const beakGeo = new THREE.ConeGeometry(0.06, 0.35, 8);
  const beak = new THREE.Mesh(beakGeo, accentMat);
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, -0.02, -0.28);
  head.add(beak);

  const eyeGeo = new THREE.SphereGeometry(0.045, 8, 8);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0a0f1a });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(-0.09, 0.04, -0.15);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(0.09, 0.04, -0.15);
  head.add(eyeL, eyeR);

  const wingPivotGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const wingPivotMat = new THREE.MeshBasicMaterial({ visible: false });

  leftWing = new THREE.Group();
  leftWing.position.set(-0.35, 0.02, -0.15);
  bird.add(leftWing);

  const leftWingPivot = new THREE.Mesh(wingPivotGeo, wingPivotMat);
  leftWingPivot.position.set(-1.6, 0, 0);
  leftWing.add(leftWingPivot);

  const leftWingMesh = new THREE.Mesh(
    new THREE.BufferGeometry().copy(createWingGeometry(true)),
    wingMat
  );
  leftWingMesh.position.set(-1.6, 0, 0);
  leftWingMesh.castShadow = leftWingMesh.receiveShadow = true;
  leftWing.add(leftWingMesh);

  const leftTip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 6), accentMat);
  leftTip.position.set(-3.35, 0, 0.35); leftTip.rotation.x = Math.PI / 2;
  leftWing.add(leftTip);

  rightWing = new THREE.Group();
  rightWing.position.set(0.35, 0.02, -0.15);
  bird.add(rightWing);

  const rightWingPivot = new THREE.Mesh(wingPivotGeo, wingPivotMat);
  rightWingPivot.position.set(1.6, 0, 0);
  rightWing.add(rightWingPivot);

  const rightWingMesh = new THREE.Mesh(
    new THREE.BufferGeometry().copy(createWingGeometry(false)),
    wingMat
  );
  rightWingMesh.position.set(1.6, 0, 0);
  rightWingMesh.castShadow = rightWingMesh.receiveShadow = true;
  rightWing.add(rightWingMesh);

  const rightTip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 6), accentMat);
  rightTip.position.set(3.35, 0, 0.35); rightTip.rotation.x = Math.PI / 2;
  rightWing.add(rightTip);

  tail = new THREE.Group();
  tail.position.set(0, 0, 1.2);
  bird.add(tail);

  const tailFinGeo = new THREE.ConeGeometry(0.4, 1.0, 6, 1, true);
  const tailFin = new THREE.Mesh(tailFinGeo, bodyMat);
  tailFin.rotation.x = -Math.PI / 2;
  tailFin.scale.set(1, 1, 0.5);
  tailFin.castShadow = tailFin.receiveShadow = true;
  tail.add(tailFin);

  const tailHorizontalGeo = new THREE.BoxGeometry(1.2, 0.05, 0.35);
  const tailHorizontal = new THREE.Mesh(tailHorizontalGeo, wingMat);
  tailHorizontal.position.set(0, -0.05, 0.2);
  tailHorizontal.castShadow = true;
  tail.add(tailHorizontal);

  const trailMat = new THREE.LineBasicMaterial({ color: 0x4ecdc4, transparent: true, opacity: 0.5, depthWrite: false });
  leftTrail = new THREE.Line(new THREE.BufferGeometry(), trailMat);
  leftTrail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(trailPositions.left, 3));
  leftTrail.frustumCulled = false;
  birdRoot.add(leftTrail);

  rightTrail = new THREE.Line(new THREE.BufferGeometry(), trailMat);
  rightTrail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(trailPositions.right, 3));
  rightTrail.frustumCulled = false;
  birdRoot.add(rightTrail);
}

function createWingGeometry(isLeft) {
  const geo = new THREE.BufferGeometry();
  const vertices = [], indices = [], uvs = [];
  const span = 3.2, rootChord = 0.9, tipChord = 0.25, sweep = 0.45;
  const segments = 12, chordSegs = 4;
  const sign = isLeft ? -1 : 1;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = sign * t * span;
    const chord = rootChord + (tipChord - rootChord) * t;
    const xOffset = sweep * t * span * sign;
    const halfChord = chord / 2;
    for (let j = 0; j <= chordSegs; j++) {
      const u = j / chordSegs;
      const x = xOffset + (u - 0.5) * chord;
      const z = Math.sin(t * Math.PI) * 0.08 * (1 - u);
      vertices.push(x, y, z);
      uvs.push(t, u);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < chordSegs; j++) {
      const a = i * (chordSegs + 1) + j;
      const b = a + 1;
      const c = a + chordSegs + 1;
      const d = c + 1;
      indices.push(a, c, b); indices.push(b, c, d);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function setupCamera() {
  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1200);
  updateCamera(0);
}

function setupLighting() {
  const hemi = new THREE.HemisphereLight(0xffffee, 0x445566, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4d6, 1.8);
  sun.position.set(150, 220, 80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 600;
  sun.shadow.camera.left = sun.shadow.camera.right = 160;
  sun.shadow.camera.top = 160; sun.shadow.camera.bottom = -160;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  scene.add(new THREE.AmbientLight(0x6688aa, 0.4));
}

function setupTerrain() {
  const size = 4000, div = 80;
  const geo = new THREE.PlaneGeometry(size, size, div, div);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cWater = new THREE.Color(0x1a3a5c);
  const cSand = new THREE.Color(0xd4c4a0);
  const cGrass = new THREE.Color(0x2d5a27);
  const cRock = new THREE.Color(0x5a6b7a);
  const cSnow = new THREE.Color(0xe8f0f8);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    let c;
    if (h < 2) c = cWater.lerp(cSand, (h + 2) / 4);
    else if (h < 12) c = cSand.lerp(cGrass, (h - 2) / 10);
    else if (h < 35) c = cGrass.lerp(cRock, (h - 12) / 23);
    else if (h < 55) c = cRock.lerp(cSnow, (h - 35) / 20);
    else c = cSnow;
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function setupTrees() {
  for (let i = 0; i < 180; i++) {
    const x = (Math.random() - 0.5) * 3600, z = (Math.random() - 0.5) * 3600;
    const h = terrainHeight(x, z);
    if (h < 3 || h > 50) continue;
    const tree = createTree();
    tree.position.set(x, h, z);
    tree.rotation.y = Math.random() * Math.PI * 2;
    tree.scale.setScalar(0.7 + Math.random() * 0.6);
    scene.add(tree);
    trees.push(tree);
  }
}

function createTree() {
  const g = new THREE.Group();
  const trunkH = 2.2 + Math.random() * 1.2;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.35, trunkH, 6),
    new THREE.MeshStandardMaterial({ color: 0x3d2314, roughness: 0.9, flatShading: true })
  );
  trunk.position.y = trunkH / 2; trunk.castShadow = true;
  g.add(trunk);
  const layers = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < layers; i++) {
    const r = 1.3 - i * 0.25, h = 2.8 - i * 0.6;
    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(r, h, 6),
      new THREE.MeshStandardMaterial({ color: 0x1e4a1a, roughness: 0.85, flatShading: true })
    );
    leaves.position.y = trunkH + i * (h * 0.65); leaves.castShadow = true;
    g.add(leaves);
  }
  return g;
}

function setupMountains() {
  for (let i = 0; i < 8; i++) {
    const x = (Math.random() - 0.5) * 3800, z = (Math.random() - 0.5) * 3800;
    const baseH = terrainHeight(x, z);
    const mH = 80 + Math.random() * 120;
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(35 + Math.random() * 25, mH, 6),
      new THREE.MeshStandardMaterial({ color: 0x4a5a6a, flatShading: true, vertexColors: false })
    );
    m.position.set(x, baseH + mH / 2, z);
    m.rotation.y = Math.random() * Math.PI;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    mountains.push(m);
  }
}

function setupClouds() {
  for (let i = 0; i < 12; i++) {
    const c = new THREE.Group();
    const count = 3 + Math.floor(Math.random() * 4);
    for (let j = 0; j < count; j++) {
      const s = new THREE.Mesh(
        new THREE.SphereGeometry(6 + Math.random() * 10, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, depthWrite: false })
      );
      s.position.set((Math.random() - 0.5) * 30, Math.random() * 8, (Math.random() - 0.5) * 30);
      s.scale.setScalar(0.7 + Math.random() * 0.5);
      c.add(s);
    }
    c.position.set((Math.random() - 0.5) * 3000, 100 + Math.random() * 100, (Math.random() - 0.5) * 3000);
    c.userData.speed = 0.3 + Math.random() * 0.6;
    c.userData.dir = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    clouds.push(c);
    scene.add(c);
  }
}

function setupThermals() {
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + Math.random() * 0.3;
    const r = 400 + Math.random() * 600;
    const x = Math.sin(angle) * r, z = Math.cos(angle) * r;
    const baseY = terrainHeight(x, z) + 5;
    const t = { x, z, baseY, radius: 28, topY: baseY + 200, angle: Math.random() * Math.PI * 2, particles: [] };
    const particleGeo = new THREE.RingGeometry(6, 8, 12);
    const particleMat = new THREE.MeshBasicMaterial({ color: 0x4ecdc4, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
    for (let j = 0; j < 8; j++) {
      const p = new THREE.Mesh(particleGeo, particleMat);
      p.position.set(x, baseY + j * 25, z);
      p.rotation.x = Math.PI / 2;
      p.userData.offset = j;
      scene.add(p);
      t.particles.push(p);
    }
    const coreGeo = new THREE.CylinderGeometry(28, 12, 200, 16, 1, true);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x4ecdc4, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.set(x, baseY + 100, z);
    scene.add(core);
    t.core = core;
    thermals.push(t);
  }
}

function setupSkyRings() {
  const path = [];
  for (let i = 0; i < 20; i++) {
    const t = i / 19;
    const angle = t * Math.PI * 4;
    const radius = 180 + Math.sin(t * Math.PI * 3) * 80;
    const y = 55 + Math.sin(angle * 1.5) * 25 + t * 30;
    path.push(new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius));
  }
  path.forEach((pos, i) => {
    const ring = createSkyRing(pos);
    ring.userData.index = i;
    ring.userData.path = path;
    skyRings.push(ring);
    scene.add(ring);
  });
}

function createSkyRing(pos) {
  const g = new THREE.Group();
  const ringGeo = new THREE.TorusGeometry(2.5, 0.15, 12, 32);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0xffd700, emissiveIntensity: 1.8, roughness: 0.05, metalness: 0.6 });
  const mesh = new THREE.Mesh(ringGeo, ringMat);
  mesh.castShadow = true;
  g.add(mesh);

  const glowGeo = new THREE.TorusGeometry(3.0, 0.06, 10, 24);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.rotation.x = Math.PI / 2;
  g.add(glow);

  const particleGeo = new THREE.RingGeometry(2.8, 3.2, 16);
  const particleMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Mesh(particleGeo, particleMat);
    p.rotation.x = Math.PI / 2;
    p.userData.phase = i * Math.PI / 2;
    g.add(p);
    g.userData.particles = g.userData.particles || [];
    g.userData.particles.push(p);
  }

  g.position.copy(pos);
  return g;
}

function setupJoystick() {
  const base = document.getElementById('joystick-base');
  const knob = document.getElementById('joystick-knob');
  let activePointerId = null;
  let baseRect = base.getBoundingClientRect();
  const maxRadius = 54;

  function updateRect() { baseRect = base.getBoundingClientRect(); }
  window.addEventListener('resize', updateRect, { passive: true });
  window.addEventListener('scroll', updateRect, { passive: true });

  function processMove(clientX, clientY) {
    // Refresh rect on every move to handle viewport changes (iOS address bar, etc.)
    baseRect = base.getBoundingClientRect();
    const cx = baseRect.left + baseRect.width / 2;
    const cy = baseRect.top + baseRect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) { dx = dx / dist * maxRadius; dy = dy / dist * maxRadius; }
    input.joyX = THREE.MathUtils.clamp(dx / maxRadius, -1, 1);
    input.joyY = THREE.MathUtils.clamp(dy / maxRadius, -1, 1);
    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }

  function onPointerDown(e) {
    if (state !== 'playing') return;
    if (activePointerId !== null) return;
    // Only handle primary pointer (touch or mouse)
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    activePointerId = e.pointerId;
    try { base.setPointerCapture(activePointerId); } catch (_) {}
    base.classList.add('active');
    processMove(e.clientX, e.clientY);
    unlockAudio();
  }

  function onPointerMove(e) {
    if (activePointerId === null) return;
    if (e.pointerId !== activePointerId) return;
    e.preventDefault();
    processMove(e.clientX, e.clientY);
  }

  function onPointerUp(e) {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    base.classList.remove('active');
    try { base.releasePointerCapture(e.pointerId); } catch (_) {}
    input.joyX = 0; input.joyY = 0;
    knob.style.transform = 'translate3d(0px, 0px, 0)';
  }

  // Use only pointer events (touch-action: none on base ensures pointer events fire on touch)
  base.addEventListener('pointerdown', onPointerDown, { passive: false });
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('pointercancel', onPointerUp, { passive: true });
  window.addEventListener('pointerleave', onPointerUp, { passive: true });

  // Keyboard fallback (attached to window for global capture)
  window.addEventListener('keydown', e => {
    if (state !== 'playing') return;
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': keys.left = true; break;
      case 'ArrowRight': case 'KeyD': keys.right = true; break;
      case 'ArrowUp': case 'KeyW': keys.up = true; break;
      case 'ArrowDown': case 'KeyS': keys.down = true; break;
      case 'Space': e.preventDefault(); keys.flap = true; input.flap = true; playFlap(); break;
    }
  });
  window.addEventListener('keyup', e => {
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': keys.left = false; break;
      case 'ArrowRight': case 'KeyD': keys.right = false; break;
      case 'ArrowUp': case 'KeyW': keys.up = false; break;
      case 'ArrowDown': case 'KeyS': keys.down = false; break;
      case 'Space': keys.flap = false; input.flap = false; break;
    }
  });
}

function setupAudio() {
  const unlock = () => {
    unlockAudio();
    document.removeEventListener('pointerdown', unlock);
    document.removeEventListener('keydown', unlock);
  };
  document.addEventListener('pointerdown', unlock, { once: true, passive: true });
  document.addEventListener('keydown', unlock, { once: true, passive: true });
}

function unlockAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    createWindSynth();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  audioReady = true;
}

function createWindSynth() {
  const bufferSize = 4096;
  const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

  windNoise = audioCtx.createBufferSource();
  windNoise.buffer = noiseBuffer;
  windNoise.loop = true;

  windFilter = audioCtx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 400;
  windFilter.Q.value = 0.8;

  windGain = audioCtx.createGain();
  windGain.gain.value = 0;

  windNoise.connect(windFilter).connect(windGain).connect(audioCtx.destination);
  windNoise.start();
}

function updateWindSound(spd, bank) {
  if (!audioCtx || !windNoise) return;
  const t = audioCtx.currentTime;
  const speedFactor = THREE.MathUtils.clamp(spd / 42, 0, 1);
  const bankFactor = Math.abs(bank) / 0.85;
  const intensity = THREE.MathUtils.clamp(0.15 + speedFactor * 0.7 + bankFactor * 0.3, 0, 1);
  windGain.gain.setTargetAtTime(intensity * 0.35, t, 0.08);
  windFilter.frequency.setTargetAtTime(200 + speedFactor * 1200 + bankFactor * 400, t, 0.08);
  windFilter.Q.setTargetAtTime(0.6 + intensity * 1.2, t, 0.08);
}

function playChime(mult) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const baseFreq = 523.25 * Math.pow(2, Math.min(mult - 1, 1) * 2);
  [0, 1, 2].forEach(i => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = baseFreq * Math.pow(1.5, i);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + 0.5);
  });
}

function playFlap() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(220, t);
  o.frequency.exponentialRampToValueAtTime(600, t + 0.08);
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  o.connect(g).connect(audioCtx.destination);
  o.start(t);
  o.stop(t + 0.12);
}

function playThermalEnter() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  [0, 1, 2, 3].forEach(i => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = 261.63 * Math.pow(1.25, i);
    g.gain.setValueAtTime(0.05, t + i * 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    o.connect(g).connect(audioCtx.destination);
    o.start(t + i * 0.05);
    o.stop(t + 1.5);
  });
}

function setupEventListeners() {
  document.getElementById('start-btn').addEventListener('click', startGame);
  document.getElementById('restart-btn').addEventListener('click', startGame);
  // Joystick base click/tap for flap (pointerdown already handled by joystick, but click fires after)
  document.getElementById('joystick-base').addEventListener('click', e => {
    if (state === 'playing') { input.flap = true; playFlap(); }
  });
}

function startGame() {
  state = 'playing';
  score = 0; rings = 0; combo = 1; comboTimer = 0; maxAltitude = 0;
  birdRoot.position.set(0, 75, 0);
  velocity.set(0, 0, -20);
  birdRoot.quaternion.set(0, 0, 0, 1);
  pitch = roll = yaw = 0;
  input.joyX = input.joyY = input.flap = false;
  keys.left = keys.right = keys.up = keys.down = keys.flap = false;
  document.getElementById('start-screen').classList.add('hidden');
  document.getElementById('gameover-screen').classList.add('hidden');
  unlockAudio();
  lastTime = performance.now();
  clock.start();
}

function gameOver() {
  if (state === 'gameover') return;
  state = 'gameover';
  document.getElementById('final-score').textContent = score.toLocaleString();
  document.getElementById('final-rings').textContent = rings;
  document.getElementById('final-max-alt').textContent = `${Math.round(maxAltitude)} מ׳`;
  document.getElementById('gameover-screen').classList.remove('hidden');
}

function updateHUD() {
  document.getElementById('speed-value').textContent = speed.toFixed(1);
  document.getElementById('speed-bar-fill').style.width = `${THREE.MathUtils.clamp(speed / 42, 0, 1) * 100}%`;
  document.getElementById('altitude-value').textContent = Math.max(0, Math.round(altitude));
  document.getElementById('score-value').textContent = score.toLocaleString();
  document.getElementById('rings-value').textContent = rings;
  document.getElementById('combo-value').textContent = `x${combo.toFixed(1)}`;

  const altPill = document.getElementById('altitude-pill');
  altPill.classList.toggle('low-alt', altitude < 25 && altitude > 12);
  altPill.classList.toggle('critical-alt', altitude <= 12);

  const trimMarker = document.getElementById('trim-marker');
  const trimNorm = THREE.MathUtils.clamp(aoa / CONFIG.maxLiftAoA, -1, 1);
  trimMarker.style.left = `${50 + trimNorm * 45}%`;
}

function showStartScreen() {
  state = 'menu';
  document.getElementById('start-screen').classList.remove('hidden');
  document.getElementById('gameover-screen').classList.add('hidden');
}

function updatePhysics(dt) {
  const kx = keys.right ? 1 : keys.left ? -1 : 0;
  const ky = keys.up ? 1 : keys.down ? -1 : 0;
  const inputX = input.joyX !== 0 ? input.joyX : kx;
  const inputY = input.joyY !== 0 ? -input.joyY : ky;

  const forward = tempVec3.set(0, 0, -1).applyQuaternion(birdRoot.quaternion);
  const right = tempVec3.set(1, 0, 0).applyQuaternion(birdRoot.quaternion);
  const up = tempVec3.set(0, 1, 0).applyQuaternion(birdRoot.quaternion);

  speed = velocity.length();
  const airspeed = Math.max(speed, 0.1);
  const forwardSpeed = velocity.dot(forward);
  const verticalSpeed = velocity.y;
  aoa = Math.atan2(-verticalSpeed, Math.abs(forwardSpeed));

  let inThermal = false;
  thermals.forEach(t => {
    const d = Math.hypot(birdRoot.position.x - t.x, birdRoot.position.z - t.z);
    if (d < t.radius && birdRoot.position.y < t.topY) {
      velocity.y += CONFIG.thermalLift * dt;
      inThermal = true;
    }
  });

  const clampedAoa = THREE.MathUtils.clamp(aoa, -CONFIG.maxLiftAoA, CONFIG.maxLiftAoA);
  const liftForce = 0.5 * 1.225 * CONFIG.wingArea * CONFIG.liftCoefficient * clampedAoa * airspeed * airspeed;
  const dragForce = 0.5 * 1.225 * CONFIG.wingArea * (CONFIG.dragCoefficient + CONFIG.inducedDragFactor * Math.abs(aoa)) * airspeed * airspeed;

  isStalled = Math.abs(aoa) > CONFIG.stallAoA;
  if (isStalled) pitch -= 0.8 * dt;

  if (input.flap && speed < CONFIG.diveSpeedLimit) {
    velocity.addScaledVector(up, CONFIG.flapImpulse * dt);
    if (!keys.flap) playFlap();
  }

  const liftDir = tempVec3.crossVectors(forward, right).normalize();
  if (liftDir.dot(up) < 0) liftDir.negate();
  velocity.addScaledVector(liftDir, (liftForce / CONFIG.mass) * dt);
  velocity.addScaledVector(forward.clone().negate(), (dragForce / CONFIG.mass) * dt);
  velocity.y -= CONFIG.gravity * dt;

  if (speed > CONFIG.maxSpeed) velocity.multiplyScalar(CONFIG.maxSpeed / speed);

  const targetRoll = -inputX * CONFIG.maxBankAngle;
  const targetPitch = inputY * CONFIG.climbAoA;
  roll = THREE.MathUtils.lerp(roll, targetRoll, CONFIG.rollRate * dt);
  pitch = THREE.MathUtils.lerp(pitch, targetPitch, CONFIG.pitchRate * dt);
  yaw += -roll * CONFIG.turnFactor * dt;

  tempEuler.set(pitch, yaw, roll, 'YXZ');
  tempQuat.setFromEuler(tempEuler);
  birdRoot.quaternion.slerp(tempQuat, 0.12);

  birdRoot.position.addScaledVector(velocity, dt);

  const groundY = terrainHeight(birdRoot.position.x, birdRoot.position.z);
  altitude = birdRoot.position.y - groundY;
  maxAltitude = Math.max(maxAltitude, altitude);

  if (birdRoot.position.y < groundY + 1.8) {
    birdRoot.position.y = groundY + 1.8;
    if (velocity.y < 0) velocity.y = 0;
    if (state === 'playing') gameOver();
  }

  animateWings(dt, inThermal);
  updateTrails();
}

function animateWings(dt, inThermal) {
  const flapFreq = 8 + speed * 0.35;
  const flapAmp = 0.22 * (1 + Math.abs(roll) * 0.5);
  const flap = Math.sin(performance.now() * 0.001 * flapFreq) * flapAmp;
  const bankFlap = roll * 0.35;
  const thermalBoost = inThermal ? Math.sin(performance.now() * 0.005) * 0.08 : 0;

  leftWing.rotation.x = -flap + bankFlap + thermalBoost;
  rightWing.rotation.x = flap + bankFlap + thermalBoost;

  tail.rotation.x = -pitch * 0.6 + Math.sin(performance.now() * 0.003) * 0.03;
  head.rotation.x = -pitch * 0.3;
  head.rotation.z = -roll * 0.25;
}

function updateTrails() {
  const tipOffset = new THREE.Vector3(0, 0, 0.35);
  const leftTipPos = tempVec3.set(-3.35, 0, 0.35).applyQuaternion(birdRoot.quaternion).add(birdRoot.position);
  const rightTipPos = tempVec3_2.set(3.35, 0, 0.35).applyQuaternion(birdRoot.quaternion).add(birdRoot.position);

  [leftTrail, rightTrail].forEach((trail, i) => {
    const pos = trail.geometry.attributes.position.array;
    const tip = i === 0 ? leftTipPos : rightTipPos;
    for (let k = 0; k < pos.length - 3; k += 3) {
      pos[k] = pos[k + 3]; pos[k + 1] = pos[k + 4]; pos[k + 2] = pos[k + 5];
    }
    pos[pos.length - 3] = tip.x; pos[pos.length - 2] = tip.y; pos[pos.length - 1] = tip.z;
    trail.geometry.attributes.position.needsUpdate = true;
    trail.material.opacity = THREE.MathUtils.clamp(speed / 30 * 0.6, 0, 0.6);
  });
}

function updateCamera(dt) {
  const offset = CONFIG.cameraOffset.clone().applyQuaternion(birdRoot.quaternion);
  const targetPos = birdRoot.position.clone().add(offset);
  camera.position.lerp(targetPos, 1 - Math.exp(-CONFIG.cameraLerp * dt));

  const lookAt = birdRoot.position.clone().add(tempVec3.set(0, 0, -CONFIG.cameraLookAhead).applyQuaternion(birdRoot.quaternion));
  camera.lookAt(lookAt);

  const bankFactor = roll * 0.25;
  camera.rotation.z = THREE.MathUtils.lerp(camera.rotation.z, bankFactor, dt * 8);

  const targetFov = THREE.MathUtils.clamp(60 + speed * 1.4, 60, 85);
  camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, dt * 5);
  camera.updateProjectionMatrix();
}

function updateEnvironment(dt) {
  clouds.forEach(c => {
    c.position.addScaledVector(c.userData.dir, c.userData.speed * dt * 10);
    if (Math.abs(c.position.x) > 2000) c.userData.dir.x *= -1;
    if (Math.abs(c.position.z) > 2000) c.userData.dir.z *= -1;
  });

  thermals.forEach(t => {
    t.angle += 0.015;
    t.particles.forEach((p, j) => {
      p.position.x = t.x + Math.sin(t.angle + j * 0.8) * (8 + j * 2);
      p.position.z = t.z + Math.cos(t.angle + j * 0.8) * (8 + j * 2);
      p.position.y = t.baseY + j * 25 + Math.sin(t.angle * 2 + j) * 3;
      p.rotation.z += 0.02;
      p.material.opacity = 0.15 + Math.sin(t.angle * 3 + j) * 0.1;
    });
    t.core.rotation.y += 0.008;
    t.core.material.opacity = 0.04 + Math.sin(t.angle) * 0.02;
  });

  skyRings.forEach(ring => {
    ring.rotation.y += 0.025;
    ring.rotation.z += 0.015;
    if (ring.userData.particles) {
      ring.userData.particles.forEach((p, i) => {
        p.rotation.z += 0.03;
        p.position.y = Math.sin(performance.now() * 0.002 + i) * 0.3;
        p.material.opacity = 0.2 + Math.sin(performance.now() * 0.003 + i) * 0.1;
      });
    }
    if (birdRoot.position.distanceTo(ring.position) < 4.5) collectRing(ring);
  });

  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) { combo = 1; comboTimer = 0; }
  }
}

function collectRing(ring) {
  score += Math.round(CONFIG.ringScore * combo);
  rings++;
  comboTimer = CONFIG.comboTime;
  combo += 0.25;
  const forward = tempVec3.set(0, 0, -1).applyQuaternion(birdRoot.quaternion);
  velocity.addScaledVector(forward, 6);
  playChime(combo);

  const path = ring.userData.path;
  const idx = (ring.userData.index + 1) % path.length;
  ring.position.copy(path[idx]);
  ring.userData.index = idx;

  const burst = createRingBurst(ring.position.clone());
  scene.add(burst);
  setTimeout(() => { scene.remove(burst); burst.geometry.dispose(); burst.material.dispose(); }, 800);
}

function createRingBurst(pos) {
  const g = new THREE.BufferGeometry();
  const count = 30;
  const positions = new Float32Array(count * 3);
  const velocities = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3] = pos.x; positions[i * 3 + 1] = pos.y; positions[i * 3 + 2] = pos.z;
    const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const spd = 3 + Math.random() * 5;
    velocities.push(dir.multiplyScalar(spd));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const m = new THREE.PointsMaterial({ color: 0xffd700, size: 0.35, transparent: true, opacity: 0.9, depthWrite: false });
  const mesh = new THREE.Points(g, m);
  mesh.userData.velocities = velocities;
  mesh.userData.life = 1.0;
  const animateBurst = (dt) => {
    mesh.userData.life -= dt;
    if (mesh.userData.life <= 0) return false;
    const pos = mesh.geometry.attributes.position.array;
    for (let i = 0; i < count; i++) {
      pos[i * 3] += mesh.userData.velocities[i].x * dt;
      pos[i * 3 + 1] += mesh.userData.velocities[i].y * dt;
      pos[i * 3 + 2] += mesh.userData.velocities[i].z * dt;
      mesh.userData.velocities[i].y -= 9.81 * dt;
    }
    mesh.geometry.attributes.position.needsUpdate = true;
    mesh.material.opacity = mesh.userData.life;
    mesh.material.size = 0.35 * mesh.userData.life;
    return true;
  };
  mesh.userData.animate = animateBurst;
  return mesh;
}

function animate(time) {
  frameId = requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  if (state === 'playing') {
    updatePhysics(dt);
    updateEnvironment(dt);
    updateCamera(dt);
    updateWindSound(speed, roll);
    updateHUD();
  } else if (state === 'menu') {
    birdRoot.position.y = 75 + Math.sin(now * 0.001) * 1.5;
    birdRoot.rotation.y = now * 0.00015;
    updateCamera(dt);
  }

  const bursts = scene.children.filter(c => c.userData?.animate);
  bursts.forEach(b => { if (!b.userData.animate(dt)) { scene.remove(b); b.geometry.dispose(); b.material.dispose(); } });

  renderer.render(scene, camera);
}

init().catch(console.error);