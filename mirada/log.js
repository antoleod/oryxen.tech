// Diagnostic log: numbers only, never images. It stays on the phone until the player shares it.

const start = performance.now();
const lines = [];
const MAX = 600;

const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

export function note(event, data) {
  const t = ((performance.now() - start) / 1000).toFixed(1);
  lines.push(`${t}s ${event}${data === undefined ? '' : ' ' + JSON.stringify(data, (_, v) => round(v))}`);
  if (lines.length > MAX) lines.splice(20, 1); // keep the start-up lines
}

export const dump = () => lines.join('\n');

note('device', {
  ua: navigator.userAgent,
  screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
  cores: navigator.hardwareConcurrency,
  memoryGB: navigator.deviceMemory,
});
addEventListener('error', (e) => note('error', { message: e.message, line: e.lineno }));
addEventListener('unhandledrejection', (e) => note('rejected', String(e.reason)));
