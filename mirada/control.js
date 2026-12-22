// Pure control maths: turns face data into a joystick position. No DOM, so it can be tested in Node.

export const DEAD_ZONE = 0.25;

// Change from the resting pose that means "full speed". Each axis only uses its own measurements.
const FULL = { headX: 0.07, headY: 0.06, eyeX: 0.12, eyeY: 0.2 };

// shapes: MediaPipe blendshapes as {name: score}. face: MediaPipe landmarks of the unmirrored image.
// +x is the player's right, +y is up.
export function features(shapes, face) {
  const s = (name) => shapes[name] || 0;
  const nose = face[1];
  const [sideA, sideB, top, chin] = [face[234], face[454], face[10], face[152]];
  return {
    eyeX: (s('eyeLookOutRight') + s('eyeLookInLeft') - s('eyeLookOutLeft') - s('eyeLookInRight')) / 2,
    eyeY: (s('eyeLookUpLeft') + s('eyeLookUpRight') - s('eyeLookDownLeft') - s('eyeLookDownRight')) / 2,
    // where the nose sits inside the face: turning or nodding moves it off the middle
    headX: ((sideA.x + sideB.x) / 2 - nose.x) / Math.abs(sideB.x - sideA.x),
    headY: ((top.y + chin.y) / 2 - nose.y) / Math.abs(chin.y - top.y),
  };
}

export const isBlinking = (shapes) => ((shapes.eyeBlinkLeft || 0) + (shapes.eyeBlinkRight || 0)) / 2 > 0.5;

export function median(samples) {
  const middle = (key) => samples.map((s) => s[key]).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  return Object.fromEntries(Object.keys(samples[0]).map((key) => [key, middle(key)]));
}

// Returns {x, y} in [-1, 1]. With useHead the head wins, because while you watch the screen
// your eyes turn against it; without it only the eyes steer.
export function read(center, f, useHead) {
  const move = (key) => shape((f[key] - center[key]) / FULL[key]);
  const head = (key) => (useHead ? move(key) : 0);
  return { x: head('headX') || move('eyeX'), y: head('headY') || move('eyeY') };
}

export function shape(v) {
  const m = Math.abs(v);
  if (m < DEAD_ZONE) return 0;
  return Math.sign(v) * Math.min(1, (m - DEAD_ZONE) / (0.85 - DEAD_ZONE));
}
