// Online bronnen die streamen en downloaden toestaan: Archive.org (vrije muziek, LibriVox) en Apples podcastcatalogus.
import { blobs, keep, known, reason, settings, storeDownload } from './library.js';
import { genreOf, seconds } from './logic.js';

const cache = new Map();

async function json(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 600000) return hit.data;
  let response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error(navigator.onLine ? 'De online catalogus reageert niet. Probeer het zo opnieuw.' : 'Je bent offline.'); }
  if (!response.ok) throw new Error(`De online catalogus geeft een fout (${response.status}).`);
  const data = await response.json();
  cache.set(url, { at: Date.now(), data });
  return data;
}

const first = value => String([].concat(value ?? '')[0]);
const plain = html => new DOMParser().parseFromString([].concat(html ?? '').join('\n'), 'text/html').body.textContent.trim();
const secure = url => String(url ?? '').replace(/^http:/, 'https:');

async function archive(filter, rows, page = 1) {
  const q = new URLSearchParams({ q: filter, rows, page, output: 'json' });
  for (const field of ['identifier', 'title', 'creator', 'subject', 'year']) q.append('fl[]', field);
  q.append('sort[]', 'downloads desc');
  const { response } = await json(`https://archive.org/advancedsearch.php?${q}`);
  return response.docs.map(d => ({
    id: `ia:${d.identifier}`, title: first(d.title), artist: first(d.creator), year: d.year, genre: genreOf(d.subject),
    cover: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
  }));
}

const clean = text => text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
const field = text => `(title:(${text}) OR creator:(${text}) OR subject:(${text}))`;
const MUSIC = 'collection:netlabels AND mediatype:audio';
const BOOKS = 'collection:librivoxaudio AND mediatype:audio';

export const searchMusic = async (text, rows = 12) => clean(text) ? (await archive(`${MUSIC} AND ${field(clean(text))}`, rows)).map(a => ({ ...a, kind: 'music' })) : [];
export const searchBooks = async (text, rows = 12) => (await archive(clean(text) ? `${BOOKS} AND ${field(clean(text))}` : BOOKS, rows)).map(a => ({ ...a, kind: 'book' }));
export const genreAlbums = async (genre, page = 1, rows = 20) =>
  (await archive(`${MUSIC} AND subject:(${genre.tags.map(t => `"${t}"`).join(' OR ')})`, rows, page)).map(a => ({ ...a, kind: 'music', genre: genre.name }));

export async function album(id) {
  const identifier = id.slice(3);
  const { metadata: m, files } = await json(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
  if (!m || m['access-restricted-item'] === 'true') throw new Error('Dit album is niet (meer) vrij beschikbaar.');
  const kind = [].concat(m.collection).includes('librivoxaudio') ? 'book' : 'music';
  const cover = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
  const info = { id, kind, title: first(m.title), artist: first(m.creator), year: m.year ?? m.date?.slice(0, 4), genre: genreOf(m.subject), cover,
    description: plain(m.description), license: secure(m.licenseurl), link: `https://archive.org/details/${encodeURIComponent(identifier)}` };

  // Eén nummer bestaat vaak in meerdere kwaliteiten; het originele bestand bepaalt wat bij elkaar hoort.
  const versions = new Map();
  for (const f of files) {
    if (!/\.mp3$/i.test(f.name) || f.private === 'true') continue;
    const key = (f.source === 'derivative' && f.original || f.name).replace(/\.[^.]+$/, '').replace(/_(64|128)kb$/, '');
    versions.set(key, [...versions.get(key) ?? [], f]);
  }
  info.tracks = [...versions].map(([key, options]) => {
    options.sort((a, b) => a.size - b.size);
    const f = settings.quality === 'laag' ? options[0] : options.at(-1);
    const tagged = options.find(o => o.title) ?? f;
    return known({
      id: `ia:${identifier}/${key}`, kind, title: tagged.title || key.split('/').at(-1), artist: kind === 'book' ? info.artist : first(tagged.artist || tagged.creator || info.artist),
      album: info.title, albumId: id, genre: info.genre, year: info.year, no: parseInt(tagged.track) || 0, duration: seconds(f.length), size: +f.size,
      cover, link: info.link, url: `https://archive.org/download/${encodeURIComponent(identifier)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
    });
  }).sort((a, b) => a.no - b.no || String(a.id).localeCompare(b.id, undefined, { numeric: true }));
  return info;
}

const podcastOf = r => ({ id: `pod:${r.collectionId}`, kind: 'podcast', title: r.collectionName, artist: r.artistName, genre: r.primaryGenreName, cover: secure(r.artworkUrl600), link: r.collectionViewUrl });

export async function searchPodcasts(text, limit = 12) {
  const q = new URLSearchParams({ media: 'podcast', term: text, limit, country: 'BE' });
  return (await json(`https://itunes.apple.com/search?${q}`)).results.map(podcastOf);
}

export async function podcast(id) {
  const { results } = await json(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id.slice(4))}&entity=podcastEpisode&limit=100&country=BE`);
  const show = results.find(r => r.kind === 'podcast');
  if (!show) throw new Error('Deze podcast is niet gevonden.');
  const info = podcastOf(show);
  info.tracks = results.filter(r => r.kind === 'podcast-episode' && r.episodeUrl && r.episodeContentType !== 'video').map(r => known({
    id: `ep:${r.trackId}`, kind: 'podcast', title: r.trackName, artist: info.title, album: info.title, albumId: id, genre: info.genre,
    duration: (r.trackTimeMillis ?? 0) / 1000, date: r.releaseDate, description: plain(r.description), cover: info.cover, link: r.trackViewUrl, url: secure(r.episodeUrl),
  }));
  return info;
}

// Downloads lopen één voor één, zodat een heel album het geheugen niet vult.
export const downloads = new Map(); // id -> percentage
let chain = Promise.resolve();

export function download(track, changed) {
  if (blobs.has(track.id) || downloads.has(track.id) || !track.url) return chain;
  downloads.set(track.id, 0);
  changed(track);
  return chain = chain.then(async () => {
    let error;
    try {
      const response = await fetch(track.url);
      if (!response.ok) throw new Error(`fout ${response.status}`);
      const total = +response.headers.get('content-length') || track.size || 0;
      const reader = response.body.getReader(), parts = [];
      let loaded = 0;
      for (let r; !(r = await reader.read()).done;) {
        parts.push(r.value);
        loaded += r.value.length;
        const percent = total ? Math.min(99, Math.floor(loaded / total * 100)) : 0;
        if (percent !== downloads.get(track.id)) { downloads.set(track.id, percent); changed(track); }
      }
      navigator.storage?.persist?.();
      track.size = loaded;
      await storeDownload(await keep(track), new Blob(parts, { type: response.headers.get('content-type')?.startsWith('audio/') ? response.headers.get('content-type') : 'audio/mpeg' }));
    } catch (e) {
      // Een TypeError van fetch: geen verbinding, of de aanbieder staat alleen streamen toe.
      error = `${track.title}: ${e instanceof TypeError ? (navigator.onLine ? 'downloaden wordt door deze aanbieder niet toegestaan of de verbinding viel weg' : 'je bent offline') : reason(e)}`;
    }
    downloads.delete(track.id);
    changed(track, error);
  });
}
