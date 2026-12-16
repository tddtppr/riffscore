// Library backup: export every take (audio + settings) to one .zip file, and
// import it again, on this device or another one (or after a domain move).
// A minimal "stored" (uncompressed) zip writer/reader: audio is already
// compressed, so deflate would gain nothing.

import { listTakes, getTake, saveTake } from './storage.js';
import { t } from './i18n.js';

const FORMAT = 'riffscore-library';

let CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a zip from [{name, data: Uint8Array}]. */
export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true); cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, size, true); cen.setUint32(24, size, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + size;
  }
  const cenSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

/** Read a stored (uncompressed) zip, as written by zip(). Returns {name: Uint8Array}. */
export function unzip(buf) {
  const bytes = new Uint8Array(buf), view = new DataView(buf);
  let e = bytes.length - 22;
  while (e >= 0 && view.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(t('Not a zip file'));
  const count = view.getUint16(e + 10, true);
  let p = view.getUint32(e + 16, true);
  const dec = new TextDecoder(), out = {};
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error(t('Damaged zip file'));
    const method = view.getUint16(p + 10, true), size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error(t('This zip is compressed; please use a Riff Score library export'));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    out[name] = bytes.subarray(start, start + size);
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

const extFor = (type) => (/mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : /mpeg|mp3/.test(type) ? 'mp3' : 'webm');

/** Export the whole library as a zip Blob. */
export async function exportLibrary() {
  const list = await listTakes();
  const takes = [], files = [];
  for (const t of list) {
    const full = await getTake(t.id);
    if (!full) continue;
    const { audio, melodyAudio, ...meta } = full;
    const file = `audio/${full.id}.${extFor(audio.type)}`;
    const entry = { ...meta, audioFile: file, audioType: audio.type };
    files.push({ name: file, data: new Uint8Array(await audio.arrayBuffer()) });
    if (melodyAudio) { // a melody recorded over a backing track
      entry.melodyFile = `audio/${full.id}-melody.${extFor(melodyAudio.type)}`;
      entry.melodyType = melodyAudio.type;
      files.push({ name: entry.melodyFile, data: new Uint8Array(await melodyAudio.arrayBuffer()) });
    }
    takes.push(entry);
  }
  const index = { format: FORMAT, version: 1, exported: new Date().toISOString(), takes };
  files.unshift({ name: 'library.json', data: new TextEncoder().encode(JSON.stringify(index, null, 2)) });
  return { blob: zip(files), count: takes.length };
}

/**
 * Import a library zip. A take that's already here is replaced only if the
 * imported copy is newer. Returns {added, updated, skipped}.
 */
export async function importLibrary(file) {
  const files = unzip(await file.arrayBuffer());
  if (!files['library.json']) throw new Error(t('No library.json: this isn’t a Riff Score library export'));
  const index = JSON.parse(new TextDecoder().decode(files['library.json']));
  if (index.format !== FORMAT || !Array.isArray(index.takes)) throw new Error(t('Not a Riff Score library export'));
  const res = { added: 0, updated: 0, skipped: 0 };
  for (const t of index.takes) {
    const data = files[t.audioFile];
    if (!t.id || !data) { res.skipped++; continue; }
    const existing = await getTake(t.id);
    if (existing && (existing.updated || 0) >= (t.updated || 0)) { res.skipped++; continue; }
    const { audioFile, audioType, melodyFile, melodyType, ...meta } = t;
    const melody = melodyFile && files[melodyFile];
    await saveTake({
      ...meta,
      audio: new Blob([data], { type: audioType || 'audio/webm' }),
      ...(melody ? { melodyAudio: new Blob([melody], { type: melodyType || 'audio/wav' }) } : {}),
    });
    res[existing ? 'updated' : 'added']++;
  }
  return res;
}
