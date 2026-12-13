import * as THREE from 'https://esm.sh/three@0.165.0';

const PHYSICS = {
  gravity: 9.81, mass: 1.0, wingArea: 0.5, liftCoefficient: 1.2,
  dragCoefficient: 0.08, inducedDragFactor: 0.05, maxLiftAoA: 0.35,
  stallAoA: 0.45, rollRate: 3.0, yawRate: 1.5, pitchRate: 2.0,
  flapImpulse: 8.0, minSpeed: 2.0, maxSpeed: 40.0,
  cameraLerp: 8.0, cameraOffset: new THREE.Vector3(0, 3, 8), cameraLookAhead: 5.0
};
const GAME = {
  fogNear: 50, fogFar: 300, fogColor: 0x87CEEB,
  skyColorTop: 0x4A90D9, skyColorBottom: 0x87CEEB,
  groundSize: 2000, groundDivisions: 50
};

let scene, camera, renderer, clock, bird, joystick, audioCtx, flapSound;
let velocity = new THREE.Vector3(), angularVelocity = new THREE.Vector3();
let pitch = 0, roll = 0, yaw = 0, speed = 0, altitude = 0, aoa = 0;
let isStalled = false, joystickActive = false, lastJoystickPos = { x: 0, y: 0 };
const keys = { left: false, right: false, up: false, down: false, flap: false };

async function init() {
  await loadConfig();
  setupRenderer();
  setupScene();
  setupBird();
  setupCamera();
  setupLighting();
  setupGround();
  setupJoystick();
  setupAudio();
  setupEventListeners();
  clock = new THREE.Clock();
  document.getElementById('loading-screen').classList.add('hidden');
  animate();
}

async function loadConfig() {
  try {
    const res = await fetch('data.json');
    if (res.ok) {
      const data = await res.json();
      Object.assign(PHYSICS, data.physicsConfig);
      Object.assign(GAME, data.gameConfig);
      if (data.physicsConfig.cameraOffset) {
        const co = data.physicsConfig.cameraOffset;
        PHYSICS.cameraOffset = new THREE.Vector3(co.x, co.y, co.z);
      }
      if (data.gameConfig.fogColor) GAME.fogColor = parseColor(data.gameConfig.fogColor);
      if (data.gameConfig.skyColorTop) GAME.skyColorTop = parseColor(data.gameConfig.skyColorTop);
      if (data.gameConfig.skyColorBottom) GAME.skyColorBottom = parseColor(data.gameConfig.skyColorBottom);
    }
  } catch (e) { console.warn('Using default config'); }
}

function parseColor(val) {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const hex = val.replace('#', '0x');
    return parseInt(hex, 16);
  }
  return 0x87CEEB;
}

function setupRenderer() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(GAME.fogColor, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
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
  scene.fog = new THREE.Fog(GAME.fogColor, GAME.fogNear, GAME.fogFar);
  const skyGeo = new THREE.SphereGeometry(500, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { topColor: { value: new THREE.Color(GAME.skyColorTop) }, bottomColor: { value: new THREE.Color(GAME.skyColorBottom) }, offset: { value: 0.5 }, exponent: { value: 0.6 } },
    vertexShader: `varying vec3 vWorldPosition; void main() { vec4 worldPosition = modelMatrix * vec4(position, 1.0); vWorldPosition = worldPosition.xyz; gl_Position = projectionMatrix * viewMatrix * worldPosition; }`,
    fragmentShader: `uniform vec3 topColor; uniform vec3 bottomColor; uniform float offset; uniform float exponent; varying vec3 vWorldPosition; void main() { float h = normalize(vWorldPosition + offset).y; gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0); }`,
    side: THREE.BackSide, depthWrite: false
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
}

function setupBird() {
  bird = new THREE.Group();
  const bodyGeo = new THREE.ConeGeometry(0.3, 2.0, 8, 1, true);
  bodyGeo.rotateX(Math.PI / 2);
  bodyGeo.rotateZ(Math.PI);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.1, flatShading: true });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true; body.receiveShadow = true;
  bird.add(body);
  const wingGeo = new THREE.BoxGeometry(2.5, 0.05, 0.6);
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.4, metalness: 0.05, flatShading: true, side: THREE.DoubleSide });
  const leftWing = new THREE.Mesh(wingGeo, wingMat); leftWing.position.set(-1.3, 0, 0);
  const rightWing = new THREE.Mesh(wingGeo, wingMat); rightWing.position.set(1.3, 0, 0);
  leftWing.castShadow = true; rightWing.castShadow = true;
  bird.add(leftWing, rightWing);
  bird.userData.wings = [leftWing, rightWing];
  const tailGeo = new THREE.ConeGeometry(0.4, 0.8, 4, 1, true);
  tailGeo.rotateX(-Math.PI / 2);
  const tail = new THREE.Mesh(tailGeo, bodyMat);
  tail.position.set(0, 0, 1.2); tail.scale.set(1, 1, 0.5);
  tail.castShadow = true; bird.add(tail);
  bird.position.set(0, 50, 0);
  scene.add(bird);
}

function setupCamera() {
  camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.copy(bird.position).add(PHYSICS.cameraOffset);
}

function setupLighting() {
  const hemi = new THREE.HemisphereLight(0xffffee, 0x445566, 1.2);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff5e6, 1.5);
  sun.position.set(100, 200, 50);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 400;
  sun.shadow.camera.left = -100; sun.shadow.camera.right = 100;
  sun.shadow.camera.top = 100; sun.shadow.camera.bottom = -100;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const ambient = new THREE.AmbientLight(0x6688aa, 0.4);
  scene.add(ambient);
}

function setupGround() {
  const groundGeo = new THREE.PlaneGeometry(GAME.groundSize, GAME.groundSize, GAME.groundDivisions, GAME.groundDivisions);
  const positions = groundGeo.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const color1 = new THREE.Color(0x2d4a3e), color2 = new THREE.Color(0x1e3a2e);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const checker = Math.floor(x / 40 + z / 40) % 2 === 0;
    const c = checker ? color1 : color2;
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  for (let i = 0; i < 200; i++) {
    const tree = createTree();
    tree.position.set((Math.random() - 0.5) * GAME.groundSize * 0.9, 0, (Math.random() - 0.5) * GAME.groundSize * 0.9);
    scene.add(tree);
  }
}

function createTree() {
  const group = new THREE.Group();
  const trunkGeo = new THREE.CylinderGeometry(0.3, 0.5, 3, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3d2314, roughness: 0.9, flatShading: true });
  const trunk = new THREE.Mesh(trunkGeo, trunkMat); trunk.position.y = 1.5; trunk.castShadow = true;
  group.add(trunk);
  const leavesGeo = new THREE.ConeGeometry(2, 5, 6);
  const leavesMat = new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.8, flatShading: true });
  const leaves = new THREE.Mesh(leavesGeo, leavesMat); leaves.position.y = 5; leaves.castShadow = true;
  group.add(leaves);
  return group;
}

function setupJoystick() {
  const canvas = document.getElementById('joystick-canvas');
  const ctx = canvas.getContext('2d');
  joystick = {
    canvas, ctx, x: 0, y: 0, radius: 0, knobRadius: 0, active: false, pointerId: null, knobX: 0, knobY: 0,
    resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      canvas.style.width = rect.width + 'px';
      canvas.style.height = rect.height + 'px';
      this.x = canvas.width / 2;
      this.y = canvas.height - 100 * window.devicePixelRatio;
      this.radius = 70 * window.devicePixelRatio;
      this.knobRadius = 35 * window.devicePixelRatio;
      this.draw();
    },
    draw() {
      const { ctx, x, y, radius, knobRadius, active, knobX, knobY } = this;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(17,24,39,0.6)'; ctx.fill();
      ctx.strokeStyle = 'rgba(78,205,196,0.5)'; ctx.lineWidth = 2 * window.devicePixelRatio; ctx.stroke();
      if (active) {
        const kx = knobX * radius, ky = knobY * radius;
        ctx.beginPath(); ctx.arc(kx, ky, knobRadius, 0, Math.PI * 2);
        const grad = ctx.createRadialGradient(kx, ky, 0, kx, ky, knobRadius);
        grad.addColorStop(0, '#4ecdc4'); grad.addColorStop(1, '#3dbdb5');
        ctx.fillStyle = grad; ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * window.devicePixelRatio; ctx.stroke();
      }
      ctx.restore();
    },
    setKnob(nx, ny) {
      const len = Math.hypot(nx, ny);
      if (len > 1) { nx /= len; ny /= len; }
      this.knobX = nx; this.knobY = ny; this.draw();
    },
    reset() { this.active = false; this.knobX = 0; this.knobY = 0; this.pointerId = null; this.draw(); }
  };
  joystick.resize();

  function onJoystickDown(e) {
    if (joystick.active) return;
    const rect = canvas.getBoundingClientRect();
    const tx = (e.clientX - rect.left) * window.devicePixelRatio;
    const ty = (e.clientY - rect.top) * window.devicePixelRatio;
    const dx = tx - joystick.x, dy = ty - joystick.y;
    if (Math.hypot(dx, dy) <= joystick.radius * 1.5) {
      joystick.active = true; joystick.pointerId = e.pointerId;
      canvas.classList.add('active');
      joystick.setKnob(dx / joystick.radius, dy / joystick.radius);
      e.preventDefault();
    }
  }
  function onJoystickMove(e) {
    if (!joystick.active || e.pointerId !== joystick.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const tx = (e.clientX - rect.left) * window.devicePixelRatio;
    const ty = (e.clientY - rect.top) * window.devicePixelRatio;
    const dx = tx - joystick.x, dy = ty - joystick.y;
    joystick.setKnob(dx / joystick.radius, dy / joystick.radius);
    e.preventDefault();
  }
  function onJoystickUp(e) {
    if (!joystick.active || e.pointerId !== joystick.pointerId) return;
    joystick.reset(); canvas.classList.remove('active');
  }

  canvas.addEventListener('pointerdown', onJoystickDown, { passive: false });
  window.addEventListener('pointermove', onJoystickMove, { passive: false });
  window.addEventListener('pointerup', onJoystickUp, { passive: false });
  window.addEventListener('pointercancel', onJoystickUp);
}

function setupAudio() {
  const unlockAudio = () => {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      createFlapSound();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    document.removeEventListener('pointerdown', unlockAudio);
    document.removeEventListener('keydown', unlockAudio);
  };
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });
}

function createFlapSound() {
  const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.3, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < buffer.length; i++) {
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 8);
    data[i] = (Math.random() * 2 - 1) * env * 0.3 * (1 - t * 2);
  }
  flapSound = buffer;
}

function playFlapSound() {
  if (!audioCtx || !flapSound) return;
  const src = audioCtx.createBufferSource();
  src.buffer = flapSound;
  const gain = audioCtx.createGain();
  gain.gain.value = 0.4;
  src.connect(gain).connect(audioCtx.destination);
  src.start();
}

function setupEventListeners() {
  document.addEventListener('pointerdown', e => {
    if (!joystick.active && e.target === renderer.domElement) {
      triggerFlap();
    }
  }, { passive: true });
  window.addEventListener('keydown', e => {
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': keys.left = true; break;
      case 'ArrowRight': case 'KeyD': keys.right = true; break;
      case 'ArrowUp': case 'KeyW': keys.up = true; break;
      case 'ArrowDown': case 'KeyS': keys.down = true; break;
      case 'Space': e.preventDefault(); keys.flap = true; triggerFlap(); break;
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
}

function triggerFlap() {
  if (speed < PHYSICS.minSpeed * 1.5) {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(bird.quaternion);
    velocity.addScaledVector(forward, PHYSICS.flapImpulse * 0.5);
    velocity.y += PHYSICS.flapImpulse * 0.3;
    playFlapSound();
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  updatePhysics(dt);
  updateCamera(dt);
  updateHUD();
  renderer.render(scene, camera);
}

function updatePhysics(dt) {
  const inputX = joystick.active ? joystick.knobX : (keys.right ? 1 : keys.left ? -1 : 0);
  const inputY = joystick.active ? -joystick.knobY : (keys.up ? 1 : keys.down ? -1 : 0);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(bird.quaternion);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(bird.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(bird.quaternion);
  speed = velocity.length();
  const airspeed = Math.max(speed, 0.1);
  const forwardSpeed = velocity.dot(forward);
  const verticalSpeed = velocity.y;
  aoa = Math.atan2(-verticalSpeed, Math.abs(forwardSpeed));
  const liftForce = 0.5 * 1.225 * PHYSICS.wingArea * PHYSICS.liftCoefficient * Math.min(Math.max(aoa, -PHYSICS.maxLiftAoA), PHYSICS.maxLiftAoA) * airspeed * airspeed;
  const dragForce = 0.5 * 1.225 * PHYSICS.wingArea * (PHYSICS.dragCoefficient + PHYSICS.inducedDragFactor * Math.abs(aoa)) * airspeed * airspeed;
  isStalled = Math.abs(aoa) > PHYSICS.stallAoA;
  if (isStalled) { pitch -= 0.5 * dt; }
  const liftDir = new THREE.Vector3().crossVectors(forward, right).normalize();
  if (liftDir.dot(up) < 0) liftDir.negate();
  velocity.addScaledVector(liftDir, (liftForce / PHYSICS.mass) * dt);
  velocity.addScaledVector(forward.clone().negate(), (dragForce / PHYSICS.mass) * dt);
  velocity.y -= PHYSICS.gravity * dt;
  const targetRoll = -inputX * Math.PI / 4;
  const targetPitch = inputY * PHYSICS.maxLiftAoA;
  roll = THREE.MathUtils.lerp(roll, targetRoll, PHYSICS.rollRate * dt);
  pitch = THREE.MathUtils.lerp(pitch, targetPitch, PHYSICS.pitchRate * dt);
  const yawInput = inputX * 0.5;
  yaw += yawInput * PHYSICS.yawRate * dt;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  bird.quaternion.slerp(q, 0.1);
  bird.position.addScaledVector(velocity, dt);
  altitude = bird.position.y;
  if (altitude < 1.5) {
    altitude = 1.5; bird.position.y = 1.5;
    if (velocity.y < 0) velocity.y = 0;
  }
  animateWings(dt);
}

function animateWings(dt) {
  const flapSpeed = 8 + speed * 0.3;
  const flapAngle = Math.sin(performance.now() * 0.001 * flapSpeed) * 0.3;
  bird.userData.wings.forEach((wing, i) => {
    wing.rotation.x = (i === 0 ? 1 : -1) * flapAngle * (isStalled ? 2 : 1);
  });
}

function updateCamera(dt) {
  const targetPos = bird.position.clone().add(PHYSICS.cameraOffset.clone().applyQuaternion(bird.quaternion));
  const lookAtPos = bird.position.clone().add(new THREE.Vector3(0, 0, -PHYSICS.cameraLookAhead).applyQuaternion(bird.quaternion));
  camera.position.lerp(targetPos, 1 - Math.exp(-PHYSICS.cameraLerp * dt));
  camera.lookAt(lookAtPos);
}

function updateHUD() {
  document.getElementById('speed-value').textContent = speed.toFixed(1);
  document.getElementById('altitude-value').textContent = altitude.toFixed(0);
  const needle = document.getElementById('aoa-needle');
  const normalizedAoA = THREE.MathUtils.clamp(aoa / PHYSICS.maxLiftAoA, -1, 1);
  needle.style.left = `${50 + normalizedAoA * 45}%`;
  needle.classList.toggle('stall', isStalled);
}

init().catch(console.error);