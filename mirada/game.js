import { features, isBlinking, median, calibrate, read, shape } from './control.js?v=1';
import { note, dump } from './log.js?v=1';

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
  $('eyes').hidden = $('tilt').hidden = !buttons;
}

/* ---------- eyes ---------- */

let landmarker;
let latest = null; // features of the last frame with a visible face
let calibration = null;

async function startEyes() {
  say('Starting the camera…');
  if (!landmarker) {
    let t = performance.now();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
    video.srcObject = stream;
    await video.play();
    const { width, height, frameRate } = stream.getVideoTracks()[0].getSettings();
    note('camera', { ms: performance.now() - t, width, height, frameRate });
    t = performance.now();
    say('Loading the face model (a few seconds)…');
    const { FaceLandmarker, FilesetResolver } = await import(`${VISION}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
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
}

const stats = { frames: 0, noFace: 0, blink: 0, ms: 0, maxMs: 0, draws: 0, since: performance.now() };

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
      blink: stats.blink,
      features: latest,
      input: [input.x, input.y],
    });
  }
  Object.assign(stats, { frames: 0, noFace: 0, blink: 0, ms: 0, maxMs: 0, draws: 0, since: performance.now() });
}, 1000);

function watchFace() {
  let lastTime = -1;
  const tick = () => {
    requestAnimationFrame(tick);
    if (video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const before = performance.now();
    const res = landmarker.detectForVideo(video, before);
    const took = performance.now() - before;
    stats.frames++;
    stats.ms += took;
    stats.maxMs = Math.max(stats.maxMs, took);
    if (!res.faceBlendshapes?.length) {
      stats.noFace++;
      latest = null;
      if (mode === 'eyes') input = { x: 0, y: 0 };
      return;
    }
    const shapes = Object.fromEntries(res.faceBlendshapes[0].categories.map((c) => [c.categoryName, c.score]));
    if (isBlinking(shapes)) {
      stats.blink++;
      return; // keep the previous direction while the eyes are closed
    }
    latest = features(shapes, res.facialTransformationMatrixes?.[0]?.data);
    if (mode === 'eyes' && calibration) {
      const next = read(calibration, latest);
      input = { x: input.x * 0.6 + next.x * 0.4, y: input.y * 0.6 + next.y * 0.4 };
    }
  };
  tick();
}

async function runCalibration() {
  const steps = { center: [50, 40], right: [92, 40], left: [8, 40], up: [50, 9], down: [50, 91] };
  const poses = {};
  document.body.classList.add('calibrating');
  $('target').hidden = false;
  for (const [name, [x, y]] of Object.entries(steps)) {
    $('target').style.left = `${x}%`;
    $('target').style.top = `${y}%`;
    say(name === 'center' ? 'Hold the phone still and look at the dot.' : 'Look at the dot, turning your head a little towards it.');
    $('panel').hidden = name === 'down';
    await wait(900);
    const samples = [];
    for (let i = 0; i < 30; i++) {
      await wait(33);
      if (latest) samples.push(latest);
    }
    note('calibration ' + name, { samples: samples.length, median: samples.length ? median(samples) : null });
    if (samples.length < 10) break;
    poses[name] = median(samples);
  }
  $('target').hidden = true;
  document.body.classList.remove('calibrating');
  const result = Object.keys(poses).length === 5 ? calibrate(poses) : null;
  note('calibration result', result ? { x: result.x, y: result.y } : 'rejected');
  if (!result) throw new Error('I could not read your gaze. Face a light, hold the phone at eye level and try again.');
  return result;
}

/* ---------- tilt ---------- */

let tiltZero = null;

function onTilt(e) {
  if (mode !== 'tilt' || e.beta === null) return;
  tiltZero ??= { beta: e.beta, gamma: e.gamma };
  input = { x: shape((e.gamma - tiltZero.gamma) / 25), y: shape((tiltZero.beta - e.beta) / 25) };
}

async function startTilt() {
  // iOS only grants motion access from a tap
  if (typeof DeviceOrientationEvent?.requestPermission === 'function') {
    if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') throw new Error('Motion access was refused.');
  }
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

$('eyes').onclick = () => start('eyes', startEyes);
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

  const speed = Math.min(innerWidth, innerHeight) * 0.6;
  player.x = clamp(player.x + (keys.x || input.x) * speed * dt, innerWidth);
  player.y = clamp(player.y - (keys.y || input.y) * speed * dt, innerHeight);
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
