// Kleine bouwstenen voor de schermen. Tekst gaat altijd als tekst in de pagina, nooit als HTML.
import { artUrl, blobs } from './library.js';
import { downloads } from './sources.js';

export const $ = id => document.getElementById(id);

const PATHS = {
  home: 'M12 3 3 10v11h6v-6h6v6h6V10z', search: 'M10 3a7 7 0 1 0 4.2 12.6l5.1 5.1 1.4-1.4-5.1-5.1A7 7 0 0 0 10 3zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
  library: 'M4 3h2v18H4zM9 3h2v18H9zM14 3.6l1.9-.6 5 17.4-1.9.6z', add: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z',
  play: 'M7 4v16l13-8z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z', next: 'M16 4h3v16h-3zM4 4v16l11-8z', prev: 'M5 4h3v16H5zM20 4v16L9 12z',
  shuffle: 'M17 3l4 4-4 4V8h-2.2l-2.6 3-1.3-1.5L13.9 6H17zM3 6h4.1l8 10H17v-3l4 4-4 4v-3h-2.9l-8-10H3zM3 16h3.2l2.5-3 1.3 1.6L7.1 18H3z',
  repeat: 'M17 2l4 4-4 4V7H6v5H4V5h13zM7 22l-4-4 4-4v3h11v-5h2v7H7z', one: 'M17 2l4 4-4 4V7H6v5H4V5h13zM7 22l-4-4 4-4v3h11v-5h2v7H7zM11 9h2v6h-2z',
  heart: 'M12 20.5 4.2 12.8a5 5 0 0 1 7-7.1l.8.8.8-.8a5 5 0 0 1 7 7.1zM5.6 7.2a3 3 0 0 0 0 4.2l6.4 6.3 6.4-6.3a3 3 0 0 0-4.2-4.2L12 9.3 9.8 7.2a3 3 0 0 0-4.2 0z',
  liked: 'M12 20.5 4.2 12.8a5 5 0 0 1 7-7.1l.8.8.8-.8a5 5 0 0 1 7 7.1z', more: 'M10 4h4v4h-4zM10 10h4v4h-4zM10 16h4v4h-4z', down: 'M4 8l1.5-1.5L12 13l6.5-6.5L20 8l-8 8z',
  back: 'M15 4l1.5 1.5L10 12l6.5 6.5L15 20l-8-8z', close: 'M5.4 4 12 10.6 18.6 4 20 5.4 13.4 12l6.6 6.6-1.4 1.4-6.6-6.6L5.4 20 4 18.6l6.6-6.6L4 5.4z',
  download: 'M11 3h2v9l3-3 1.4 1.4L12 15.8l-5.4-5.4L8 9l3 3zM4 18h16v2H4z', queue: 'M3 5h18v2H3zM3 11h18v2H3zM3 17h11v2H3z', lyrics: 'M3 4h18v13h-8l-5 4v-4H3zM7 8v2h10V8zM7 12v2h7v-2z',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z', airplay: 'M12 14l6 7H6zM3 4h18v13h-3v-2h1V6H5v9h1v2H3z', settings: 'M4 6h10v2H4zM18 6h2v2h-2zM15 4h2v6h-2zM4 16h2v2H4zM10 16h10v2H10zM7 14h2v6H7z',
  stats: 'M4 12h3v8H4zM10.500 5h3v15h-3zM17 9h3v11h-3z', grip: 'M4 8h16v2H4zM4 14h16v2H4z', trash: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z', share: 'M12 2l4.500 4.500-1.400 1.400L13 5.800V15h-2V5.800L8.900 7.900 7.500 6.500zM5 11h3v2H7v7h10v-7h-1v-2h3v11H5z',
  pin: 'M8 3h8l-1 7 3 3v2h-5v6h-2v-6H6v-2l3-3z', person: 'M12 3a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9zM4 21c0-4 3-7 8-7s8 3 8 7z', disc: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  edit: 'M4 16 15 5l4 4L8 20H4z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', radio: 'M4 9h16v11H4zM17 2l1 2-9 4H5zM8 12a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z', spark: 'M12 2l2.500 7.500L22 12l-7.500 2.500L12 22l-2.500-7.500L2 12l7.500-2.500z',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null) continue;
    if (key in el && key !== 'style') el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(9).filter(c => c != null && c !== false));
  return el;
}

export const iconButton = (name, label, onclick, props) => h('button', { class: 'icon-btn', 'aria-label': label, onclick, ...props }, icon(name));
export const hue = text => [...String(text)].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 7);

export function cover(item, extra = '') {
  const name = item.title || '?', url = artUrl(item);
  return h('span', { class: `cover ${extra}`, style: `--hue:${hue(item.album || name)}`, 'aria-hidden': 'true' }, name.trim()[0]?.toUpperCase(),
    url && h('img', { alt: '', loading: 'lazy', onerror() { this.remove(); }, src: url }));
}

export const chips = (options, current, pick, extra = '') => h('div', { class: `chips ${extra}` }, Object.entries(options).map(([key, label]) =>
  h('button', { class: 'chip', 'aria-pressed': String([].concat(current).includes(key)), onclick: () => pick(key) }, label)));

export const card = (item, onclick, extra) => h('button', { class: 'card', onclick }, cover(item, extra), h('span', { class: 'text' }, h('span', { class: 'title' }, item.title), h('span', { class: 'sub' }, item.sub ?? item.artist ?? '')));
export const rail = (title, cards) => cards.length ? h('section', null, h('h2', null, title), h('div', { class: 'rail' }, cards)) : null;

// Plek voor iets dat nog geladen wordt; een fout blijft beperkt tot dat stukje van het scherm.
export function later(promise, build, onfail = e => h('p', { class: 'muted' }, e.message)) {
  const box = h('div', null, h('p', { class: 'muted', role: 'status' }, 'Laden…'));
  promise.then(build).catch(onfail).then(content => box.replaceChildren(...[content].flat(9).filter(Boolean)));
  return box;
}

export function sheet(title, ...content) {
  const el = h('dialog', { class: 'sheet', 'aria-label': title, onclose() { el.remove(); }, onclick(e) { if (e.target === el) el.close(); } },
    h('div', { class: 'top' }, h('span', null, title), iconButton('close', 'Sluiten', () => el.close())), h('div', null, content));
  document.body.append(el);
  el.showModal();
  return el;
}

export const menuItem = (name, label, onclick) => h('button', { class: 'menu-item', onclick }, icon(name), label);

let toastTimer;
export function toast(message) {
  const el = $('toast');
  el.textContent = message;
  // Opnieuw openen zet de melding boven een eventueel geopend paneel.
  el.hidePopover();
  el.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.hidePopover(), Math.max(3000, message.length * 60));
}

export const badgeText = id => downloads.has(id) ? `${downloads.get(id)}%` : blobs.has(id) ? '✓' : '';

// Verslepen met de vinger, of met pijltjestoetsen op de greep.
export function grip(onmove) {
  const button = iconButton('grip', 'Verplaatsen', null, { class: 'icon-btn grip' });
  const row = () => button.closest('li'), index = () => [...row().parentElement.children].indexOf(row());
  let from = null;
  button.onpointerdown = e => { from = index(); row().classList.add('dragging'); button.setPointerCapture(e.pointerId); };
  button.onpointermove = e => {
    if (from === null) return;
    const over = document.elementFromPoint(row().getBoundingClientRect().left + 80, e.clientY)?.closest('li');
    if (over && over !== row() && over.parentElement === row().parentElement) over[index() < [...over.parentElement.children].indexOf(over) ? 'after' : 'before'](row());
  };
  button.onpointerup = button.onpointercancel = () => {
    if (from === null) return;
    row().classList.remove('dragging');
    const start = from;
    from = null;
    if (index() !== start) onmove(start, index());
  };
  button.onkeydown = e => {
    const to = index() + ({ ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0), start = index();
    if (to === start || to < 0 || to >= row().parentElement.children.length) return;
    e.preventDefault();
    onmove(start, to);
  };
  return button;
}
