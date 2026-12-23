// Tells a blink from the eyelid score of each camera frame. No DOM, so it can be tested in Node.

// score: how closed the more open eye is, 0..1, so a wink does not count. time in ms.
// Returns a function that answers true once, when a blink starts.
export function blinkDetector({ rise = 0.25, rearm = 0.12, minMs = 40, maxMs = 1000 } = {}) {
  let open = null; // the score with eyes open, which grows when looking down
  let since = null; // when the lids went down
  let told = false;
  return (score, time) => {
    open ??= score;
    if (since === null) {
      if (score > open + rise) since = time;
      else open += (score - open) * (score < open ? 0.3 : 0.05);
    } else if (score < open + rearm) {
      since = null;
      told = false;
    } else if (time - since > maxMs) {
      // closed for this long is a new way of looking, not a blink
      open = score;
      since = null;
      told = false;
    }
    if (since !== null && !told && time - since >= minMs) return (told = true);
    return false;
  };
}
