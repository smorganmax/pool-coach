// Minimal PNG and Y4M writers (no dependencies) for the sample image and the fake-camera smoke test.
import zlib from 'node:zlib';
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePNG(img) {
  const { width: w, height: h, data } = img;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export function encodeY4M(img, frames) {
  const { width: w, height: h, data } = img;
  const Y = Buffer.alloc(w * h), U = Buffer.alloc((w / 2) * (h / 2)), V = Buffer.alloc((w / 2) * (h / 2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; const r = data[o], g = data[o + 1], b = data[o + 2]; Y[y * w + x] = Math.max(0, Math.min(255, 0.257 * r + 0.504 * g + 0.098 * b + 16)); }
  for (let y = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++) { const o = ((y * 2) * w + x * 2) * 4; const r = data[o], g = data[o + 1], b = data[o + 2]; U[y * (w / 2) + x] = Math.max(0, Math.min(255, -0.148 * r - 0.291 * g + 0.439 * b + 128)); V[y * (w / 2) + x] = Math.max(0, Math.min(255, 0.439 * r - 0.368 * g - 0.071 * b + 128)); }
  const parts = [Buffer.from('YUV4MPEG2 W' + w + ' H' + h + ' F30:1 Ip A1:1 C420jpeg\n')];
  for (let f = 0; f < (frames || 30); f++) parts.push(Buffer.from('FRAME\n'), Y, U, V);
  return Buffer.concat(parts);
}

// Multi-frame Y4M (for a fake camera that shows motion). imgs: array of {width,height,data}.
export function encodeY4MFrames(imgs, fps) {
  const { width: w, height: h } = imgs[0];
  const parts = [Buffer.from('YUV4MPEG2 W' + w + ' H' + h + ' F' + (fps || 15) + ':1 Ip A1:1 C420jpeg\n')];
  for (const img of imgs) {
    const data = img.data;
    const Y = Buffer.alloc(w * h), U = Buffer.alloc((w / 2) * (h / 2)), V = Buffer.alloc((w / 2) * (h / 2));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; Y[y * w + x] = Math.max(0, Math.min(255, 0.257 * data[o] + 0.504 * data[o + 1] + 0.098 * data[o + 2] + 16)); }
    for (let y = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++) { const o = ((y * 2) * w + x * 2) * 4; const r = data[o], g = data[o + 1], b = data[o + 2]; U[y * (w / 2) + x] = Math.max(0, Math.min(255, -0.148 * r - 0.291 * g + 0.439 * b + 128)); V[y * (w / 2) + x] = Math.max(0, Math.min(255, 0.439 * r - 0.368 * g - 0.071 * b + 128)); }
    parts.push(Buffer.from('FRAME\n'), Y, U, V);
  }
  return Buffer.concat(parts);
}
