// Pure functies zonder browser-afhankelijkheden; getest in test.mjs.

// tags: zoekwoorden bij Archive.org. words: extra Nederlandse woorden voor een mix op beschrijving.
export const GENRES = [
  { name: 'Pop', color: '#c2407a', tags: ['pop', 'synthpop', 'electropop'], words: ['vrolijk'] },
  { name: 'Rock', color: '#b3382c', tags: ['rock', 'punk', 'postrock'], words: ['gitaar'] },
  { name: 'Hip-hop', color: '#a8561c', tags: ['hip hop', 'hiphop', 'rap'], words: [] },
  { name: 'Dance', color: '#7a3fc0', tags: ['house', 'dance', 'trance', 'techno'], words: ['feest', 'party', 'dansen'] },
  { name: 'Elektronisch', color: '#2f62c9', tags: ['electronic', 'electronica', 'idm', 'electro'], words: ['elektronische'] },
  { name: 'Jazz', color: '#8a6a12', tags: ['jazz', 'swing'], words: [] },
  { name: 'Klassiek', color: '#5b6670', tags: ['classical', 'piano', 'orchestral'], words: ['klassieke', 'pianomuziek'] },
  { name: 'R&B', color: '#94325c', tags: ['rnb', 'soul', 'funk'], words: ['romantiek', 'romantisch', 'liefde'] },
  { name: 'Indie', color: '#2b7d67', tags: ['indie', 'lo fi', 'lofi', 'folk'], words: ['alternatief', 'alternatieve'] },
  { name: 'Metal', color: '#4a4a52', tags: ['metal', 'hardcore'], words: ['hard', 'boos'] },
  { name: 'Latin', color: '#b8492f', tags: ['latin', 'salsa', 'cumbia', 'bossa nova'], words: ['zomer', 'zomers'] },
  { name: 'Chill', color: '#2a7a9c', tags: ['chillout', 'downtempo', 'chill', 'lounge'], words: ['rustig', 'rustige', 'avond', 'regen', 'regenachtige', 'ontspannen', 'zacht', 'zachte'] },
  { name: 'Focus', color: '#3d6b35', tags: ['ambient', 'minimal'], words: ['studeren', 'werken', 'concentratie', 'slaap', 'slapen'] },
  { name: 'Workout', color: '#b32f4a', tags: ['drum and bass', 'dnb', 'breakbeat', 'dubstep'], words: ['sport', 'sporten', 'lopen', 'energiek', 'energieke'] },
  { name: 'Gaming', color: '#5a45b8', tags: ['chiptune', '8bit', '8 bit'], words: ['game', 'games'] },
];

const words = text => ` ${String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

export function genreOf(subjects) {
  const text = [].concat(subjects ?? []).map(words).join('|');
  return GENRES.find(g => [words(g.name), ...g.tags.map(words)].some(tag => text.includes(tag)))?.name ?? '';
}

export function genresIn(description) {
  const text = words(description);
  return GENRES.filter(g => [g.name, ...g.tags, ...g.words].some(w => text.includes(words(w))));
}

export function matches(query, ...fields) {
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every(w => text.includes(w));
}

export function shuffled(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function move(list, from, to) {
  const a = [...list];
  a.splice(to, 0, ...a.splice(from, 1));
  return a;
}

// Sorteert pool op gelijkenis met wat in seeds veel beluisterd en bewaard is.
export function rank(pool, seeds, random = Math.random) {
  const artists = new Map(), genres = new Map();
  for (const s of seeds) {
    const weight = 1 + (s.plays ?? 0) + (s.liked ? 5 : 0) - 2 * (s.skips ?? 0);
    if (weight <= 0) continue;
    if (s.artist) artists.set(s.artist, (artists.get(s.artist) ?? 0) + weight);
    if (s.genre) genres.set(s.genre, (genres.get(s.genre) ?? 0) + weight);
  }
  const share = (map, key) => (map.get(key) ?? 0) / Math.max(1, ...map.values());
  return pool
    .map(t => ({ t, score: 2 * share(artists, t.artist) + 1.5 * share(genres, t.genre) - 0.3 * (t.skips ?? 0) + random() * 0.5 }))
    .sort((a, b) => b.score - a.score)
    .map(x => x.t);
}

export function groupBy(list, key) {
  const groups = new Map();
  for (const item of list) {
    const k = key(item);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return groups;
}

export function stats(plays, from = 0, to = Infinity) {
  const inRange = plays.filter(p => p.at >= from && p.at < to);
  const top = key => [...groupBy(inRange, key)]
    .map(([name, items]) => ({ name, item: items.at(-1), seconds: sum(items, p => p.seconds), count: items.filter(p => p.counts).length }))
    .sort((a, b) => b.seconds - a.seconds);
  const hours = Array(24).fill(0);
  for (const p of inRange) hours[new Date(p.at).getHours()] += p.seconds;
  return {
    seconds: sum(inRange, p => p.seconds),
    tracks: top(p => p.id), artists: top(p => p.artist), genres: top(p => p.genre),
    hours,
  };
}

export const sum = (list, value) => list.reduce((total, item) => total + (value(item) || 0), 0);

export function parseLyrics(text) {
  const synced = [];
  for (const line of text.split(/\r?\n/)) {
    const times = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const words = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of times) synced.push({ time: +m[1] * 60 + +m[2].replace(':', '.'), text: words });
  }
  if (synced.length) return { synced: true, lines: synced.sort((a, b) => a.time - b.time) };
  return { synced: false, lines: text.trim().split(/\r?\n/).map(t => ({ text: t })) };
}

export function parseName(file) {
  const name = file.replace(/\.[^.]+$/, '');
  const i = name.indexOf(' - ');
  return i < 0 ? { title: name, artist: '' } : { artist: name.slice(0, i).trim(), title: name.slice(i + 3).trim() };
}

// Archive.org geeft een lengte als "123.45" of als "2:03".
export const seconds = length => String(length ?? 0).split(':').reduce((total, part) => total * 60 + (+part || 0), 0);

export function clock(s) {
  s = Math.floor(s || 0);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

export function spoken(s) {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} u ${m} min` : `${m} min`;
}

// Wat komt er na het huidige nummer? Past de wachtrij aan en geeft het nummer terug, of null.
export function takeNext(q, playable = () => true) {
  const take = list => { while (list.length) { const t = list.shift(); if (playable(t)) return t; } return null; };
  let next = take(q.manual) ?? take(q.upcoming);
  if (!next && q.repeat === 'all') {
    q.upcoming = q.shuffle ? shuffled(q.source) : [...q.source];
    next = take(q.upcoming);
  }
  return next;
}
