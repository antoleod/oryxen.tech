// Interactive phone: choose a collection, tap an app to open it, tap the home bar to go back.
const $ = (s) => document.querySelector(s);
const hero = $('#hero'), img = $('#screen'), spots = $('#spots'), home = $('#home');
const quiet = matchMedia('(prefers-reduced-motion: reduce)');
const valor = (n) => $(`input[name=${n}]:checked`);
const ruta = (c, s) => `img/${c}/${s}.webp`;
let turno = 0;

async function pintar(desde) {
  const col = valor('col').value, scr = valor('screen'), yo = ++turno;
  const nueva = new Image();
  nueva.src = ruta(col, scr.value);
  try { await nueva.decode(); } catch { /* the visible <img> shows its alt text */ }
  if (yo !== turno) return; // a newer choice won
  hero.dataset.col = col;
  img.src = nueva.src;
  img.alt = `${valor('col').nextElementSibling.textContent.trim()} collection, ${scr.nextElementSibling.textContent.toLowerCase()}`;
  spots.hidden = scr.value !== 'inicio';
  home.hidden = scr.value === 'inicio';
  home.classList.toggle('full', scr.value === 'bloqueo'); // the whole lock screen unlocks
  if (desde && !quiet.matches) {
    img.style.transformOrigin = desde;
    img.animate([{ transform: 'scale(.25)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.16,1,.3,1)' });
  }
}
function ir(s, desde) {
  $(`input[name=screen][value=${s}]`).checked = true;
  return pintar(desde);
}

document.querySelectorAll('.hero input').forEach(i => i.addEventListener('change', () => pintar()));
spots.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  await ir(b.dataset.go, `${b.offsetLeft + b.offsetWidth / 2}px ${b.offsetTop + b.offsetHeight / 2}px`);
  home.focus({ preventScroll: true });
});
home.addEventListener('click', async () => {
  await ir('inicio');
  spots.querySelector('button').focus({ preventScroll: true });
});
pintar(); // the browser may restore a previous choice on reload
