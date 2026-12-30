// Alles wat bewaard wordt: nummers, bestanden, playlists en luistergeschiedenis.
import { readTags } from './tags.js';
import { genreOf, parseLyrics, parseName } from './logic.js';

export const tracks = new Map();    // id -> gegevens
export const blobs = new Map();     // id -> audiobestand
export const playlists = new Map();
export const plays = [];
const artUrls = new Map();          // sleutel -> object-URL

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
export const settings = { autoplay: true, quality: 'hoog', private: false, genres: [], sort: 'recent', grid: false, speed: 1, ...read('settings', {}) };
export const saved = { artists: [], albums: [], podcasts: [], searches: [], pinned: [], ...read('saved', {}) };
export const saveSettings = () => localStorage.setItem('settings', JSON.stringify(settings));
export const saveSaved = () => localStorage.setItem('saved', JSON.stringify(saved));

export function toggle(list, item, same = (a, b) => a === b) {
  const i = list.findIndex(x => same(x, item));
  if (i < 0) list.unshift(item); else list.splice(i, 1);
  saveSaved();
  return i < 0;
}

let db;
const request = r => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

// Pas klaar als de transactie echt is weggeschreven, zodat een volle opslag niet onopgemerkt blijft.
function write(stores, action) {
  return new Promise((ok, fail) => {
    const tx = db.transaction(stores, 'readwrite');
    const result = action(...stores.map(s => tx.objectStore(s)));
    tx.oncomplete = () => ok(result?.result);
    tx.onabort = () => fail(tx.error);
  });
}

export async function openLibrary() {
  const open = indexedDB.open('mijn-muziek', 2);
  open.onupgradeneeded = e => {
    const files = open.result.createObjectStore('files');
    open.result.createObjectStore('playlists', { keyPath: 'id', autoIncrement: true });
    open.result.createObjectStore('plays', { autoIncrement: true });
    if (e.oldVersion < 1) { open.result.createObjectStore('tracks', { keyPath: 'id', autoIncrement: true }); return; }
    // Testversie bewaarde de audio in het nummer zelf; die verhuist naar een eigen plek.
    open.transaction.objectStore('tracks').openCursor().onsuccess = ({ target: { result: cursor } }) => {
      if (!cursor) return;
      const { blob, ...track } = cursor.value;
      files.put(blob, track.id);
      cursor.update({ kind: 'music', album: '', genre: '', size: blob.size, added: Date.now(), ...track });
      cursor.continue();
    };
  };
  db = await request(open);
  const all = name => request(db.transaction(name).objectStore(name).getAll());
  const [t, p, h, files, keys] = await Promise.all([all('tracks'), all('playlists'), all('plays'), all('files'),
    request(db.transaction('files').objectStore('files').getAllKeys())]);
  t.forEach(x => tracks.set(x.id, x));
  p.forEach(x => playlists.set(x.id, x));
  plays.push(...h);
  // Dit zijn verwijzingen naar bestanden, geen kopieën in het geheugen. Zo start het volgende nummer ook met vergrendeld scherm meteen.
  keys.forEach((key, i) => String(key).startsWith('art:') ? artUrls.set(key, URL.createObjectURL(files[i])) : blobs.set(key, files[i]));
}

export const known = track => tracks.get(track.id) ?? track;
export const saveTrack = track => write(['tracks'], s => s.put(track));

export async function keep(track) {
  if (tracks.has(track.id)) return tracks.get(track.id);
  track.added = Date.now();
  tracks.set(track.id, track);
  await saveTrack(track);
  return track;
}

export async function addPlay(play) {
  plays.push(play);
  await write(['plays'], s => s.add(play));
}

export async function clearPlays() {
  await write(['plays'], s => s.clear());
  plays.length = 0;
}

export const artUrl = item => artUrls.get(item.art) ?? item.cover ?? '';
// Archive.org laat het uitlezen van een hoes (voor kleur en offline bewaren) alleen toe via /cors/.
export const readableArt = item => artUrl(item).replace(/^https:\/\/archive\.org\/services\/img\/(.+)$/, 'https://archive.org/cors/$1/__ia_thumb.jpg');

async function saveArt(key, blob) {
  // Verkleinen: hoezen van enkele MB per album maken de app traag.
  const image = await createImageBitmap(blob);
  const scale = Math.min(1, 600 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const small = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.85));
  await write(['files'], s => s.put(small, key));
  if (artUrls.has(key)) URL.revokeObjectURL(artUrls.get(key));
  artUrls.set(key, URL.createObjectURL(small));
}

const measure = blob => new Promise(ok => {
  const probe = new Audio(), url = URL.createObjectURL(blob);
  const done = duration => { clearTimeout(timer); URL.revokeObjectURL(url); ok(Number.isFinite(duration) ? duration : 0); };
  const timer = setTimeout(done, 4000, 0);
  probe.preload = 'metadata';
  probe.onloadedmetadata = () => done(probe.duration);
  probe.onerror = () => done(0);
  probe.src = url;
});

const base = name => name.replace(/\.[^.]+$/, '').toLowerCase();

export async function importFiles(files, progress) {
  const errors = [], lyrics = files.filter(f => /\.lrc$/i.test(f.name));
  let added = 0;
  navigator.storage?.persist?.();
  for (const f of files.filter(f => !lyrics.includes(f))) {
    progress(`Bezig met ${f.name}…`);
    if ([...tracks.values()].some(t => t.file === f.name && t.size === f.size)) { errors.push(`${f.name}: staat er al in`); continue; }
    try {
      const buffer = await f.arrayBuffer();
      const { art, genre, ...tags } = readTags(buffer);
      const blob = new Blob([buffer], { type: f.type });
      const track = { kind: 'music', album: '', ...parseName(f.name), ...tags, genre: genreOf(genre) || genre || '',
        file: f.name, size: f.size, added: Date.now(), duration: await measure(blob) };
      if (track.album) track.albumId = `local:${track.album}`;
      if (art) {
        const key = `art:${track.albumId ?? `${f.name}:${f.size}`}`;
        // Zonder hoes blijft het nummer gewoon bruikbaar.
        try { if (!artUrls.has(key)) await saveArt(key, art); track.art = key; } catch { }
      }
      // Nummer en audio samen, zodat er nooit een half geïmporteerd nummer overblijft.
      track.id = await write(['tracks', 'files'], (t, s) => {
        const r = t.add(track);
        r.addEventListener('success', () => s.put(blob, r.result));
        return r;
      });
      tracks.set(track.id, track);
      // Opnieuw uit de opslag lezen, zodat de audio niet in het geheugen blijft staan.
      blobs.set(track.id, await request(db.transaction('files').objectStore('files').get(track.id)));
      added++;
    } catch (e) {
      errors.push(`${f.name}: ${reason(e)}`);
    }
  }
  for (const f of lyrics) {
    const track = [...tracks.values()].find(t => t.file && base(t.file) === base(f.name));
    if (!track) { errors.push(`${f.name}: geen nummer met dezelfde bestandsnaam`); continue; }
    track.lyrics = await f.text();
    await saveTrack(track);
    added++;
  }
  return { added, errors };
}

export const reason = e => e?.name === 'QuotaExceededError' ? 'de opslag is vol' : e?.message || 'opslaan is mislukt';
export const lyricsOf = track => track.lyrics ? parseLyrics(track.lyrics) : null;

export async function storeDownload(track, blob) {
  const key = `art:${track.albumId}`;
  // De hoes ook offline bewaren; lukt dat niet, dan is het nummer zelf nog steeds bruikbaar.
  try {
    if (!artUrls.has(key)) await saveArt(key, await (await fetch(readableArt(track))).blob());
    track.art = key;
  } catch { }
  await saveTrack(track);
  await write(['files'], s => s.put(blob, track.id));
  blobs.set(track.id, await request(db.transaction('files').objectStore('files').get(track.id)));
}

export async function removeFile(track) {
  await write(['files'], s => s.delete(track.id));
  blobs.delete(track.id);
}

export async function removeTrack(track) {
  const changed = [...playlists.values()].filter(p => p.items.includes(track.id));
  await write(['tracks', 'files', 'playlists'], (t, f, p) => {
    t.delete(track.id);
    f.delete(track.id);
    changed.forEach(x => p.put({ ...x, items: x.items.filter(id => id !== track.id) }));
  });
  changed.forEach(x => { x.items = x.items.filter(id => id !== track.id); });
  tracks.delete(track.id);
  blobs.delete(track.id);
}

export async function savePlaylist(playlist, image) {
  if (!playlist.id) playlist.id = await write(['playlists'], s => s.add(playlist));
  if (image) {
    playlist.art = `art:playlist:${playlist.id}`;
    await saveArt(playlist.art, image);
  }
  await write(['playlists'], s => s.put(playlist));
  playlists.set(playlist.id, playlist);
  return playlist;
}

export async function removePlaylist(playlist) {
  await write(['playlists', 'files'], (p, f) => { p.delete(playlist.id); f.delete(`art:playlist:${playlist.id}`); });
  playlists.delete(playlist.id);
}
