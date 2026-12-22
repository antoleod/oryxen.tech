import { headPose, point, median, shape } from './control.js?v=6';
import { note, dump } from './log.js?v=6';

note('version', 8);
const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const ROUND = 60;

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const video = $('cam');

let input = { x: 0, y: 0 };
let keys = { x: 0, y: 0 };
let mode = null;
let playing = false;
let score = 0;
let endsAt = 0;
let player = { x: innerWidth / 2, y: innerHeight / 2 };
let star = null;

function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function say(text, buttons = false) {
  $('panel').hidden = false;
  $('msg').textContent = text;
  $('nose').hidden = $('tilt').hidden = !buttons;
}

/* ---------- camera ---------- */

const CAMERA_HELP = 'Allow the camera for this site, close other tabs or apps that use it, then reload.';

// A camera request can stay pending for ever (hidden prompt, camera busy), so give up and say why
const within = (promise, ms, message) =>
  Promise.race([promise, wait(ms).then(() => Promise.reject(new Error(message)))]);

async function openCamera() {
  const permission = await navigator.permissions?.query({ name: 'camera' }).then((p) => p.state, () => 'unknown');
  note('camera asked', { permission });
  const request = navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
  let stream;
  try {
    stream = await within(request, 15000, `The camera did not answer. ${CAMERA_HELP}`);
    note('camera granted');
    releaseCamera();
    video.srcObject = stream;
    await within(video.play(), 5000, `The camera opened but shows no picture. ${CAMERA_HELP}`);
    const { width, height, frameRate } = stream.getVideoTracks()[0].getSettings();
    note('camera', { width, height, frameRate });
  } catch (err) {
    // release the camera, also if it only arrives after we stopped waiting
    request.then((s) => s.getTracks().forEach((t) => t.stop()), () => {});
    releaseCamera();
    if (err.name === 'NotReadableError') throw new Error(`The camera is busy. ${CAMERA_HELP}`);
    throw err;
  }
}

function releaseCamera() {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  latest = null;
}

// On Android a second page gets no picture while this one holds the camera,
// so give it back as soon as the player leaves and take it again on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (video.srcObject) note('camera released');
    releaseCamera();
  } else if (mode === 'nose' && playing && !video.srcObject) {
    openCamera().catch((err) => {
      playing = false;
      note('camera lost', err.message);
      say(err.message, true);
    });
  }
});

let landmarker;
let latest = null; // head pose of the last frame with a visible face
let calibration = null;
let aim = null; // where the nose points, in [-1, 1]

async function startCamera() {
  say('Starting the camera…');
  if (!video.srcObject) await openCamera();
  if (!landmarker) {
    let t = performance.now();
    say('Loading the face model (a few seconds)…');
    const { FaceLandmarker, FilesetResolver } = await import(`${VISION}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
    });
    note('library', { ms: performance.now() - t });
    t = performance.now();
    let delegate = 'GPU';
    landmarker = await FaceLandmarker.createFromOptions(files, options('GPU')).catch((err) => {
      note('gpu failed', err.message);
      delegate = 'CPU';
      return FaceLandmarker.createFromOptions(files, options('CPU'));
    });
    note('model', { ms: performance.now() - t, delegate });
    video.classList.add('on');
    watchFace();
  }
  calibration = await runCalibration();
  aim = { x: 0, y: 0 };
}

const stats = { frames: 0, noFace: 0, ms: 0, maxMs: 0, draws: 0, since: performance.now() };

// One summary line per second while the camera or a game is running
setInterval(() => {
  const secs = (performance.now() - stats.since) / 1000;
  if (stats.frames || playing) {
    note('stats', {
      mode,
      faceFps: stats.frames / secs,
      drawFps: stats.draws / secs,
      detectMs: stats.frames ? stats.ms / stats.frames : 0,
      maxMs: stats.maxMs,
      noFace: stats.noFace,
      head: latest,
      input: mode === 'nose' ? aim : input,
    });
  }
  Object.assign(stats, { frames: 0, noFace: 0, ms: 0, maxMs: 0, draws: 0, since: performance.now() });
}, 1000);

function watchFace() {
  let lastTime = -1;
  const tick = () => {
    requestAnimationFrame(tick);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const before = performance.now();
    const res = landmarker.detectForVideo(video, before);
    const took = performance.now() - before;
    stats.frames++;
    stats.ms += took;
    stats.maxMs = Math.max(stats.maxMs, took);
    if (!res.faceLandmarks?.length) {
      stats.noFace++;
      latest = null; // the ball stays where it was
      return;
    }
    latest = headPose(res.faceLandmarks[0]);
    if (mode === 'nose' && calibration) {
      const next = point(calibration, latest);
      aim = { x: aim.x * 0.5 + next.x * 0.5, y: aim.y * 0.5 + next.y * 0.5 };
    }
  };
  tick();
}
// One resting pose is enough: look at the dot for a moment.
async function runCalibration() {
  document.body.classList.add('calibrating');
  $('target').hidden = false;
  $('target').style.left = '50%';
  $('target').style.top = '50%';
  say('Hold the phone at eye level and point your nose at the dot.');
  await wait(600);
  const samples = [];
  for (let i = 0; i < 20; i++) {
    await wait(40);
    if (latest) samples.push(latest);
  }
  $('target').hidden = true;
  document.body.classList.remove('calibrating');
  const center = samples.length >= 8 ? median(samples) : null;
  note('calibration', { samples: samples.length, center });
  if (!center) throw new Error('I could not see your face. Face a light and try again.');
  return center;
}
/* ---------- tilt ---------- */

let tiltZero = null;

function onTilt(e) {
  if (mode !== 'tilt' || e.beta === null) return;
  tiltZero ??= { beta: e.beta, gamma: e.gamma };
  input = { x: shape((e.gamma - tiltZero.gamma) / 25), y: shape((tiltZero.beta - e.beta) / 25) };
}

async function startTilt() {
  // iOS only grants motion access from a tap. Some browsers answer "denied" and still send
  // data, so what counts is whether readings arrive.
  let answer = 'not needed';
  if (typeof DeviceOrientationEvent?.requestPermission === 'function') {
    answer = await DeviceOrientationEvent.requestPermission().catch((err) => err.message);
  }
  const arrived = await new Promise((resolve) => {
    const done = (value) => {
      removeEventListener('deviceorientation', check);
      resolve(value);
    };
    const check = (e) => e.beta !== null && done(true);
    addEventListener('deviceorientation', check);
    setTimeout(done, 1500, false);
  });
  note('motion', { answer, arrived });
  if (!arrived) throw new Error('No motion data. Allow "Motion sensors" for this site in your browser settings.');
  tiltZero = null;
  addEventListener('deviceorientation', onTilt);
}

/* ---------- game ---------- */

function newStar() {
  const m = 48;
  star = { x: m + Math.random() * (innerWidth - 2 * m), y: m * 2 + Math.random() * (innerHeight - 3 * m) };
}

async function start(chosen, setup) {
  mode = null;
  playing = false;
  try {
    await setup();
  } catch (err) {
    note('start failed', { mode: chosen, name: err.name, message: err.message });
    say(err.name === 'NotAllowedError' ? 'Camera access was refused.' : err.message, true);
    return;
  }
  mode = chosen;
  input = { x: 0, y: 0 };
  $('panel').hidden = true;
  score = 0;
  endsAt = performance.now() + ROUND * 1000;
  player = { x: innerWidth / 2, y: innerHeight / 2 };
  newStar();
  playing = true;
  note('game start', { mode: chosen });
}

$('nose').onclick = () => start('nose', startCamera);
$('tilt').onclick = () => start('tilt', startTilt);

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

// Tap the game to take the current pose as the new rest position
canvas.onpointerdown = () => {
  if (mode === 'nose' && playing && latest) {
    calibration = latest;
    aim = { x: 0, y: 0 };
    note('recentred', latest);
  }
  if (mode === 'tilt') tiltZero = null;
};

const ARROWS = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', 1], ArrowDown: ['y', -1] };
addEventListener('keydown', (e) => ARROWS[e.key] && (keys[ARROWS[e.key][0]] = ARROWS[e.key][1]));
addEventListener('keyup', (e) => ARROWS[e.key] && (keys[ARROWS[e.key][0]] = 0));

const clamp = (v, max) => Math.max(16, Math.min(max - 16, v));
let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  stats.draws++;
  if (!playing) return;

  if (mode === 'nose') {
    // go to where the nose points
    const k = Math.min(1, dt * 15);
    player.x += (clamp(((1 + aim.x) * innerWidth) / 2, innerWidth) - player.x) * k;
    player.y += (clamp(((1 - aim.y) * innerHeight) / 2, innerHeight) - player.y) * k;
  } else {
    const speed = Math.min(innerWidth, innerHeight) * 0.6;
    player.x = clamp(player.x + (keys.x || input.x) * speed * dt, innerWidth);
    player.y = clamp(player.y - (keys.y || input.y) * speed * dt, innerHeight);
  }
  if (Math.hypot(player.x - star.x, player.y - star.y) < 36) {
    score++;
    newStar();
  }

  ctx.fillStyle = '#ffd166';
  ctx.font = '36px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', star.x, star.y);
  ctx.fillStyle = '#6d7cff';
  ctx.beginPath();
  ctx.arc(player.x, player.y, 16, 0, Math.PI * 2);
  ctx.fill();

  const left = Math.ceil((endsAt - now) / 1000);
  $('hud').textContent = `★ ${score} · ${Math.max(0, left)} s`;
  if (left <= 0) {
    playing = false;
    note('game end', { score });
    say(`Time! You collected ${score} stars.`, true);
  }
}
requestAnimationFrame(frame);
