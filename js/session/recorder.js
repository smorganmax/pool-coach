// MediaRecorder wrapper that cuts the camera stream into one clip per shot with no gap:
// at each cut a fresh recorder starts on the same stream before the old one is stopped.
// iPhone Safari records MP4 (H.264); Chrome/Firefox record WebM.
export const MIME_CANDIDATES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

export function pickMime(isSupported) {
  const ok = isSupported || (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported ? function (m) { return MediaRecorder.isTypeSupported(m); } : null);
  if (!ok) return null;
  for (let i = 0; i < MIME_CANDIDATES.length; i++) if (ok(MIME_CANDIDATES[i])) return MIME_CANDIDATES[i];
  return '';
}

export function extFor(mime) { return /mp4/.test(mime || '') ? 'mp4' : 'webm'; }

export class SegmentRecorder {
  constructor(stream, opts) {
    this.stream = stream; this.opts = opts || {};
    this.mime = this.opts.mime !== undefined ? this.opts.mime : pickMime();
    this.t0 = performance.now(); this.cur = null;
  }
  now() { return performance.now() - this.t0; }
  _begin() {
    const o = { videoBitsPerSecond: this.opts.bps || 2500000 };
    if (this.mime) o.mimeType = this.mime;
    const rec = new MediaRecorder(this.stream, o);
    const seg = { rec: rec, chunks: [], start: this.now() };
    rec.ondataavailable = function (e) { if (e.data && e.data.size) seg.chunks.push(e.data); };
    rec.start(1000);
    this.cur = seg;
    return seg;
  }
  start() { if (!this.cur) this._begin(); }
  _finish(seg) {
    const self = this;
    return new Promise(function (res) {
      seg.rec.onstop = function () {
        const type = (seg.rec.mimeType || self.mime || 'video/webm').split(';')[0];
        res({ blob: new Blob(seg.chunks, { type: type }), mime: type, start: seg.start, end: self.now() });
      };
      try { seg.rec.stop(); } catch (e) { res(null); }
    });
  }
  cut() { const old = this.cur; if (!old) return Promise.resolve(null); this._begin(); return this._finish(old); }
  stop() { const old = this.cur; this.cur = null; return old ? this._finish(old) : Promise.resolve(null); }
}
