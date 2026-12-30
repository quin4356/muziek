import * as lib from './library.js';
import * as online from './sources.js';
import * as player from './player.js';
import { GENRES, clock, genresIn, groupBy, matches, move, rank, shuffled, spoken, stats, sum } from './logic.js';
import { $, badgeText, card, chips, cover, grip, h, hue, icon, iconButton, later, menuItem, rail, sheet, toast } from './ui.js';

const { tracks, blobs, playlists, plays, settings, saved } = lib;
const { state, audio } = player;
const all = (...kinds) => [...tracks.values()].filter(t => !kinds.length || kinds.includes(t.kind));
const music = () => all('music');
const liked = () => music().filter(t => t.liked).sort((a, b) => b.liked - a.liked);
const itemsOf = p => p.items.map(id => tracks.get(id)).filter(Boolean);
const albumsMatch = (a, b) => a.id === b.id;

// ---------- Navigatie ----------

const link = (page, id) => `#${page}/${encodeURIComponent(id)}`;
const hashOf = item => link(item.kind === 'podcast' ? 'podcast' : 'album', item.id);
function go(hash) {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (location.hash === hash) render(); else location.hash = hash;
}

let lastHash;
function render() {
  const [page, id = ''] = (location.hash.slice(1) || 'home').split('/');
  const y = lastHash === location.hash ? scrollY : 0;
  lastHash = location.hash;
  $('view').replaceChildren(...[(pages[page] ?? pages.home)(decodeURIComponent(id))].flat(9).filter(Boolean));
  scrollTo(0, y);
  const tab = { home: 'home', search: 'search', genre: 'search', library: 'library' }[page];
  for (const b of $('nav').children) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  markCurrent();
}

const backBar = (...extra) => h('div', { class: 'top' }, iconButton('back', 'Terug', () => history.length > 1 ? history.back() : go('#home')), h('span', null, extra));
const guard = action => async (...args) => { try { return await action(...args); } catch (e) { toast(`Dat is niet gelukt: ${lib.reason(e)}`); } };

// ---------- Nummers ----------

function row(t, list, context, options = {}) {
  const details = [t.kind === 'podcast' && t.date ? new Date(t.date).toLocaleDateString('nl-BE') : t.artist, t.duration ? clock(t.duration) : '',
    t.position > 0 ? `verder vanaf ${clock(t.position)}` : t.finished ? 'beluisterd' : ''].filter(Boolean).join(' · ');
  return h('li', { class: `row ${player.playable(t) ? '' : 'off'}`, 'data-id': t.id }, options.grip,
    h('button', { class: 'row-main', onclick: () => player.playList(list, t, context) }, cover(t),
      h('span', { class: 'text' }, h('span', { class: 'title' }, t.title), h('span', { class: 'sub' }, h('span', { class: 'badge', 'data-badge': t.id }, badgeText(t.id)), details))),
    iconButton('more', `Meer opties voor ${t.title}`, () => trackMenu(t, options)));
}
const rows = (list, context, options) => h('ul', null, list.map((t, i) => row(t, list, context, typeof options === 'function' ? options(t, i) : options)));

function markCurrent() {
  document.querySelectorAll('[data-id]').forEach(el => el.setAttribute('aria-current', String(el.dataset.id === String(state.current?.id))));
}

function downloadChanged(track, error) {
  document.querySelectorAll('[data-badge]').forEach(el => { if (el.dataset.badge === String(track.id)) el.textContent = badgeText(track.id); });
  if (error) toast(error);
}
function downloadAll(list) {
  const todo = list.filter(t => t.url && !blobs.has(t.id));
  if (!todo.length) return toast('Alles staat al op je iPhone.');
  const mb = Math.round(sum(todo, t => t.size) / 1e6);
  if (todo.length > 1 && !confirm(`${todo.length} nummers downloaden${mb ? ` (ongeveer ${mb} MB)` : ''}?`)) return;
  todo.forEach(t => online.download(t, downloadChanged));
  toast('Downloaden gestart. Laat de app open tot het klaar is.');
}

const like = guard(async t => {
  t = await lib.keep(t);
  t.liked = t.liked ? 0 : Date.now();
  await lib.saveTrack(t);
  toast(t.liked ? 'Toegevoegd aan favorieten' : 'Verwijderd uit favorieten');
  updatePlayer();
  render();
});

async function share(item) {
  const text = [item.title, item.artist].filter(Boolean).join(' – ');
  try {
    if (navigator.share) await navigator.share({ title: text, text, url: item.link || undefined });
    else { await navigator.clipboard.writeText([text, item.link].filter(Boolean).join('\n')); toast('Gekopieerd'); }
  } catch (e) { if (e.name !== 'AbortError') toast('Delen is niet gelukt.'); }
}

function trackMenu(t, { playlist, afterClose } = {}) {
  const item = (name, label, action) => menuItem(name, label, () => { menu.close(); action(); afterClose?.(); });
  const queue = first => { state.manual[first ? 'unshift' : 'push'](t); player.queueChanged(); toast('Toegevoegd aan de wachtrij'); };
  const menu = sheet(t.title,
    t.kind === 'music' && item(t.liked ? 'liked' : 'heart', t.liked ? 'Uit favorieten halen' : 'Aan favorieten toevoegen', () => like(t)),
    item('add', 'Aan playlist toevoegen', () => pickPlaylist([t])),
    item('next', 'Hierna afspelen', () => queue(true)),
    item('queue', 'Aan wachtrij toevoegen', () => queue(false)),
    t.url && !blobs.has(t.id) && item('download', 'Downloaden', () => online.download(t, downloadChanged)),
    t.url && blobs.has(t.id) && item('trash', 'Download verwijderen', guard(async () => { await lib.removeFile(t); render(); })),
    t.kind === 'music' && item('radio', 'Radio starten', () => startRadio(t)),
    t.kind === 'music' && t.artist && item('person', 'Naar artiest', () => go(link('artist', t.artist))),
    t.albumId && item('disc', t.kind === 'podcast' ? 'Naar podcast' : 'Naar album', () => go(hashOf({ kind: t.kind, id: t.albumId }))),
    item('share', 'Delen', () => share(t)),
    h('p', { class: 'muted description' }, [t.album, t.year, t.genre, t.description].filter(Boolean).join(' · ')),
    playlist && item('close', 'Uit deze playlist halen', guard(async () => { playlist.items = playlist.items.filter(id => id !== t.id); await lib.savePlaylist(playlist); render(); })),
    tracks.has(t.id) && item('trash', 'Uit de app verwijderen', guard(async () => {
      if (!confirm(`"${t.title}" uit de app verwijderen, ook uit je playlists?`)) return;
      await lib.removeTrack(t);
      player.stopIf(t);
      render();
    })));
}

function startRadio(t) {
  const list = [t, ...player.radio(t).slice(0, 40)];
  player.playList(list, t, `Radio: ${t.title}`);
  if (list.length === 1) toast('Nog geen vergelijkbare nummers in je bibliotheek.');
}

// ---------- Playlists ----------

function pickPlaylist(list) {
  const add = guard(async p => {
    for (const t of list) await lib.keep(t);
    const extra = list.map(t => t.id).filter(id => !p.items.includes(id));
    p.items.push(...extra);
    await lib.savePlaylist(p);
    menu.close();
    toast(extra.length ? `Toegevoegd aan ${p.title}` : `Staat al in ${p.title}`);
    render();
  });
  const menu = sheet('Aan playlist toevoegen',
    menuItem('add', 'Nieuwe playlist', () => { menu.close(); editPlaylist({ title: '', description: '', items: [], created: Date.now() }, add); }),
    [...playlists.values()].map(p => h('button', { class: 'menu-item', onclick: () => add(p) }, cover(coverOf(p)), p.title)));
}

function editPlaylist(p, done = p => go(link('playlist', p.id))) {
  const title = h('input', { class: 'field', value: p.title, required: true, maxLength: 100, placeholder: 'Naam', 'aria-label': 'Naam' });
  const description = h('textarea', { class: 'field', value: p.description ?? '', rows: 3, placeholder: 'Beschrijving', 'aria-label': 'Beschrijving' });
  const image = h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Afbeelding' });
  const box = sheet(p.id ? 'Playlist bewerken' : 'Nieuwe playlist', h('form', { onsubmit: guard(async e => {
    e.preventDefault();
    if (!title.value.trim()) return;
    Object.assign(p, { title: title.value.trim(), description: description.value.trim() });
    await lib.savePlaylist(p, image.files[0]);
    box.close();
    render();
    done(p);
  }) }, title, description, h('label', null, h('span', { class: 'muted' }, 'Afbeelding (optioneel) '), image), h('button', { class: 'btn green' }, 'Bewaren')));
}

const coverOf = p => p.art ? p : { ...(itemsOf(p)[0] ?? {}), title: p.title, album: p.title };

// Een album, playlist, mix of podcast: hoofding met knoppen en daaronder de nummers.
function collection({ title, art, round, sub, description, list, context = title, extra, body, options }) {
  return [
    h('div', { class: 'hero', style: `--hue:${hue(art.album || art.title)}` }, h('div', { style: 'align-self:stretch' }, backBar()), cover(art, round && 'round'), h('h1', null, title),
      sub && h('div', { class: 'muted' }, sub), description && h('div', { class: 'muted description' }, description),
      h('div', { class: 'actions' },
        list.some(t => t.url) && iconButton('download', 'Alles downloaden', () => downloadAll(list)), extra,
        list.length > 0 && iconButton('shuffle', 'Willekeurig afspelen', () => { if (!state.shuffle) player.toggleShuffle(); player.playList(list, null, context); }),
        list.length > 0 && h('button', { class: 'play', 'aria-label': 'Afspelen', onclick: () => player.playList(list, null, context) }, icon('play')))),
    body ?? rows(list, context, options)];
}
const summary = list => `${list.length} ${list.length === 1 ? 'nummer' : 'nummers'}${sum(list, t => t.duration) ? ` · ${spoken(sum(list, t => t.duration))}` : ''}`;

async function createMix(name, genres, text = '') {
  toast('Mix wordt samengesteld…');
  const names = genres.map(g => g.name), own = rank(music().filter(t => names.includes(t.genre)), music()).slice(0, 10);
  let found = [];
  if (navigator.onLine) {
    const lists = await Promise.allSettled(genres.length ? genres.slice(0, 3).map(g => online.genreAlbums(g, 1 + Math.floor(Math.random() * 5), 10)) : [online.searchMusic(text, 10)]);
    const albums = await Promise.allSettled(shuffled(lists.flatMap(r => r.value ?? [])).slice(0, 6).map(a => online.album(a.id)));
    // Korte stukjes en urenlange opnames passen niet in een mix.
    found = albums.flatMap(r => shuffled((r.value?.tracks ?? []).filter(t => t.duration > 60 && t.duration < 900)).slice(0, 4));
  }
  const list = shuffled([...new Map([...own, ...found].map(t => [t.id, t])).values()]);
  if (!list.length) return toast(navigator.onLine ? 'Geen passende muziek gevonden. Probeer een genre of sfeer, zoals "rustige piano".' : 'Je bent offline en hebt nog geen passende muziek in de app.');
  for (const t of list) await lib.keep(t);
  const p = await lib.savePlaylist({ title: name, description: `Samengesteld uit: ${names.join(', ') || text}`, items: list.map(t => t.id), created: Date.now() });
  go(link('playlist', p.id));
}

function createMenu() {
  const text = h('input', { class: 'field', placeholder: 'Bv. rustige piano voor een regenachtige avond', 'aria-label': 'Beschrijf je mix', required: true });
  const box = sheet('Aanmaken',
    menuItem('add', 'Nieuwe playlist', () => { box.close(); editPlaylist({ title: '', description: '', items: [], created: Date.now() }); }),
    menuItem('download', 'Muziek importeren van je iPhone', () => { box.close(); $('files').click(); }),
    h('h2', null, 'Mix op beschrijving'),
    h('form', { onsubmit: guard(async e => { e.preventDefault(); box.close(); await createMix(text.value.trim(), genresIn(text.value), text.value); }) }, text, h('button', { class: 'btn green' }, 'Mix maken')));
}

// ---------- Schermen ----------

const favourites = () => {
  const count = groupBy(music().filter(t => t.plays || t.liked), t => t.genre);
  const own = [...count].sort((a, b) => b[1].length - a[1].length).map(([name]) => name);
  const names = [...new Set([...own, ...settings.genres])];
  return GENRES.filter(g => names.includes(g.name)).sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
};
const genrePicker = () => chips(Object.fromEntries(GENRES.map(g => [g.name, g.name])), settings.genres, name => {
  settings.genres = settings.genres.includes(name) ? settings.genres.filter(x => x !== name) : [...settings.genres, name];
  lib.saveSettings();
  render();
}, 'wrap');
const albumCards = list => list.map(a => card(a, () => go(hashOf(a))));

let homeFilter = 'alles', librarySearch = '', libraryFilter = 'alles', query = '', searchFilter = 'alles', period = '28';

const pages = {
  home() {
    const hour = new Date().getHours(), greeting = hour < 6 ? 'Goedenacht' : hour < 12 ? 'Goedemorgen' : hour < 18 ? 'Goedemiddag' : 'Goedenavond';
    const show = kind => homeFilter === 'alles' || homeFilter === kind;
    const recent = all().filter(t => t.lastPlayed && show(t.kind)).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 15);
    const going = all('podcast', 'book').filter(t => t.position > 5 && show(t.kind)).sort((a, b) => b.lastPlayed - a.lastPlayed);
    const playCard = (list, context) => t => card(t, () => player.playList(list, t, context));
    const own = music().filter(player.playable), top = favourites();
    const mixes = [...groupBy(own, t => t.genre)].filter(([, list]) => list.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 6);
    const moment = GENRES.find(g => g.name === (hour < 6 ? 'Focus' : hour < 12 ? 'Pop' : hour < 18 ? 'Focus' : 'Chill'));
    const quick = [...playlists.values()].sort((a, b) => saved.pinned.includes(`playlist:${b.id}`) - saved.pinned.includes(`playlist:${a.id}`) || (b.opened ?? b.created) - (a.opened ?? a.created)).slice(0, 5);
    const discover = navigator.onLine ? (title, promise) => later(promise, list => rail(title, albumCards(list)), () => null) : () => null;
    return [
      h('div', { class: 'top' }, h('h1', null, greeting), h('span', { class: 'actions' }, iconButton('stats', 'Statistieken', () => go('#stats')), iconButton('settings', 'Instellingen', () => go('#settings')))),
      chips({ alles: 'Alles', music: 'Muziek', podcast: 'Podcasts', book: 'Luisterboeken' }, homeFilter, k => { homeFilter = k; render(); }),
      !navigator.onLine && h('p', { class: 'muted' }, 'Je bent offline. Gedownloade en geïmporteerde muziek blijft werken.'),
      show('music') && h('div', { class: 'quick' }, h('button', { onclick: () => go('#liked') }, cover({ title: '♥', album: 'fav' }), 'Favorieten'),
        quick.map(p => h('button', { onclick: () => go(link('playlist', p.id)) }, cover(coverOf(p)), h('span', { class: 'text' }, h('span', null, p.title))))),
      !tracks.size && !settings.genres.length && h('section', null, h('h2', null, 'Waar luister je graag naar?'), genrePicker()),
      rail('Verder luisteren', going.slice(0, 10).map(t => card({ ...t, sub: `nog ${spoken(Math.max(60, t.duration - t.position))}` }, () => player.playList([t], t, t.album)))),
      rail('Recent afgespeeld', recent.map(playCard(recent, 'Recent afgespeeld'))),
      show('music') && [
        own.length >= 5 && (list => rail('Speciaal voor jou', list.map(playCard(list, 'Speciaal voor jou'))))(rank(own, own).slice(0, 15)),
        rail('Jouw mixen', mixes.map(([name, list]) => card({ ...rank(list, own)[0], title: `${name}-mix`, sub: [...new Set(list.map(t => t.artist))].slice(0, 3).join(', ') }, () => go(link('mix', name))))),
        top.length > 0 && navigator.onLine && h('p', null, h('button', { class: 'btn dark', onclick: guard(() => createMix(`Ontdekmix ${new Date().toLocaleDateString('nl-BE', { day: 'numeric', month: 'long' })}`, top.slice(0, 3))) }, 'Nieuwe ontdekmix maken')),
        top.slice(0, 2).map(g => discover(`Ontdek: ${g.name}`, online.genreAlbums(g))),
        discover('Past bij dit moment', online.genreAlbums(moment, 2)),
      ],
      show('podcast') && saved.podcasts.length > 0 && later(Promise.allSettled(saved.podcasts.slice(0, 10).map(p => online.podcast(p.id))), results => {
        const list = results.flatMap(r => r.value?.tracks.slice(0, 3) ?? []).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
        return rail('Nieuwe afleveringen', list.map(t => card(t, () => player.playList([t], t, t.album))));
      }),
      homeFilter === 'podcast' && discover('Podcasts in het Nederlands', online.searchPodcasts('nederlands', 20)),
      homeFilter === 'book' && discover('Populaire luisterboeken', online.searchBooks('', 20)),
      homeFilter === 'book' && discover('Nederlandstalig', online.searchBooks('dutch', 20)),
    ];
  },

  search() {
    const results = h('div'), input = h('input', { class: 'field', type: 'search', value: query, placeholder: 'Nummer, artiest, album, podcast…', 'aria-label': 'Zoeken', autocapitalize: 'off', enterKeyHint: 'search' });
    let timer;
    const remember = () => { if (query.trim().length < 2) return; saved.searches = [query.trim(), ...saved.searches.filter(s => s !== query.trim())].slice(0, 12); lib.saveSaved(); };
    const fill = text => { query = input.value = text; update(true); };
    const update = withOnline => {
      const q = query.trim(), show = k => ['alles', k].includes(searchFilter);
      if (!q) {
        return results.replaceChildren(...[
          saved.searches.length > 0 && h('section', null, h('h2', null, 'Recent gezocht'), h('ul', null, saved.searches.map(s => h('li', { class: 'row' },
            h('button', { class: 'row-main', onclick: () => fill(s) }, s), iconButton('close', `${s} uit geschiedenis verwijderen`, () => { lib.toggle(saved.searches, s); update(); }))))),
          h('h2', null, 'Ontdekken'), h('div', { class: 'tiles' }, GENRES.map(g => h('button', { class: 'tile', style: `background:${g.color}`, onclick: () => go(link('genre', g.name)) }, g.name))),
        ].filter(Boolean));
      }
      const mine = all().filter(t => matches(q, t.title, t.artist, t.album, t.genre)).slice(0, 20);
      const lists = [...playlists.values()].filter(p => matches(q, p.title, p.description));
      const artists = [...groupBy(music(), t => t.artist)].filter(([name]) => matches(q, name)).slice(0, 10);
      const section = (kind, title, load) => show(kind) && navigator.onLine && (withOnline
        ? later(load(q, searchFilter === kind ? 40 : 12), list => { return list.length ? rail(title, albumCards(list)) : h('p', { class: 'muted' }, `${title}: geen resultaten`); }, e => h('p', { class: 'muted' }, `${title}: ${e.message}`))
        : h('p', { class: 'muted' }, `${title}…`));
      results.replaceChildren(...[
        show('eigen') && [
          mine.length > 0 && h('section', null, h('h2', null, 'In je bibliotheek'), rows(mine, `Zoeken: ${q}`)),
          rail('Artiesten', artists.map(([name, list]) => card({ ...list[0], title: name, sub: 'Artiest' }, () => go(link('artist', name)), 'round'))),
          rail('Playlists', lists.map(p => card({ ...coverOf(p), sub: 'Playlist' }, () => go(link('playlist', p.id))))),
          !mine.length && !lists.length && (searchFilter === 'eigen' || !navigator.onLine) && h('p', { class: 'muted' }, 'Niets gevonden in je bibliotheek.'),
        ],
        section('music', 'Vrije muziek (albums)', online.searchMusic), section('podcast', 'Podcasts', online.searchPodcasts), section('book', 'Luisterboeken', online.searchBooks),
        !navigator.onLine && h('p', { class: 'muted' }, 'Je bent offline: online zoeken werkt nu niet.'),
      ].flat(9).filter(Boolean));
      markCurrent();
    };
    input.oninput = () => { query = input.value; update(false); clearTimeout(timer); timer = setTimeout(() => { if (input.isConnected && query.trim()) update(true); }, 600); };
    input.onchange = remember;
    results.addEventListener('click', () => query && remember(), true);
    update(true);
    return [h('h1', null, 'Zoeken'), h('p', null, input),
      chips({ alles: 'Alles', eigen: 'Mijn bibliotheek', music: 'Vrije muziek', podcast: 'Podcasts', book: 'Luisterboeken' }, searchFilter, k => { searchFilter = k; render(); }), results];
  },

  genre(name) {
    const genre = GENRES.find(g => g.name === name) ?? GENRES[0], own = music().filter(t => t.genre === genre.name), box = h('div', { class: 'grid' });
    let page = 0;
    const load = () => later(online.genreAlbums(genre, ++page, 30), list => { box.append(...albumCards(list).map(c => { c.style.width = 'auto'; return c; })); return list.length === 30 && more(); });
    const more = () => { const b = h('button', { class: 'btn dark', onclick: () => b.replaceWith(load()) }, 'Meer laden'); return b; };
    return [backBar(), h('h1', null, genre.name), own.length > 0 && [h('h2', null, 'Uit je bibliotheek'), rows(own.slice(0, 10), genre.name)], h('h2', null, 'Vrije albums'), box, load()];
  },

  library() {
    const item = (key, title, sub, hash, art, at, round) => ({ key, title, sub, hash, art, at: at ?? 0, round });
    const local = [...groupBy(all().filter(t => t.kind !== 'podcast' && t.albumId && (blobs.has(t.id) || t.liked)), t => t.albumId)].map(([id, l]) => ({ id, kind: l[0].kind, title: l[0].album, artist: l[0].artist, art: l[0].art, cover: l[0].cover, at: Math.max(...l.map(t => t.added)) }));
    const albums = [...new Map([...saved.albums, ...local].map(a => [a.id, a])).values()];
    const albumItem = a => item(a.id, a.title, `${a.kind === 'book' ? 'Luisterboek' : 'Album'} · ${a.artist}`, hashOf(a), a, a.at);
    const byArtist = groupBy(music(), t => t.artist);
    const groups = {
      playlists: () => [item('liked', 'Favorieten', `Playlist · ${summary(liked())}`, '#liked', { title: '♥', album: 'fav' }, Date.now()), ...[...playlists.values()].map(p => item(`playlist:${p.id}`, p.title, `Playlist · ${summary(itemsOf(p))}`, link('playlist', p.id), coverOf(p), p.opened ?? p.created))],
      artists: () => [...new Set([...saved.artists, ...local.filter(a => a.kind === 'music').map(a => a.artist)])].filter(Boolean).map(name => item(`artist:${name}`, name, saved.artists.includes(name) ? 'Artiest · gevolgd' : 'Artiest', link('artist', name), { ...byArtist.get(name)?.[0], title: name }, byArtist.get(name)?.[0].added, true)),
      albums: () => albums.filter(a => a.kind !== 'book').map(albumItem),
      podcasts: () => saved.podcasts.map(p => item(p.id, p.title, `Podcast · ${p.artist}`, hashOf(p), p, p.at)),
      books: () => albums.filter(a => a.kind === 'book').map(albumItem),
    };
    const lists = { songs: () => music().filter(t => blobs.has(t.id) || t.liked), downloads: () => all().filter(t => blobs.has(t.id)) };
    const sorters = { recent: (a, b) => b.at - a.at, titel: (a, b) => a.title.localeCompare(b.title), maker: (a, b) => a.sub.localeCompare(b.sub) };
    const results = h('div');
    const update = () => {
      const q = librarySearch.trim();
      if (lists[libraryFilter]) {
        const list = lists[libraryFilter]().filter(t => matches(q, t.title, t.artist, t.album)).map(t => ({ t, title: t.title, sub: t.artist, at: Math.max(t.added, t.lastPlayed ?? 0) })).sort(sorters[settings.sort]).map(x => x.t);
        results.replaceChildren(list.length ? h('div', null, h('div', { class: 'top' }, h('span', { class: 'muted' }, summary(list)), h('button', { class: 'play', 'aria-label': 'Alles afspelen', onclick: () => player.playList(list, null, 'Bibliotheek') }, icon('play'))), rows(list, 'Bibliotheek')) : empty());
        return markCurrent();
      }
      const pinned = i => saved.pinned.includes(i.key);
      const items = (groups[libraryFilter] ? groups[libraryFilter]() : Object.values(groups).flatMap(g => g())).filter(i => matches(q, i.title, i.sub)).sort((a, b) => pinned(b) - pinned(a) || sorters[settings.sort](a, b));
      results.replaceChildren(items.length ? h('ul', { class: settings.grid ? 'grid' : '' }, items.map(i => h('li', { class: 'row' },
        h('button', { class: 'row-main', onclick: () => go(i.hash) }, cover(i.art, i.round && 'round'), h('span', { class: 'text' }, h('span', { class: 'title' }, i.title), h('span', { class: 'sub' }, i.sub))),
        iconButton('pin', `${i.title} ${pinned(i) ? 'losmaken' : 'vastpinnen'}`, () => { lib.toggle(saved.pinned, i.key); update(); }, { 'aria-pressed': String(pinned(i)) })))) : empty());
    };
    const empty = () => h('p', { class: 'muted' }, librarySearch ? 'Niets gevonden.' : 'Hier staat nog niets. Zoek muziek, of tik onderaan op Aanmaken om eigen bestanden te importeren.');
    update();
    return [
      h('div', { class: 'top' }, h('h1', null, 'Bibliotheek'), iconButton(settings.grid ? 'queue' : 'grid', settings.grid ? 'Als lijst tonen' : 'Als raster tonen', () => { settings.grid = !settings.grid; lib.saveSettings(); render(); })),
      chips({ alles: 'Alles', playlists: 'Playlists', songs: 'Nummers', artists: 'Artiesten', albums: 'Albums', podcasts: 'Podcasts', books: 'Luisterboeken', downloads: 'Offline' }, libraryFilter, k => { libraryFilter = k; render(); }),
      h('div', { class: 'top' }, h('input', { class: 'field', type: 'search', value: librarySearch, placeholder: 'Zoek in bibliotheek', 'aria-label': 'Zoek in bibliotheek', oninput() { librarySearch = this.value; update(); } }),
        h('select', { class: 'field', style: 'width:auto', 'aria-label': 'Sorteren', onchange() { settings.sort = this.value; lib.saveSettings(); update(); } },
          Object.entries({ recent: 'Recent', titel: 'A–Z', maker: 'Maker' }).map(([value, label]) => h('option', { value, selected: settings.sort === value }, label)))),
      results];
  },

  liked: () => collection({ title: 'Favorieten', art: { title: '♥', album: 'fav' }, sub: summary(liked()), list: liked(),
    body: liked().length ? undefined : h('p', { class: 'muted' }, 'Tik op het hartje bij een nummer om het hier te bewaren.') }),

  mix(name) {
    const list = rank(music().filter(t => t.genre === name && player.playable(t)), music()).slice(0, 50);
    return collection({ title: `${name}-mix`, art: { title: name }, sub: summary(list), list });
  },

  playlist(id) {
    const p = playlists.get(+id);
    if (!p) return [backBar(), h('p', null, 'Deze playlist bestaat niet meer.')];
    p.opened = Date.now();
    const list = itemsOf(p), have = new Set(p.items);
    const tips = list.length ? rank(music().filter(t => !have.has(t.id)), list, () => 0).filter(t => list.some(x => x.genre && x.genre === t.genre || x.artist === t.artist)).slice(0, 5) : [];
    const save = guard(async items => { p.items = items; await lib.savePlaylist(p); render(); });
    return [
      collection({ title: p.title, art: coverOf(p), sub: summary(list), description: p.description, list,
        extra: [iconButton('edit', 'Bewerken', () => editPlaylist(p, () => {})), iconButton('trash', 'Playlist verwijderen', guard(async () => {
          if (!confirm(`Playlist "${p.title}" verwijderen? De nummers blijven in je bibliotheek.`)) return;
          await lib.removePlaylist(p);
          go('#library');
        }))],
        options: () => ({ playlist: p, grip: grip((from, to) => save(move(list, from, to).map(t => t.id))) }) }),
      !list.length && h('p', { class: 'muted' }, 'Nog leeg. Voeg nummers toe via het menu naast een nummer.'),
      tips.length > 0 && [h('h2', null, 'Past hierbij'), h('ul', null, tips.map(t => { const li = row(t, tips, 'Suggesties'); li.append(iconButton('add', `${t.title} toevoegen`, () => save([...p.items, t.id]))); return li; }))]];
  },

  album(id) {
    const own = all().filter(t => t.albumId === id).sort((a, b) => (a.no ?? 0) - (b.no ?? 0));
    const show = a => {
      const isSaved = saved.albums.some(x => x.id === a.id);
      return [collection({ title: a.title, art: { ...a, album: a.title }, list: a.tracks, sub: [a.artist, a.year, summary(a.tracks)].filter(Boolean).join(' · '), description: a.description,
        extra: [a.link && iconButton(isSaved ? 'liked' : 'heart', isSaved ? 'Uit bibliotheek halen' : 'In bibliotheek bewaren', () => {
          lib.toggle(saved.albums, { id: a.id, kind: a.kind, title: a.title, artist: a.artist, cover: a.cover, at: Date.now() }, albumsMatch);
          render();
        }, { 'aria-pressed': String(isSaved) }), iconButton('add', 'Aan playlist toevoegen', () => pickPlaylist(a.tracks)), iconButton('share', 'Delen', () => share(a))] }),
      h('p', { class: 'muted' }, a.kind === 'music' && a.artist && h('button', { class: 'btn dark', onclick: () => go(link('artist', a.artist)) }, `Meer van ${a.artist}`),
        a.link && h('p', null, h('a', { href: a.link, target: '_blank', rel: 'noopener' }, 'Bron: Archive.org'), a.license && [' · ', h('a', { href: a.license, target: '_blank', rel: 'noopener' }, 'Licentie')]))];
    };
    const offline = own.length ? { id, kind: own[0].kind, title: own[0].album, artist: own[0].artist, year: own[0].year, art: own[0].art, cover: own[0].cover, link: own[0].link, tracks: own } : null;
    if (!id.startsWith('ia:')) return offline ? show(offline) : [backBar(), h('p', null, 'Dit album staat niet meer in de app.')];
    const failed = e => offline ? show(offline) : [backBar(), h('p', { class: 'muted' }, e.message)];
    return later(online.album(id), show, failed);
  },

  podcast(id) {
    const own = all('podcast').filter(t => t.albumId === id);
    const show = p => {
      const follows = saved.podcasts.some(x => x.id === p.id);
      return collection({ title: p.title, art: p, sub: [p.artist, p.genre].filter(Boolean).join(' · '), list: p.tracks, body: rows(p.tracks, p.title),
        extra: h('button', { class: 'btn dark', 'aria-pressed': String(follows), onclick: () => { lib.toggle(saved.podcasts, { id: p.id, kind: 'podcast', title: p.title, artist: p.artist, cover: p.cover, at: Date.now() }, albumsMatch); render(); } }, follows ? 'Gevolgd' : 'Volgen') });
    };
    return later(online.podcast(id), show, e => own.length ? show({ id, title: own[0].album, artist: '', art: own[0].art, cover: own[0].cover, tracks: own }) : [backBar(), h('p', { class: 'muted' }, e.message)]);
  },

  artist(name) {
    const own = music().filter(t => t.artist === name).sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0)), genres = new Set(own.map(t => t.genre).filter(Boolean));
    const similar = [...groupBy(music().filter(t => t.artist !== name && genres.has(t.genre)), t => t.artist)].slice(0, 10), follows = saved.artists.includes(name);
    const albums = [...groupBy(own, t => t.albumId)].map(([id, l]) => ({ ...l[0], id, title: l[0].album, sub: l[0].year ?? 'Album' }));
    return [
      collection({ title: name, art: { ...own[0], title: name }, round: true, sub: `${sum(own, t => t.plays)} keer beluisterd`, list: own, body: own.length ? [h('h2', null, 'Populair bij jou'), rows(own.slice(0, 10), name)] : [],
        extra: [h('button', { class: 'btn dark', 'aria-pressed': String(follows), onclick: () => { lib.toggle(saved.artists, name); render(); } }, follows ? 'Gevolgd' : 'Volgen'), own.length > 0 && iconButton('radio', 'Radio starten', () => startRadio(own[0]))] }),
      rail('Albums in je bibliotheek', albumCards(albums)),
      navigator.onLine && later(online.searchMusic(name, 20), list => rail('Vrije albums', albumCards(list)), () => null),
      rail('Vergelijkbare artiesten', similar.map(([title, list]) => card({ ...list[0], title, sub: 'Artiest' }, () => go(link('artist', title)), 'round')))];
  },

  stats() {
    const now = new Date(), from = { 28: Date.now() - 28 * 864e5, jaar: +new Date(now.getFullYear(), 0), alles: 0 }[period], s = stats(plays, from);
    const top = (title, list, open, round) => list.length > 0 && [h('h2', null, title), h('ul', null, list.slice(0, 5).map((x, i) => h('li', { class: 'row' },
      h('button', { class: 'row-main', onclick: () => open(x) }, h('b', null, i + 1), cover({ ...(tracks.get(x.item.id) ?? x.item), title: x.label ?? x.name }, round), h('span', { class: 'text' }, h('span', { class: 'title' }, x.label ?? x.name), h('span', { class: 'sub' }, `${spoken(x.seconds)} · ${x.count} keer`))))))];
    return [backBar(), h('h1', null, 'Jouw statistieken'), chips({ 28: '4 weken', jaar: 'Dit jaar', alles: 'Alles' }, period, k => { period = k; render(); }),
      !s.seconds ? h('p', { class: 'muted' }, 'Nog niets beluisterd in deze periode.') : [
        h('p', { class: 'big' }, spoken(s.seconds)), h('p', { class: 'muted' }, `${s.tracks.length} nummers · ${s.artists.length} artiesten · vooral rond ${s.hours.indexOf(Math.max(...s.hours))} uur`),
        h('button', { class: 'btn green', onclick: yearReview }, `Jaaroverzicht ${now.getFullYear()}`),
        top('Artiesten', s.artists, x => x.item.kind === 'music' && go(link('artist', x.name)), 'round'),
        top('Nummers', s.tracks.map(x => ({ ...x, label: x.item.title })), x => { const t = tracks.get(x.name); t && player.playList([t], t, 'Statistieken'); }),
        top('Genres', s.genres, x => GENRES.some(g => g.name === x.name) && go(link('genre', x.name))),
      ]];
  },

  settings() {
    const check = (key, label) => h('label', { class: 'line' }, label, h('input', { type: 'checkbox', checked: settings[key], onchange() { settings[key] = this.checked; lib.saveSettings(); } }));
    const downloaded = all().filter(t => t.url && blobs.has(t.id)), mb = Math.round(sum([...blobs.values()], b => b.size) / 1e6);
    return [backBar(), h('h1', null, 'Instellingen'),
      h('h2', null, 'Afspelen'), check('autoplay', 'Automatisch doorgaan met vergelijkbare muziek'), check('private', 'Privésessie (niets bijhouden)'),
      h('label', { class: 'line' }, 'Kwaliteit van vrije muziek en luisterboeken', h('select', { class: 'field', style: 'width:auto', onchange() { settings.quality = this.value; lib.saveSettings(); } },
        ['hoog', 'laag'].map(q => h('option', { value: q, selected: settings.quality === q }, q === 'hoog' ? 'Hoog' : 'Zuinig')))),
      h('h2', null, 'Favoriete genres'), genrePicker(),
      h('h2', null, 'Opslag'), h('p', null, `${blobs.size} bestanden offline · ${mb} MB`),
      later(navigator.storage?.estimate?.() ?? Promise.resolve({}), e => e.quota ? h('p', { class: 'muted' }, `De app mag tot ongeveer ${Math.round(e.quota / 1e9)} GB gebruiken.`) : null),
      h('div', { class: 'stack' },
        h('button', { class: 'btn dark', onclick: () => $('files').click() }, 'Muziek of .lrc-songteksten importeren'),
        downloaded.length > 0 && h('button', { class: 'btn dark', onclick: guard(async () => { if (!confirm(`${downloaded.length} downloads verwijderen? Je geïmporteerde bestanden blijven staan.`)) return; for (const t of downloaded) await lib.removeFile(t); render(); }) }, 'Alle downloads verwijderen'),
        h('button', { class: 'btn dark', onclick: guard(async () => { if (!confirm('Je volledige luistergeschiedenis wissen? Dit kan niet ongedaan worden gemaakt.')) return; await lib.clearPlays(); toast('Geschiedenis gewist'); }) }, 'Luistergeschiedenis wissen')),
      h('p', { class: 'muted' }, 'Alles staat alleen op dit toestel. Verwijder je de app, dan is alles weg; bewaar je originele bestanden dus ook elders.'),
      h('p', { class: 'muted' }, 'Bronnen: Archive.org (vrije muziek), LibriVox (luisterboeken) en de podcastcatalogus van Apple.')];
  },
};

function yearReview() {
  const year = new Date().getFullYear(), s = stats(plays, +new Date(year, 0)), artist = s.artists[0], song = s.tracks[0];
  const slides = [
    [h('p', null, `Jouw ${year}`), h('p', { class: 'big' }, spoken(s.seconds)), h('p', null, 'zoveel heb je dit jaar geluisterd.')],
    artist && [h('p', null, 'Jouw artiest van het jaar'), cover({ ...(tracks.get(artist.item.id) ?? {}), title: artist.name }, 'round'), h('p', { class: 'big' }, artist.name), h('p', null, spoken(artist.seconds))],
    song && [h('p', null, 'Hier kwam je steeds op terug'), cover(tracks.get(song.name) ?? song.item), h('p', { class: 'big' }, song.item.title), h('p', null, song.item.artist)],
    s.genres[0] && [h('p', null, 'Jouw genres'), s.genres.slice(0, 4).map((g, i) => h('p', { class: 'big' }, `${i + 1}. ${g.name}`))],
  ].filter(Boolean);
  let i = -1;
  const box = h('dialog', { class: 'story', 'aria-label': `Jaaroverzicht ${year}`, onclose() { box.remove(); } });
  const step = () => {
    if (++i >= slides.length) return box.close();
    box.style.background = `linear-gradient(150deg, hsl(${(i * 85 + 150) % 360} 60% 30%), #121212)`;
    box.replaceChildren(...slides[i].flat(), h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: step }, i === slides.length - 1 ? 'Klaar' : 'Volgende'),
      h('button', { class: 'btn dark', onclick: () => share({ title: `Mijn ${year}: ${spoken(s.seconds)} geluisterd${artist ? `, vooral naar ${artist.name}` : ''}` }) }, 'Delen')));
  };
  step();
  document.body.append(box);
  box.showModal();
}

// ---------- Speler ----------

const setIcon = (id, name, label, pressed) => {
  $(id).replaceChildren(icon(name));
  if (label) $(id).setAttribute('aria-label', label);
  if (pressed !== undefined) $(id).setAttribute('aria-pressed', String(pressed));
};

async function tint(t) {
  let color = `hsl(${hue(t.album || t.title)} 35% 28%)`;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = lib.readableArt(t);
    await image.decode();
    const canvas = h('canvas', { width: 16, height: 16 }), context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, 16, 16);
    const data = context.getImageData(0, 0, 16, 16).data, total = [0, 0, 0];
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const rgb = data.slice(i, i + 3), w = 1 + Math.max(...rgb) - Math.min(...rgb); // felle kleuren tellen zwaarder
      rgb.forEach((v, k) => { total[k] += v * w; });
      weight += w;
    }
    // Donker genoeg houden voor witte tekst.
    const mean = total.map(v => v / weight), scale = Math.min(1, 105 / Math.max(...mean));
    color = `rgb(${mean.map(v => Math.round(v * scale)).join(' ')})`;
  } catch { } // Geen (leesbare) hoes: de kleur komt uit de titel.
  if (state.current === t) document.documentElement.style.setProperty('--tint', color);
}

function updatePlayer() {
  const t = state.current;
  $('mini').hidden = !t;
  markCurrent();
  if (!t) { if ($('player').open) $('player').close(); return; }
  for (const id of ['mini-title', 'title']) $(id).textContent = t.title;
  for (const id of ['mini-artist', 'artist']) $(id).textContent = t.artist;
  $('mini-open').setAttribute('aria-label', `Speler openen: ${t.title}`);
  $('mini-cover').replaceChildren(cover(t));
  $('big-cover').replaceChildren(cover(t));
  $('context').textContent = state.context;
  const long = t.kind !== 'music';
  for (const id of ['back15', 'forward15', 'speed']) $(id).hidden = !long;
  $('like').hidden = long;
  $('lyrics').hidden = long;
  setIcon('like', t.liked ? 'liked' : 'heart', t.liked ? 'Uit favorieten halen' : 'Aan favorieten toevoegen', !!t.liked);
  tint(t);
  updateState();
  updateTime();
}

function updateState() {
  const name = audio.paused ? 'play' : 'pause', label = audio.paused ? 'Afspelen' : 'Pauzeren';
  setIcon('toggle', name, label);
  setIcon('mini-toggle', name, label);
  setIcon('shuffle', 'shuffle', 'Willekeurig', state.shuffle);
  setIcon('repeat', state.repeat === 'one' ? 'one' : 'repeat', { off: 'Herhalen: uit', all: 'Herhalen: alles', one: 'Herhalen: dit nummer' }[state.repeat], state.repeat !== 'off');
  setIcon('sleep', 'moon', state.sleep ? 'Slaaptimer staat aan' : 'Slaaptimer', !!state.sleep);
  $('speed').textContent = `${String(settings.speed).replace('.', ',')}×`;
}

let dragging = false;
function updateTime() {
  const duration = Number.isFinite(audio.duration) ? audio.duration : state.current?.duration || 0;
  $('mini-progress').value = duration ? audio.currentTime / duration : 0;
  if (dragging) return;
  $('seek').max = duration;
  $('seek').value = audio.currentTime;
  $('elapsed').textContent = clock(audio.currentTime);
  $('total').textContent = clock(duration);
}

function showQueue() {
  const body = h('div');
  const update = () => {
    const part = (title, key, limit) => state[key].length > 0 && [h('h2', null, title), h('ul', null, state[key].slice(0, limit).map((t, i) => {
      const li = row(t, [], '', { grip: grip((from, to) => { state[key] = move(state[key], from, to); player.queueChanged(); }) });
      li.querySelector('.row-main').onclick = () => { state[key].splice(0, i + 1); state[key].unshift(t); if (key === 'upcoming') state.manual = []; player.next(); };
      li.lastChild.replaceWith(iconButton('close', `${t.title} uit wachtrij halen`, () => { state[key].splice(i, 1); player.queueChanged(); }));
      return li;
    }))];
    body.replaceChildren(...[
      state.current && [h('h2', null, 'Speelt nu'), h('div', { class: 'row-main' }, cover(state.current), h('span', { class: 'text' }, h('span', { class: 'title accent' }, state.current.title), h('span', { class: 'sub' }, state.current.artist)))],
      part('Zelf toegevoegd', 'manual', 100), state.manual.length > 0 && h('button', { class: 'btn dark', onclick: () => { state.manual = []; player.queueChanged(); } }, 'Zelf toegevoegd wissen'),
      part(state.context ? `Hierna uit ${state.context}` : 'Hierna', 'upcoming', 100),
      !state.manual.length && !state.upcoming.length && h('p', { class: 'muted' }, 'Er staat niets meer in de wachtrij.'),
    ].flat(9).filter(Boolean));
  };
  update();
  refreshSheet = update;
  sheet('Wachtrij', body).addEventListener('close', () => { refreshSheet = null; });
}

function showLyrics() {
  const body = h('div', { class: 'lyrics' });
  let shown, lines, buttons, active;
  const update = () => {
    const t = state.current;
    if (t !== shown) {
      shown = t;
      active = -1;
      const lyrics = t && lib.lyricsOf(t);
      lines = lyrics?.synced ? lyrics.lines : [];
      buttons = lines.map(l => h('button', { onclick: () => { player.seek(l.time); player.play(); } }, l.text || '♪'));
      body.replaceChildren(...(lyrics?.synced ? buttons : lyrics ? lyrics.lines.map(l => h('p', null, l.text)) : [h('p', { class: 'muted' }, 'Geen songtekst bij dit nummer. Importeer een .lrc-bestand met dezelfde bestandsnaam als het nummer.')]));
    }
    const now = lines.findLastIndex(l => l.time <= audio.currentTime + 0.2);
    if (now === active) return;
    buttons[active]?.removeAttribute('aria-current');
    active = now;
    buttons[now]?.setAttribute('aria-current', 'true');
    buttons[now]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  refreshLyrics = update;
  sheet('Songtekst', body).addEventListener('close', () => { refreshLyrics = null; });
  update();
}
let refreshSheet = null, refreshLyrics = null;

function choose(title, options, pick) {
  const box = sheet(title, options.map(([value, label]) => h('button', { class: 'menu-item', onclick: () => { box.close(); pick(value); } }, label)));
}

const press = (id, action) => { $(id).onclick = action; };
const toggle = () => audio.paused ? player.play() : player.pause();
press('mini-open', () => $('player').showModal());
press('mini-toggle', toggle);
press('toggle', toggle);
press('close', () => $('player').close());
press('more', () => trackMenu(state.current));
press('artist', () => { const t = state.current; go(t.kind === 'music' ? link('artist', t.artist) : hashOf({ kind: t.kind, id: t.albumId })); });
press('like', () => like(state.current));
press('prev', player.previous);
press('next', () => player.next());
press('shuffle', player.toggleShuffle);
press('repeat', player.cycleRepeat);
press('back15', () => player.seek(audio.currentTime - 15));
press('forward15', () => player.seek(audio.currentTime + 15));
press('queue', showQueue);
press('lyrics', showLyrics);
press('speed', () => choose('Afspeelsnelheid', [0.5, 0.75, 1, 1.25, 1.5, 2].map(s => [s, `${String(s).replace('.', ',')}×`]), s => { player.setSpeed(s); lib.saveSettings(); updateState(); }));
press('sleep', () => choose('Slaaptimer', [[0, 'Uit'], ...[5, 10, 15, 30, 45, 60].map(m => [m, `Na ${m} minuten`]), ['einde', 'Einde van dit nummer']], m => { player.setSleep(m); toast(m ? 'Slaaptimer staat aan' : 'Slaaptimer staat uit'); }));
if (audio.webkitShowPlaybackTargetPicker) { $('airplay').hidden = false; press('airplay', () => audio.webkitShowPlaybackTargetPicker()); }
$('seek').oninput = e => { dragging = true; $('elapsed').textContent = clock(e.target.value); };
$('seek').onchange = e => { dragging = false; player.seek(+e.target.value); };
for (const [id, name] of Object.entries({ close: 'down', more: 'more', prev: 'prev', next: 'next', queue: 'queue', lyrics: 'lyrics', airplay: 'airplay' })) $(id).append(icon(name));

player.on('track', () => { updatePlayer(); refreshSheet?.(); refreshLyrics?.(); });
player.on('state', () => { updateState(); refreshSheet?.(); });
player.on('queue', () => refreshSheet?.());
player.on('time', () => { updateTime(); refreshLyrics?.(); });
player.on('error', toast);

$('files').onchange = async e => {
  const files = [...e.target.files];
  const { added, errors } = await lib.importFiles(files, toast);
  e.target.value = '';
  render();
  toast([`${added} van ${files.length} geïmporteerd.`, ...errors.slice(0, 5), errors.length > 5 ? `en nog ${errors.length - 5} andere` : ''].filter(Boolean).join('\n'));
};

$('nav').append(...[['home', 'Home'], ['search', 'Zoeken'], ['library', 'Bibliotheek'], ['add', 'Aanmaken']].map(([name, label]) =>
  h('button', { 'data-tab': name, onclick: () => name === 'add' ? createMenu() : go(`#${name}`) }, icon(name), label)));

addEventListener('hashchange', () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); render(); });
addEventListener('online', render);
addEventListener('offline', render);

try {
  await lib.openLibrary();
  player.restore();
  updateState();
  render();
} catch (e) {
  $('view').textContent = `De opslag kan niet worden geopend: ${e.message}`;
}
navigator.serviceWorker?.register('sw.js').catch(e => toast(`Offline-modus werkt niet: ${e.message}`));
