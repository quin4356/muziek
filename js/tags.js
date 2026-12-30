// Leest titel, artiest, album, hoes en songtekst uit MP3 (ID3v2), M4A en FLAC.

const ID3_GENRES = { 2: 'Country', 3: 'Dance', 7: 'Hip-Hop', 8: 'Jazz', 9: 'Metal', 13: 'Pop', 14: 'R&B', 15: 'Rap', 17: 'Rock', 20: 'Indie', 32: 'Classical', 52: 'Electronic' };
const latin = bytes => new TextDecoder('windows-1252').decode(bytes);
const utf8 = bytes => new TextDecoder().decode(bytes);
const picture = (bytes, type) => bytes.length ? new Blob([bytes], { type: type?.includes('/') ? type : 'image/jpeg' }) : undefined;

export function readTags(buffer) {
  const b = new Uint8Array(buffer);
  try {
    const magic = latin(b.subarray(0, 4));
    const tags = magic.startsWith('ID3') ? id3(b) : magic === 'fLaC' ? flac(b) : latin(b.subarray(4, 8)) === 'ftyp' ? mp4(b) : {};
    for (const key of Object.keys(tags)) if (typeof tags[key] === 'string' && !(tags[key] = tags[key].replace(/\0+$/, '').trim())) delete tags[key];
    return tags;
  } catch {
    return {}; // Beschadigde tags: de bestandsnaam wordt gebruikt.
  }
}

function id3(b) {
  const u32 = p => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  const safe = p => (b[p] << 21) | (b[p + 1] << 14) | (b[p + 2] << 7) | b[p + 3];
  const resync = a => a.filter((x, i) => !(x === 0 && a[i - 1] === 0xff));
  const version = b[3], flags = b[5];
  let end = Math.min(b.length, 10 + safe(6)), p = 10;
  if (flags & 0x80 && version < 4) {
    b = resync(b.slice(0, end));
    end = b.length;
  }
  if (flags & 0x40 && version > 2) p += version === 4 ? safe(p) : 4 + u32(p);

  const tags = {}, old = version === 2, head = old ? 6 : 10;
  while (p + head < end && b[p]) {
    const id = latin(b.subarray(p, p + (old ? 3 : 4)));
    const size = old ? (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5] : version === 4 ? safe(p + 4) : u32(p + 4);
    let data = b.subarray(p + head, Math.min(end, p + head + size));
    if (version === 4) {
      if (b[p + 9] & 1) data = data.subarray(4);
      if (b[p + 9] & 2) data = resync(data);
    }
    p += head + size;
    const enc = data[0];
    const text = d => enc === 0 ? latin(d) : enc === 3 ? utf8(d)
      : new TextDecoder(enc === 2 || (d[0] === 0xfe && d[1] === 0xff) ? 'utf-16be' : 'utf-16le').decode(d);
    // Einde van een tekst: één nulbyte, of twee op een even positie bij UTF-16.
    const stop = from => {
      const wide = enc === 1 || enc === 2;
      for (let i = from; i < data.length; i += wide ? 2 : 1) if (!data[i] && (!wide || !data[i + 1])) return [i, i + (wide ? 2 : 1)];
      return [data.length, data.length];
    };
    const value = () => text(data.subarray(1)).split('\0')[0];
    switch (id) {
      case 'TIT2': case 'TT2': tags.title = value(); break;
      case 'TPE1': case 'TP1': tags.artist = value(); break;
      case 'TALB': case 'TAL': tags.album = value(); break;
      case 'TYER': case 'TDRC': case 'TYE': tags.year = value().slice(0, 4); break;
      case 'TRCK': case 'TRK': tags.no = parseInt(value()) || 0; break;
      case 'TCON': case 'TCO': tags.genre = value().replace(/^\(?(\d+)\)?/, (_, n) => ID3_GENRES[n] ?? ''); break;
      case 'USLT': case 'ULT': tags.lyrics = text(data.subarray(stop(4)[1])); break;
      case 'APIC': {
        let i = 1;
        while (data[i]) i++;
        tags.art = picture(data.slice(stop(i + 2)[1]), latin(data.subarray(1, i)));
        break;
      }
      case 'PIC': tags.art = picture(data.slice(stop(5)[1]), `image/${latin(data.subarray(1, 4)).toLowerCase().replace('jpg', 'jpeg')}`); break;
    }
  }
  return tags;
}

function mp4(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), tags = {};
  const walk = (p, end, visit) => {
    while (p + 8 <= end) {
      let size = view.getUint32(p), head = 8;
      if (size === 1) { size = Number(view.getBigUint64(p + 8)); head = 16; }
      if (size === 0) size = end - p;
      if (size < head) return;
      visit(latin(b.subarray(p + 4, p + 8)), p + head, Math.min(end, p + size));
      p += size;
    }
  };
  const names = { '©nam': 'title', '©ART': 'artist', '©alb': 'album', '©gen': 'genre', '©day': 'year', '©lyr': 'lyrics' };
  const visit = (type, from, to) => {
    if (type === 'moov' || type === 'udta') walk(from, to, visit);
    else if (type === 'meta') walk(from + 4, to, visit);
    else if (type === 'ilst') walk(from, to, (key, itemFrom, itemTo) => walk(itemFrom, itemTo, (kind, f, t) => {
      if (kind !== 'data') return;
      const value = b.slice(f + 8, t);
      if (names[key]) tags[names[key]] ??= utf8(value);
      else if (key === 'trkn') tags.no = value[3];
      else if (key === 'covr') tags.art ??= picture(value, view.getUint32(f) === 14 ? 'image/png' : 'image/jpeg');
    }));
  };
  walk(0, b.length, visit);
  if (tags.year) tags.year = tags.year.slice(0, 4);
  return tags;
}

function flac(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), tags = {};
  const names = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', GENRE: 'genre', DATE: 'year', LYRICS: 'lyrics', TRACKNUMBER: 'no' };
  for (let p = 4, last = false; !last && p + 4 < b.length;) {
    last = b[p] > 127;
    const type = b[p] & 127, size = view.getUint32(p) & 0xffffff;
    let q = p + 4;
    if (type === 4) {
      q += 4 + view.getUint32(q, true);
      const count = view.getUint32(q, true);
      q += 4;
      for (let i = 0; i < count; i++) {
        const length = view.getUint32(q, true), text = utf8(b.subarray(q + 4, q + 4 + length)), at = text.indexOf('=');
        const key = names[text.slice(0, at).toUpperCase()];
        if (key) tags[key] ??= text.slice(at + 1);
        q += 4 + length;
      }
    } else if (type === 6) {
      const mime = view.getUint32(q + 4);
      const type = latin(b.subarray(q + 8, q + 8 + mime));
      q += 8 + mime;
      q += 4 + view.getUint32(q) + 16;
      tags.art ??= picture(b.slice(q + 4, q + 4 + view.getUint32(q)), type);
    }
    p += 4 + size;
  }
  if (tags.no) tags.no = parseInt(tags.no) || 0;
  if (tags.year) tags.year = tags.year.slice(0, 4);
  return tags;
}
