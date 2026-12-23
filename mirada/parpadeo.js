import { blinkDetector } from './blink.js?v=1';
import { note, dump } from './log.js?v=6';

note('game', 'blink 1');
const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const CAMERA_HELP = 'Allow the camera for this site, close other tabs or apps that use it, then reload.';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const video = $('cam');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

let state = 'idle'; // idle, starting, checking, playing
let checked = 0;
let lastSeen = 0;
let ball = { up: 0, speed: 0 };
let blocks = [];
let nextBlock = 0;
let lives = 3;
let passed = 0;

function say(text, button = false) {
  $('panel').hidden = false;
  $('msg').textContent = text;
  $('play').hidden = !button;
}

function stop(text) {
  note('stopped', { state, passed, text });
  state = 'idle';
  releaseCamera();
  say(text, true);
}

/* ---------- camera ---------- */

function releaseCamera() {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

// A second page gets no picture while this one holds the camera, so give it back on leaving
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state !== 'idle') stop('Paused. Tap play to start again.');
});

const within = (promise, ms, message) =>
  Promise.race([promise, wait(ms).then(() => Promise.reject(new Error(message)))]);

async function openCamera() {
  const request = navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
  try {
    video.srcObject = await within(request, 15000, `The camera did not answer. ${CAMERA_HELP}`);
    await within(video.play(), 5000, `The camera opened but shows no picture. ${CAMERA_HELP}`);
  } catch (err) {
    request.then((s) => s.getTracks().forEach((t) => t.stop()), () => {});
    releaseCamera();
    if (err.name === 'NotAllowedError') throw new Error('Camera access was refused.');
    if (err.name === 'NotReadableError') throw new Error(`The camera is busy. ${CAMERA_HELP}`);
    throw err;
  }
}

let landmarker;
let blink = blinkDetector();

async function loadModel() {
  const { FaceLandmarker, FilesetResolver } = await import(`${VISION}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
  });
  landmarker = await FaceLandmarker.createFromOptions(files, options('GPU')).catch((err) => {
    note('gpu failed', err.message);
    return FaceLandmarker.createFromOptions(files, options('CPU'));
  });
  watchFace();
}

function watchFace() {
  let lastTime = -1;
  const tick = () => {
    requestAnimationFrame(tick);
    if (state === 'idle' || video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const now = performance.now();
    const res = landmarker.detectForVideo(video, now);
    if (!res.faceBlendshapes?.length) return;
    lastSeen = now;
    const score = (name) => res.faceBlendshapes[0].categories.find((c) => c.categoryName === name)?.score ?? 0;
    // the more open eye, so that a wink is not a blink
    const closed = Math.min(score('eyeBlinkLeft'), score('eyeBlinkRight'));
    if (blink(closed, now)) onBlink(closed);
  };
  tick();
}

/* ---------- game ---------- */

const ground = () => innerHeight * 0.7;
const BALL = 18;
const ballX = () => innerWidth * 0.22;

function jump() {
  if (ball.up === 0) ball.speed = 620;
}

function onBlink(closed) {
  note('blink', { state, closed });
  if (state === 'checking') {
    checked++;
    say(`Close your eyes firmly three times: ${checked} of 3`);
    jump();
    if (checked === 3) begin();
  } else if (state === 'playing') jump();
}

async function begin() {
  state = 'starting';
  say('Got it. Get ready…');
  await wait(1500);
  if (state !== 'starting') return;
  lives = 3;
  passed = 0;
  blocks = [];
  nextBlock = 1.5;
  lastSeen = performance.now();
  state = 'playing';
  $('panel').hidden = true;
  note('game start');
}

async function start() {
  state = 'starting';
  say('Starting the camera…');
  try {
    await openCamera();
    if (!landmarker) {
      say('Loading the face model (a few seconds)…');
      await loadModel();
    }
  } catch (err) {
    note('start failed', { name: err.name, message: err.message });
    return stop(err.message);
  }
  if (state !== 'starting') return releaseCamera(); // the player left while it was loading
  blink = blinkDetector();
  checked = 0;
  state = 'checking';
  say('Close your eyes firmly three times: 0 of 3');
  const started = performance.now();
  // no blinks found: say so instead of waiting for ever
  while (state === 'checking') {
    await wait(500);
    if (state === 'checking' && performance.now() - started > 20000) {
      stop(lastSeen > started ? 'I see you but not your blinks. Face a light and try again.' : 'I could not see your face. Face a light and try again.');
    }
  }
}

$('play').onclick = start;
// on a computer without a camera, the space bar plays and jumps
addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (state === 'idle') {
    state = 'starting';
    begin().then(() => (lastSeen = Infinity));
  } else jump();
});

let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  if (state !== 'playing' && state !== 'checking') return;

  const lost = state === 'playing' && now - lastSeen > 600;
  if (lost && now - lastSeen > 15000) return stop('I lost sight of your face. Tap play to start again.');

  if (!lost) {
    // the jump: up fast, pulled back down
    ball.up = Math.max(0, ball.up + ball.speed * dt);
    ball.speed = ball.up > 0 ? ball.speed - 1500 * dt : 0;
  }

  if (state === 'playing' && !lost) {
    const speed = Math.min(260, 150 + passed * 4);
    nextBlock -= dt;
    if (nextBlock <= 0) {
      blocks.push({ x: innerWidth, hit: false, passed: false });
      nextBlock = 1.8 + Math.random() * 1.2;
    }
    for (const b of blocks) {
      b.x -= speed * dt;
      if (!b.hit && Math.abs(b.x + 12 - ballX()) < 12 + BALL - 4 && ball.up < 36) {
        b.hit = true;
        lives--;
        note('hit', { lives });
      }
      if (!b.passed && b.x + 24 < ballX() - BALL) {
        b.passed = true;
        if (!b.hit) passed++;
      }
    }
    blocks = blocks.filter((b) => b.x > -30);
  }

  ctx.fillStyle = '#2a3358';
  ctx.fillRect(0, ground(), innerWidth, 3);
  ctx.fillStyle = '#ffd166';
  for (const b of state === 'playing' ? blocks : []) {
    ctx.globalAlpha = b.hit ? 0.3 : 1;
    ctx.fillRect(b.x, ground() - 40, 24, 40);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#6d7cff';
  ctx.beginPath();
  // while checking, the ball sits below the text
  ctx.arc(state === 'checking' ? innerWidth / 2 : ballX(), ground() - BALL - ball.up, BALL, 0, Math.PI * 2);
  ctx.fill();
  if (lost) {
    ctx.fillStyle = '#f2f4ff';
    ctx.font = '600 20px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('I can’t see your face', innerWidth / 2, innerHeight * 0.4);
  }
  if (state !== 'playing') return;

  $('hud').textContent = `${'♥'.repeat(lives)} ${passed}`;
  if (lives === 0) stop(`Game over. You jumped ${passed} blocks.`);
}
requestAnimationFrame(frame);

/* ---------- log ---------- */

$('logOpen').onclick = () => {
  $('logText').value = dump();
  $('logBox').hidden = false;
};
$('logClose').onclick = () => ($('logBox').hidden = true);
$('logCopy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('logText').value);
    $('logCopy').textContent = 'Copied';
  } catch {
    $('logText').select();
    $('logCopy').textContent = 'Press and hold to copy';
  }
};
