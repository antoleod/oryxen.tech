// Pure control maths: turns face and tilt data into positions. No DOM, so it can be tested in Node.

export const DEAD_ZONE = 0.25;

// Nose movement from the resting pose that reaches the edge of the screen (about 10-15 degrees)
const SPAN = { x: 0.1, y: 0.07 };

// face: MediaPipe landmarks of the unmirrored image. Where the nose sits inside the face:
// turning or nodding moves it off the middle. +x is the player's right, +y is up.
export function headPose(face) {
  const nose = face[1];
  const [sideA, sideB, top, chin] = [face[234], face[454], face[10], face[152]];
  return {
    x: ((sideA.x + sideB.x) / 2 - nose.x) / Math.abs(sideB.x - sideA.x),
    y: ((top.y + chin.y) / 2 - nose.y) / Math.abs(chin.y - top.y),
  };
}

export function median(samples) {
  const middle = (key) => samples.map((s) => s[key]).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  return Object.fromEntries(Object.keys(samples[0]).map((key) => [key, middle(key)]));
}

// Where the nose points, as a screen position in [-1, 1] on each axis
export function point(center, pose) {
  const axis = (key) => Math.max(-1, Math.min(1, (pose[key] - center[key]) / SPAN[key]));
  return { x: axis('x'), y: axis('y') };
}

// Tilt steering: ignore small shakes, full speed near the end of the range
export function shape(v) {
  const m = Math.abs(v);
  if (m < DEAD_ZONE) return 0;
  return Math.sign(v) * Math.min(1, (m - DEAD_ZONE) / (0.85 - DEAD_ZONE));
}
