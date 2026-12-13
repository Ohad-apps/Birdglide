import * as THREE from 'https://esm.sh/three@0.165.0';

const CONFIG = {
  gravity: 9.81, mass: 1.0, wingArea: 0.6, liftCoefficient: 1.4,
  dragCoefficient: 0.07, inducedDragFactor: 0.04, maxLiftAoA: 0.4,
  stallAoA: 0.5, rollRate: 4.0, yawRate: 2.0, pitchRate: 2.5,
  flapImpulse: 10.0, minSpeed: 2.0, maxSpeed: 55.0,
  cameraLerp: 7.0, cameraOffset: new THREE.Vector3(0, 2.5, 7), cameraLookAhead: 9.0,
  thermalLift: 14.0, ringScore: 100, comboTime: 3.0
};

let scene, camera, renderer;
let bird, leftWing, rightWing, leftTrail, rightTrail;
let velocity = new THREE.Vector3();
let pitch = 0, roll = 0, yaw = 0, speed = 0, altitude = 0, aoa = 0;
let isStalled = false, state = 'menu';
let score = 0, rings = 0, combo = 1, comboTimer = 0;
let audioCtx, windOsc, windGain, audioReady = false;
let joystick, keys = {};
const thermals = [], skyRings = [], clouds = [];
let lastTime = 0;
let frameId = null;
const tempVec3 = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempEuler = new THREE.Euler();

function terrainHeight(x, z) {
  return Math.sin(x * 0.007) * Math.cos(z * 0.007) * 12 +
         Math.sin(x * 0.02 + z * 0.015) * 6 +
         Math.cos(x * 0.012 - z * 0.025) * 4;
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
  lastTime = performance.now();
  showStartScreen();
  document.getElementById('loading-screen').classList.add('hidden');
  animate();
}

function setupRenderer() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x87CEEB, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.getElementById('game-container').prepend(renderer.domElement);
  window.addEventListener('resize', onResize);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  joystick?.resize();
}

function setupScene() {
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x87CEEB, 60, 320);
  const skyGeo = new THREE.SphereGeometry(600, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { topColor: { value: new THREE.Color(0x4A90D9) }, bottomColor: { value: new THREE.Color(0x87CEEB) }, offset: { value: 0.5 }, exponent: { value: 0.6 } },
    vertexShader: `varying vec3 vWorldPosition; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorldPosition = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 topColor; uniform vec3 bottomColor; uniform float offset; uniform float exponent; varying vec3 vWorldPosition; void main() { float h = normalize(vWorldPosition + offset).y; gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0); }`,
    side: THREE.BackSide, depthWrite: false
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
}

function setupBird() {
  bird = new THREE.Group();
  bird.position.set(0, 90, 0);
  scene.add(bird);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.15 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xe8f4f8, roughness: 0.3, metalness: 0.05, side: THREE.DoubleSide });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.9, 12, 1, true), bodyMat);
  body.rotation.x = Math.PI / 2; body.rotation.z = Math.PI;
  body.castShadow = body.receiveShadow = true;
  bird.add(body);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), new THREE.MeshStandardMaterial({ color: 0x4ecdc4, emissive: 0x4ecdc4, emissiveIntensity: 0.5 }));
  cockpit.position.set(0, 0.1, -0.4); cockpit.castShadow = true;
  bird.add(cockpit);

  const wingGeo = new THREE.BoxGeometry(3.4, 0.07, 0.8);
  leftWing = new THREE.Mesh(wingGeo, wingMat); leftWing.position.set(-1.75, 0, 0);
  rightWing = new THREE.Mesh(wingGeo, wingMat); rightWing.position.set(1.75, 0, 0);
  leftWing.castShadow = rightWing.castShadow = true;
  bird.add(leftWing, rightWing);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 6, 1, true), bodyMat);
  tail.rotation.x = -Math.PI / 2; tail.position.set(0, 0, 1.1); tail.scale.set(1, 1, 0.6);
  tail.castShadow = tail.receiveShadow = true;
  bird.add(tail);

  [leftWing, rightWing].forEach((wing, i) => {
    const trail = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x4ecdc4, transparent: true, opacity: 0.45 })
    );
    trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(60), 3));
    bird.add(trail);
    if (i === 0) leftTrail = trail; else rightTrail = trail;
  });

  const tipGeo = new THREE.ConeGeometry(0.05, 0.2, 6);
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x4ecdc4, emissive: 0x4ecdc4, emissiveIntensity: 0.8 });
  [leftWing, rightWing].forEach(w => {
    const tip = new THREE.Mesh(tipGeo, tipMat); tip.position.set(w.position.x, 0, 0.45); tip.rotation.x = Math.PI / 2;
    w.add(tip);
  });
}

function setupCamera() {
  camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1000);
  updateCamera(0);
}

function setupLighting() {
  const hemi = new THREE.HemisphereLight(0xffffee, 0x445566, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff5e6, 1.6);
  sun.position.set(120, 180, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 500;
  sun.shadow.camera.left = sun.shadow.camera.right = 120;
  sun.shadow.camera.top = 120; sun.shadow.camera.bottom = -120;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  scene.add(new THREE.AmbientLight(0x6688aa, 0.35));
}

function setupTerrain() {
  const size = 3000, div = 60;
  const geo = new THREE.PlaneGeometry(size, size, div, div);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(0x2d4a3e), cHigh = new THREE.Color(0x6b8c6a);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
    const t = THREE.MathUtils.smoothstep(0, 20, h);
    const c = cLow.lerp(cHigh, t);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function setupTrees() {
  for (let i = 0; i < 120; i++) {
    const x = (Math.random() - 0.5) * 2600, z = (Math.random() - 0.5) * 2600;
    const tree = createTree();
    tree.position.set(x, terrainHeight(x, z), z);
    scene.add(tree);
  }
}

function createTree() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x3d2314, roughness: 0.9, flatShading: true }));
  trunk.position.y = 1.3; trunk.castShadow = true;
  g.add(trunk);
  const leaves = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4.2, 6), new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.8, flatShading: true }));
  leaves.position.y = 4.2; leaves.castShadow = true;
  g.add(leaves);
  return g;
}

function setupMountains() {
  for (let i = 0; i < 6; i++) {
    const x = (Math.random() - 0.5) * 2800, z = (Math.random() - 0.5) * 2800;
    const m = new THREE.Mesh(new THREE.ConeGeometry(40, 120, 6), new THREE.MeshStandardMaterial({ color: 0x5a6b7a, flatShading: true }));
    m.position.set(x, terrainHeight(x, z) + 60, z);
    m.rotation.y = Math.random() * Math.PI;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
}

function setupClouds() {
  for (let i = 0; i < 10; i++) {
    const c = new THREE.Group();
    for (let j = 0; j < 4; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(8 + Math.random() * 6, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 }));
      s.position.set((Math.random() - 0.5) * 20, Math.random() * 5, (Math.random() - 0.5) * 20);
      c.add(s);
    }
    c.position.set((Math.random() - 0.5) * 2000, 120 + Math.random() * 80, (Math.random() - 0.5) * 2000);
    c.userData.speed = 0.05 + Math.random() * 0.1;
    c.userData.dir = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    clouds.push(c);
    scene.add(c);
  }
}

function setupThermals() {
  for (let i = 0; i < 6; i++) {
    const x = (Math.random() - 0.5) * 1800, z = (Math.random() - 0.5) * 1800;
    const baseY = terrainHeight(x, z);
    const t = { x, z, baseY, radius: 30, topY: baseY + 180, angle: Math.random() * Math.PI * 2, rings: [] };
    const ringGeo = new THREE.RingGeometry(8, 10, 16);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x4ecdc4, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
    for (let j = 0; j < 5; j++) {
      const r = new THREE.Mesh(ringGeo, ringMat);
      r.position.set(x, baseY + j * 40, z);
      r.rotation.x = Math.PI / 2;
      scene.add(r);
      t.rings.push(r);
    }
    thermals.push(t);
  }
}

function setupSkyRings() {
  const path = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 3;
    path.push(new THREE.Vector3(Math.sin(a) * 220, 70 + Math.sin(a * 2) * 30, Math.cos(a) * 220));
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
  const g = new THREE.TorusGeometry(2.2, 0.18, 16, 32);
  const m = new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0xffd700, emissiveIntensity: 1.5, roughness: 0.1, metalness: 0.5 });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.copy(pos);
  mesh.castShadow = true;
  const glow = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.05, 12, 24), new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true, opacity: 0.4, side: THREE.DoubleSide }));
  glow.rotation.x = Math.PI / 2;
  mesh.add(glow);
  return mesh;
}

function setupJoystick() {
  const canvas = document.getElementById('joystick-canvas');
  const ctx = canvas.getContext('2d');
  const area = document.getElementById('joystick-area');
  let dpr = window.devicePixelRatio;
  let rect = area.getBoundingClientRect();

  joystick = {
    canvas, ctx, x: 0, y: 0, radius: 0, knobRadius: 0, active: false, pointerId: null, knobX: 0, knobY: 0,
    resize() {
      rect = area.getBoundingClientRect();
      dpr = window.devicePixelRatio;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvas.style.width = rect.width + 'px';
      canvas.style.height = rect.height + 'px';
      this.x = canvas.width / 2;
      this.y = canvas.height - 110 * dpr;
      this.radius = 75 * dpr;
      this.knobRadius = 38 * dpr;
      this.draw();
    },
    draw() {
      const { ctx, x, y, radius, knobRadius, knobX, knobY } = this;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(17,24,39,0.55)'; ctx.fill();
      ctx.strokeStyle = 'rgba(78,205,196,0.45)'; ctx.lineWidth = 2 * dpr; ctx.stroke();
      const kx = knobX * radius, ky = knobY * radius;
      ctx.beginPath(); ctx.arc(kx, ky, knobRadius, 0, Math.PI * 2);
      const grad = ctx.createRadialGradient(kx, ky, 0, kx, ky, knobRadius);
      grad.addColorStop(0, '#4ecdc4'); grad.addColorStop(1, '#3dbdb5');
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * dpr; ctx.stroke();
      ctx.restore();
    },
    setKnob(nx, ny) {
      const len = Math.hypot(nx, ny);
      if (len > 1) { nx /= len; ny /= len; }
      this.knobX = nx; this.knobY = ny; this.draw();
    },
    reset() { this.active = false; this.pointerId = null; this.knobX = 0; this.knobY = 0; this.draw(); area.classList.remove('active'); }
  };
  joystick.resize();

  function getClientXY(e) {
    if (e.touches && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    return { x: e.clientX, y: e.clientY };
  }

  function onStart(e) {
    if (state !== 'playing') return;
    if (joystick.active) return;
    const pt = getClientXY(e);
    const tx = (pt.x - rect.left) * dpr;
    const ty = (pt.y - rect.top) * dpr;
    const dx = tx - joystick.x, dy = ty - joystick.y;
    if (Math.hypot(dx, dy) <= joystick.radius * 1.6) {
      joystick.active = true;
      joystick.pointerId = e.pointerId ?? (e.changedTouches ? e.changedTouches[0].identifier : null);
      area.classList.add('active');
      joystick.setKnob(dx / joystick.radius, dy / joystick.radius);
      unlockAudio();
    }
  }

  function onMove(e) {
    if (!joystick.active) return;
    const pid = e.pointerId ?? (e.changedTouches ? e.changedTouches[0].identifier : null);
    if (pid !== joystick.pointerId) return;
    const pt = getClientXY(e);
    const tx = (pt.x - rect.left) * dpr;
    const ty = (pt.y - rect.top) * dpr;
    joystick.setKnob((tx - joystick.x) / joystick.radius, (ty - joystick.y) / joystick.radius);
  }

  function onEnd(e) {
    if (!joystick.active) return;
    const pid = e.pointerId ?? (e.changedTouches ? e.changedTouches[0].identifier : null);
    if (pid === joystick.pointerId) joystick.reset();
  }

  area.addEventListener('pointerdown', onStart, { passive: false });
  area.addEventListener('touchstart', onStart, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('touchend', onEnd);
  window.addEventListener('pointercancel', onEnd);
  window.addEventListener('touchcancel', onEnd);
}

function setupAudio() {
  const unlock = () => {
    unlockAudio();
    document.removeEventListener('pointerdown', unlock);
    document.removeEventListener('keydown', unlock);
    document.removeEventListener('touchstart', unlock);
  };
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
  document.addEventListener('touchstart', unlock, { once: true });
}

function unlockAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    startWind();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  audioReady = true;
}

function startWind() {
  if (!audioCtx || windOsc) return;
  windOsc = audioCtx.createOscillator();
  windOsc.type = 'sawtooth';
  windGain = audioCtx.createGain();
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 900;
  windOsc.connect(filter).connect(windGain).connect(audioCtx.destination);
  windOsc.start();
}

function updateWindSound(spd) {
  if (!audioCtx || !windOsc) return;
  windOsc.frequency.setTargetAtTime(120 + spd * 9, audioCtx.currentTime, 0.1);
  windGain.gain.setTargetAtTime(THREE.MathUtils.clamp(0.03 + spd * 0.006, 0, 0.5), audioCtx.currentTime, 0.1);
}

function playChime() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  [660, 880, 1100].forEach(f => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + 0.4);
  });
}

function playFlap() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'square';
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(450, t + 0.1);
  g.gain.setValueAtTime(0.15, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  o.connect(g).connect(audioCtx.destination);
  o.start(t);
  o.stop(t + 0.15);
}

function setupEventListeners() {
  document.getElementById('start-btn').addEventListener('click', startGame);
  document.getElementById('restart-btn').addEventListener('click', startGame);
  window.addEventListener('keydown', e => {
    if (state !== 'playing') return;
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': keys.left = true; break;
      case 'ArrowRight': case 'KeyD': keys.right = true; break;
      case 'ArrowUp': case 'KeyW': keys.up = true; break;
      case 'ArrowDown': case 'KeyS': keys.down = true; break;
      case 'Space': e.preventDefault(); keys.flap = true; playFlap(); break;
    }
  });
  window.addEventListener('keyup', e => {
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': keys.left = false; break;
      case 'ArrowRight': case 'KeyD': keys.right = false; break;
      case 'ArrowUp': case 'KeyW': keys.up = false; break;
      case 'ArrowDown': case 'KeyS': keys.down = false; break;
      case 'Space': keys.flap = false; break;
    }
  });
  renderer.domElement.addEventListener('pointerdown', e => {
    if (state === 'playing' && !joystick.active) {
      keys.flap = true; playFlap();
    }
  }, { passive: true });
}

function startGame() {
  state = 'playing';
  score = 0; rings = 0; combo = 1; comboTimer = 0;
  bird.position.set(0, 90, 0);
  velocity.set(0, 0, 0);
  bird.quaternion.set(0, 0, 0, 1);
  pitch = roll = yaw = 0;
  document.getElementById('start-screen').classList.add('hidden');
  document.getElementById('gameover-screen').classList.add('hidden');
  unlockAudio();
  lastTime = performance.now();
}

function gameOver() {
  if (state === 'gameover') return;
  state = 'gameover';
  document.getElementById('final-stats').textContent = `ניקוד: ${score}  |  טבעות: ${rings}`;
  document.getElementById('gameover-screen').classList.remove('hidden');
}

function updateHUD() {
  document.getElementById('speed-value').textContent = speed.toFixed(1);
  document.getElementById('altitude-value').textContent = Math.max(0, altitude).toFixed(0);
  document.getElementById('score-value').textContent = score;
  document.getElementById('rings-value').textContent = rings;
  document.getElementById('combo-value').textContent = combo.toFixed(1) + 'x';
  const needle = document.getElementById('aoa-needle');
  const n = THREE.MathUtils.clamp(aoa / CONFIG.maxLiftAoA, -1, 1);
  needle.style.left = `${50 + n * 45}%`;
  needle.classList.toggle('stall', isStalled);
}

function showStartScreen() {
  document.getElementById('start-screen').classList.remove('hidden');
  document.getElementById('gameover-screen').classList.add('hidden');
}

function updatePhysics(dt) {
  const inputX = joystick.active ? joystick.knobX : (keys.right ? 1 : keys.left ? -1 : 0);
  const inputY = joystick.active ? -joystick.knobY : (keys.up ? 1 : keys.down ? -1 : 0);

  const forward = tempVec3.set(0, 0, -1).applyQuaternion(bird.quaternion);
  const right = tempVec3.set(1, 0, 0).applyQuaternion(bird.quaternion);
  const up = tempVec3.set(0, 1, 0).applyQuaternion(bird.quaternion);

  speed = velocity.length();
  const airspeed = Math.max(speed, 0.1);
  const forwardSpeed = velocity.dot(forward);
  const verticalSpeed = velocity.y;
  aoa = Math.atan2(-verticalSpeed, Math.abs(forwardSpeed));

  thermals.forEach(t => {
    const d = Math.hypot(bird.position.x - t.x, bird.position.z - t.z);
    if (d < t.radius && bird.position.y < t.topY) velocity.y += CONFIG.thermalLift * dt;
  });

  const liftForce = 0.5 * 1.225 * CONFIG.wingArea * CONFIG.liftCoefficient *
    Math.min(Math.max(aoa, -CONFIG.maxLiftAoA), CONFIG.maxLiftAoA) * airspeed * airspeed;
  const dragForce = 0.5 * 1.225 * CONFIG.wingArea *
    (CONFIG.dragCoefficient + CONFIG.inducedDragFactor * Math.abs(aoa)) * airspeed * airspeed;

  isStalled = Math.abs(aoa) > CONFIG.stallAoA;
  if (isStalled) pitch -= 0.6 * dt;

  const liftDir = tempVec3.crossVectors(forward, right).normalize();
  if (liftDir.dot(up) < 0) liftDir.negate();
  velocity.addScaledVector(liftDir, (liftForce / CONFIG.mass) * dt);
  velocity.addScaledVector(forward.clone().negate(), (dragForce / CONFIG.mass) * dt);
  velocity.y -= CONFIG.gravity * dt;

  if (speed > CONFIG.maxSpeed) velocity.multiplyScalar(CONFIG.maxSpeed / speed);

  const targetRoll = -inputX * Math.PI / 3.5;
  const targetPitch = inputY * CONFIG.maxLiftAoA;
  roll = THREE.MathUtils.lerp(roll, targetRoll, CONFIG.rollRate * dt);
  pitch = THREE.MathUtils.lerp(pitch, targetPitch, CONFIG.pitchRate * dt);
  yaw += inputX * 0.6 * CONFIG.yawRate * dt;

  tempEuler.set(pitch, yaw, roll, 'YXZ');
  tempQuat.setFromEuler(tempEuler);
  bird.quaternion.slerp(tempQuat, 0.15);

  bird.position.addScaledVector(velocity, dt);

  const groundY = terrainHeight(bird.position.x, bird.position.z);
  altitude = bird.position.y - groundY;
  if (bird.position.y < groundY + 1.6) {
    bird.position.y = groundY + 1.6;
    if (velocity.y < 0) velocity.y = 0;
    if (state === 'playing') gameOver();
  }

  animateWings(dt);
  updateTrails();
}

function animateWings(dt) {
  const flapSpeed = 10 + speed * 0.4;
  const flap = Math.sin(performance.now() * 0.001 * flapSpeed) * 0.25;
  leftWing.rotation.x = flap * (isStalled ? 2 : 1);
  rightWing.rotation.x = -flap * (isStalled ? 2 : 1);
}

function updateTrails() {
  const tips = [
    tempVec3.set(-1.75, 0, 0.45).applyQuaternion(bird.quaternion).add(bird.position),
    tempVec3.set(1.75, 0, 0.45).applyQuaternion(bird.quaternion).add(bird.position)
  ];
  [leftTrail, rightTrail].forEach((trail, i) => {
    const pos = trail.geometry.attributes.position.array;
    for (let k = 0; k < pos.length - 3; k += 3) {
      pos[k] = pos[k + 3]; pos[k + 1] = pos[k + 4]; pos[k + 2] = pos[k + 5];
    }
    const p = tips[i];
    pos[pos.length - 3] = p.x; pos[pos.length - 2] = p.y; pos[pos.length - 1] = p.z;
    trail.geometry.attributes.position.needsUpdate = true;
  });
}

function updateCamera(dt) {
  const offset = CONFIG.cameraOffset.clone().applyQuaternion(bird.quaternion);
  const targetPos = bird.position.clone().add(offset);
  camera.position.lerp(targetPos, 1 - Math.exp(-CONFIG.cameraLerp * dt));
  const lookAt = bird.position.clone().add(tempVec3.set(0, 0, -CONFIG.cameraLookAhead).applyQuaternion(bird.quaternion));
  camera.lookAt(lookAt);
  const targetFov = THREE.MathUtils.clamp(65 + speed * 1.2, 65, 95);
  camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, dt * 6);
  camera.updateProjectionMatrix();
}

function updateEnvironment(dt) {
  clouds.forEach(c => {
    c.position.addScaledVector(c.userData.dir, c.userData.speed * dt * 10);
    if (Math.abs(c.position.x) > 1500) c.userData.dir.x *= -1;
    if (Math.abs(c.position.z) > 1500) c.userData.dir.z *= -1;
  });

  thermals.forEach(t => {
    t.angle += 0.02;
    t.rings.forEach((r, j) => {
      r.position.x = t.x + Math.sin(t.angle + j) * 6;
      r.position.z = t.z + Math.cos(t.angle + j) * 6;
      r.position.y = t.baseY + j * 40 + Math.sin(t.angle * 2 + j) * 2;
      r.rotation.z += 0.02;
    });
  });

  skyRings.forEach(ring => {
    ring.rotation.y += 0.03;
    ring.rotation.z += 0.02;
    if (bird.position.distanceTo(ring.position) < 4) collectRing(ring);
  });

  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) { combo = 1; comboTimer = 0; }
  }
}

function collectRing(ring) {
  score += CONFIG.ringScore * Math.floor(combo);
  rings++;
  comboTimer = CONFIG.comboTime;
  combo += 0.25;
  const forward = tempVec3.set(0, 0, -1).applyQuaternion(bird.quaternion);
  velocity.addScaledVector(forward, 8);
  playChime();
  const path = ring.userData.path;
  const idx = (ring.userData.index + 1) % path.length;
  ring.position.copy(path[idx]);
  ring.userData.index = idx;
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
    updateWindSound(speed);
    updateHUD();
  } else if (state === 'menu') {
    updateCamera(dt);
  }
  renderer.render(scene, camera);
}

init().catch(console.error);