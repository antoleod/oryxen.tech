/* Home page: fills the product lists and the tools list from /data, and copies the email address. */
(async function () {
  'use strict';
  const PLAY = ['flowlyne', 'pulse', 'recreo', 'lenaland', 'themes'];

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const load = name => fetch(`data/${name}.json`).then(r => {
    if (!r.ok) throw new Error(`${name}.json: ${r.status}`);
    return r.json();
  });

  function product(p) {
    const li = el('li');
    const a = el(p.url ? 'a' : 'div', 'good');
    if (p.url) a.href = p.url;
    const emoji = () => el('span', 'good__icon', p.icon);
    let icon = emoji();
    if (p.iconImg) {
      icon = el('img', 'good__icon');
      icon.alt = '';
      icon.width = icon.height = 52;
      icon.onerror = () => icon.replaceWith(emoji());
      icon.src = p.iconImg;
    }
    icon.setAttribute('aria-hidden', 'true');
    const text = el('span');
    const name = el('span', 'good__name');
    name.append(el('span', '', p.title));
    if (p.status && p.status !== 'Live') name.append(el('span', 'good__state', p.status));
    text.append(name, el('span', 'good__desc', p.description));
    a.append(icon, text);
    li.append(a);
    return li;
  }

  document.querySelector('#copy-email')?.addEventListener('click', async e => {
    const b = e.currentTarget, address = b.dataset.email;
    try {
      await navigator.clipboard.writeText(address);
      b.textContent = 'Address copied';
      setTimeout(() => { b.textContent = address; }, 2000);
    } catch (_) {
      location.href = `mailto:${address}`;
    }
  });

  load('projects').then(({ products }) => {
    const work = document.querySelector('#goods-work'), play = document.querySelector('#goods-play');
    products.forEach(p => (PLAY.includes(p.id) ? play : work).append(product(p)));
  }).catch(err => {
    console.error(err);
    document.querySelector('#goods-work').append(el('li', 'good__desc', 'The product list did not load. Refresh the page, or use the links at the bottom.'));
  });

  load('stack').then(({ categories }) => {
    document.querySelector('#tools').append(...categories.map(c => {
      const d = el('div');
      d.append(el('dt', '', c.label), ...c.items.map(i => el('dd', '', i.text)));
      return d;
    }));
  }).catch(err => { console.error(err); document.querySelector('#tools').remove(); });
})();
