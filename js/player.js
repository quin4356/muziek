import { addPlay, artUrl, blobs, keep, known, saveTrack, settings, tracks } from './library.js';
import { rank, shuffled, takeNext } from './logic.js';

export const audio = document.getElementById('audio');
export const state = { current: null, context: '', source: [], upcoming: [], manual: [], history: [], shuffle: false, repeat: 'off', sleep: null };

const events = new EventTarget();
export const on = (name, handler) => events.addEventListener(name, e => handler(e.detail));
const emit = (name, detail) => events.dispatchEvent(new CustomEvent(name, { detail }));

export const playable = t => blobs.has(t.id) || (navigator.onLine && !!t.url);
const isLong = t => t.kind !== 'music';

let heard = 0, last = 0, counted = false, failures = 0, savedAt = 0, objectUrl = '';

function persist() {
  const { current, context, source, upcoming, manual, shuffle, repeat } = state;
  // shortcut: hooguit 200 nummers per lijst bewaren, want localStorage is klein.
  const some = list => list.slice(0, 200);
  try { localStorage.setItem('queue', JSON.stringify({ current, context, source: some(source), upcoming: some(upcoming), manual: some(manual), shuffle, repeat, position: audio.currentTime })); } catch { }
}

function log(skipped = false) {
  const t = state.current, duration = t?.duration || audio.duration || 0, s = heard;
  heard = 0;
  if (!t || settings.private || s < 1) return;
  const counts = !counted && (s >= 30 || (duration > 0 && s >= duration / 2));
  if (counts) { t.plays = (t.plays ?? 0) + 1; counted = true; }
  else if (skipped && !counted && !isLong(t)) t.skips = (t.skips ?? 0) + 1;
  t.lastPlayed = Date.now();
  saveTrack(t).catch(() => {});
  if (s >= 5 || counts) addPlay({ at: Date.now(), id: t.id, title: t.title, artist: t.artist, genre: t.genre, kind: t.kind, seconds: Math.round(s), counts }).catch(() => {});
}

function savePosition(finished = false) {
  const t = state.current;
  savedAt = Date.now();
  if (!t) return;
  if (isLong(t)) {
    t.position = finished ? 0 : audio.currentTime;
    if (finished) t.finished = true;
    saveTrack(t).catch(() => {});
  }
  persist();
}

function load(track, { start = true, position } = {}) {
  const t = known(track);
  keep(t).catch(e => emit('error', `Bewaren is mislukt: ${e.message}`));
  state.current = t;
  heard = last = 0;
  counted = false;
  URL.revokeObjectURL(objectUrl);
  objectUrl = blobs.has(t.id) ? URL.createObjectURL(blobs.get(t.id)) : '';
  audio.src = objectUrl || t.url || '';
  audio.playbackRate = audio.defaultPlaybackRate = isLong(t) ? settings.speed : 1;
  const resume = position ?? (isLong(t) ? t.position : 0);
  if (resume) audio.addEventListener('loadedmetadata', () => { audio.currentTime = last = resume; }, { once: true });
  if ('mediaSession' in navigator)
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || '', artwork: [{ src: artUrl(t) || new URL('icon.png', document.baseURI).href, sizes: '512x512' }] });
  emit('track');
  if (start) play();
}

export async function play() {
  if (!state.current) return;
  try { await audio.play(); }
  // Een onbruikbaar bestand komt al binnen via audio.onerror.
  catch (e) { if (!['AbortError', 'NotSupportedError'].includes(e.name)) emit('error', `Afspelen lukt niet: ${e.message}`); }
}
export const pause = () => audio.pause();

export function playList(list, startAt = null, context = '') {
  if (!list.length) return;
  log(true);
  savePosition();
  const at = startAt ? list.findIndex(t => t.id === startAt.id) : -1;
  state.source = [...list];
  state.context = context;
  const order = state.shuffle ? shuffled(list.filter((_, i) => i !== at)) : list.slice(at + 1);
  if (at >= 0) order.unshift(list[at]);
  state.upcoming = order;
  if (state.current) state.history.push(state.current);
  failures = 0;
  const first = at >= 0 ? state.upcoming.shift() : takeNext({ ...state, manual: [], upcoming: order, repeat: 'off' }, playable);
  if (!first || !playable(first)) return emit('error', 'Je bent offline en dit nummer is niet gedownload.');
  load(first);
  persist();
}

export function next(auto = false) {
  if (auto && state.repeat === 'one') { audio.currentTime = last = 0; counted = false; return play(); }
  const current = state.current;
  if (!auto) log(true);
  let t = takeNext(state, playable);
  if (!t && settings.autoplay && current?.kind === 'music') {
    const recent = new Set([current.id, ...state.history.slice(-30).map(x => x.id)]);
    state.upcoming = radio(current).filter(x => !recent.has(x.id)).slice(0, 20);
    if (state.upcoming.length) state.context = 'Vergelijkbare muziek';
    t = takeNext(state, playable);
  }
  if (!t) { audio.pause(); return emit('state'); }
  if (current) state.history.push(current);
  if (!auto) savePosition();
  load(t);
  persist();
}

export function previous() {
  const t = audio.currentTime > 3 ? null : state.history.pop();
  if (!t) { audio.currentTime = last = 0; return; }
  log(true);
  savePosition();
  state.upcoming.unshift(state.current);
  load(t);
  persist();
}

export const radio = seed => rank([...tracks.values()].filter(t => t.kind === 'music' && t.id !== seed.id && playable(t) && (t.artist === seed.artist || !seed.genre || t.genre === seed.genre)), [seed]);

export function toggleShuffle() {
  state.shuffle = !state.shuffle;
  if (state.shuffle) state.upcoming = shuffled(state.upcoming);
  else {
    const at = state.source.findIndex(t => t.id === state.current?.id);
    if (at >= 0) state.upcoming = state.source.slice(at + 1);
  }
  persist();
  emit('state');
}

export function cycleRepeat() {
  state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
  persist();
  emit('state');
}

export const seek = s => { audio.currentTime = last = Math.max(0, Math.min(s, audio.duration || s)); };
export function setSpeed(speed) {
  settings.speed = speed;
  if (state.current && isLong(state.current)) audio.playbackRate = audio.defaultPlaybackRate = speed;
}
// Vergelijkt met de klok in plaats van een timer, want die staat stil als de app op de achtergrond draait.
export const setSleep = minutes => { state.sleep = minutes === 'einde' ? 'einde' : minutes ? Date.now() + minutes * 60000 : null; emit('state'); };
export const queueChanged = () => { persist(); emit('queue'); };

export function stopIf(track) {
  for (const key of ['source', 'upcoming', 'manual', 'history']) state[key] = state[key].filter(t => t.id !== track.id);
  if (state.current?.id === track.id) {
    audio.pause();
    state.current = null;
    audio.removeAttribute('src');
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    emit('track');
  }
  persist();
}

export function restore() {
  let q;
  try { q = JSON.parse(localStorage.getItem('queue')); } catch { }
  if (!q) return;
  const fresh = list => (list ?? []).map(known);
  Object.assign(state, { context: q.context, source: fresh(q.source), upcoming: fresh(q.upcoming), manual: fresh(q.manual), shuffle: q.shuffle, repeat: q.repeat });
  if (q.current && playable(known(q.current))) load(q.current, { start: false, position: q.position });
}

audio.onended = () => {
  log();
  savePosition(true);
  if (state.sleep === 'einde') { state.sleep = null; return emit('state'); }
  next(true);
};
audio.onplay = () => emit('state');
audio.onplaying = () => { failures = 0; };
audio.onpause = () => { savePosition(audio.ended); emit('state'); };
audio.ondurationchange = () => {
  const t = state.current;
  if (t && !t.duration && Number.isFinite(audio.duration)) t.duration = audio.duration;
  emit('time');
};
audio.ontimeupdate = () => {
  const step = audio.currentTime - last;
  if (step > 0 && step < 5) heard += step / audio.playbackRate;
  last = audio.currentTime;
  if (Date.now() - savedAt > 10000) savePosition();
  if (typeof state.sleep === 'number' && Date.now() >= state.sleep) { state.sleep = null; audio.pause(); }
  emit('time');
};
audio.onerror = () => {
  if (!state.current || !audio.getAttribute('src')) return;
  emit('error', `"${state.current.title}" kan niet worden afgespeeld.`);
  // Na drie mislukkingen op rij stoppen, anders loopt de hele wachtrij leeg.
  if (++failures < 3 && (state.manual.length || state.upcoming.length)) next(true);
};
addEventListener('pagehide', () => { log(); savePosition(); });

if ('mediaSession' in navigator) {
  const handle = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch { } };
  handle('play', play);
  handle('pause', pause);
  handle('previoustrack', previous);
  handle('nexttrack', () => next());
  handle('seekto', d => seek(d.seekTime));
}
if (navigator.audioSession) navigator.audioSession.type = 'playback';
