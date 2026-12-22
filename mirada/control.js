// Pure control maths: turns face features into a joystick position. No DOM, so it can be tested in Node.

export const DEAD_ZONE = 0.25;
const HEAD_WEIGHT = 2; // head angles are smaller numbers than eye blendshapes

// shapes: MediaPipe blendshapes as {name: score}. matrix: 16 values, column-major face transform.
export function features(shapes, matrix) {
  const s = (name) => shapes[name] || 0;
  const eyeX = (s('eyeLookOutRight') + s('eyeLookInLeft') - s('eyeLookOutLeft') - s('eyeLookInRight')) / 2;
  const eyeY = (s('eyeLookUpLeft') + s('eyeLookUpRight') - s('eyeLookDownLeft') - s('eyeLookDownRight')) / 2;
  const headX = matrix ? matrix[8] : 0;
  const headY = matrix ? matrix[9] : 0;
  return [eyeX, eyeY, headX * HEAD_WEIGHT, headY * HEAD_WEIGHT];
}

export const isBlinking = (shapes) => ((shapes.eyeBlinkLeft || 0) + (shapes.eyeBlinkRight || 0)) / 2 > 0.5;

export function median(samples) {
  return samples[0].map((_, i) => {
    const v = samples.map((s) => s[i]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  });
}

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0);

// poses: features while looking at center, right, left, up, down. Returns null if a direction barely moved.
export function calibrate({ center, right, left, up, down }) {
  const axis = (pos, neg) => sub(pos, neg).map((v) => v / 2);
  const x = axis(right, left);
  const y = axis(up, down);
  if (Math.hypot(...x) < 0.06 || Math.hypot(...y) < 0.04) return null;
  return { center, x, y };
}

// Returns {x, y} in [-1, 1]; +x is right, +y is up.
export function read(cal, f) {
  const d = sub(f, cal.center);
  return { x: shape(dot(d, cal.x) / dot(cal.x, cal.x)), y: shape(dot(d, cal.y) / dot(cal.y, cal.y)) };
}

export function shape(v) {
  const m = Math.abs(v);
  if (m < DEAD_ZONE) return 0;
  return Math.sign(v) * Math.min(1, (m - DEAD_ZONE) / (0.85 - DEAD_ZONE));
}
