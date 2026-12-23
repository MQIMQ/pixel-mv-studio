// audio.mjs — 音视频探测 · 从视频/音频提取片段 · 淡入淡出 · 响度标准化 + 真峰值限幅 · 鼓点 / 能量分析
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './encoder.mjs';

const SR = 48000;
const ff = (args, opt = {}) => spawnSync(findFfmpeg(), ['-hide_banner', '-nostdin', ...args], { maxBuffer: 1 << 30, windowsHide: true, ...opt });
const must = (r, what) => { if (r.status !== 0) throw new Error(`${what}失败：${String(r.stderr || r.error?.message).trim().split('\n').slice(-3).join(' | ')}`); return r; };

// { duration, audio:bool, video:{ w, h, fps, codec }|null } — 只依赖 ffmpeg，不需要 ffprobe
export function probeMedia(file) {
  if (!fs.existsSync(file)) throw new Error(`文件不存在：${file}`);
  const s = ff(['-i', file], { encoding: 'utf8' }).stderr, d = s.match(/Duration: (\d+):(\d+):([\d.]+)/), v = s.match(/Stream #.*Video: (\w+)(?!.*attached pic).*?, (\d{2,5})x(\d{2,5})/);
  return { duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, audio: /Stream #.*Audio:/.test(s), video: v ? { codec: v[1], w: +v[2], h: +v[3], fps: +(s.match(/([\d.]+) fps/)?.[1] || 0) } : null, audioCodec: s.match(/Audio: (\w+)/)?.[1] || null };
}
export function loudness(file) {
  const s = ff(['-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr, sum = s.slice(s.lastIndexOf('Summary:'));
  const num = (re) => { const v = parseFloat(sum.match(re)?.[1]); return Number.isFinite(v) ? v : -70; };
  return { I: num(/I:\s+(\S+) LUFS/), TP: num(/Peak:\s+(\S+) dBFS/) };
}
export function readPcm(file, { start = 0, dur = null, sr = SR, ch = 2, af = null } = {}) {
  const r = must(ff(['-loglevel', 'error', '-ss', start.toFixed(3), ...(dur ? ['-t', dur.toFixed(3)] : []), '-i', file, '-map', '0:a:0', '-vn', ...(af ? ['-af', af] : []), '-ac', String(ch), '-ar', String(sr), '-f', 'f32le', 'pipe:1']), '提取音频');
  const u = new Uint8Array(r.stdout); return new Float32Array(u.buffer, 0, u.byteLength >> 2);
}
export function writeWav(file, x, { sr = SR, ch = 2 } = {}) {
  const n = x.length, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * ch * 2, 28); b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, b);
}

// ---- 4× oversampled true-peak look-ahead limiter (stereo interleaved) ----
const TAPS = 16, KERN = [1, 2, 3].map((p) => Array.from({ length: 2 * TAPS }, (_, j) => { const x = j - TAPS + 1 - p / 4; return (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / TAPS)); }));
export function limitTruePeak(x, gainDb, ceilDb, relMs = 8) {
  const N = x.length >> 1, G = 10 ** (gainDb / 20), ceil = 10 ** (ceilDb / 20), y = Float32Array.from(x, (v) => v * G), L = 48, req = new Float32Array(N), gm = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let m = Math.max(Math.abs(y[2 * i]), Math.abs(y[2 * i + 1]));
    if (m > ceil * 0.5) for (let c = 0; c < 2; c++) for (const k of KERN) { let s = 0; for (let j = 0; j < k.length; j++) { const n = i + j - TAPS + 1; if (n >= 0 && n < N) s += y[2 * n + c] * k[j]; } m = Math.max(m, Math.abs(s)); }
    req[i] = Math.min(1, ceil / Math.max(1e-9, m));
  }
  const dq = []; let h = 0;
  for (let i = 0; i < N + L; i++) { if (i < N) { while (dq.length > h && req[dq[dq.length - 1]] >= req[i]) dq.pop(); dq.push(i); } const c = i - L; if (c < 0) continue; while (dq[h] < c - L) h++; gm[c] = req[dq[h]]; }
  const pre = new Float64Array(N + 1); for (let i = 0; i < N; i++) pre[i + 1] = pre[i] + gm[i];
  const rel = 1 - Math.exp(-1 / ((relMs / 1000) * SR)); let cur = 1;
  for (let i = 0; i < N; i++) { const a = Math.max(0, i - 24), b = Math.min(N, i + 25), g = Math.min(gm[i], (pre[b] - pre[a]) / (b - a)); cur = Math.min(g, cur + (1 - cur) * rel); y[2 * i] *= cur; y[2 * i + 1] *= cur; }
  return y;
}
// 视频或音频 → 48k 立体声 WAV：精准截取 + 淡入淡出 + 响度标准化（默认 ≈ -9 LUFS，真峰值 ≤ -1 dBTP）
export function extractClip({ input, start = 0, dur, out, fadeIn = 0.04, fadeOut = 0.45, targetI = -9, maxTP = -1, normalize = true }) {
  const N = Math.round(dur * SR), src = readPcm(input, { start, dur }), buf = new Float32Array(N * 2); buf.set(src.subarray(0, N * 2));
  for (let i = 0; i < N; i++) { const t = i / SR, g = Math.min(1, fadeIn ? t / fadeIn : 1) * (fadeOut && t > dur - fadeOut ? Math.cos(((t - dur + fadeOut) / fadeOut) * (Math.PI / 2)) ** 2 : 1); buf[2 * i] *= g; buf[2 * i + 1] *= g; }
  writeWav(out, buf); const source = loudness(out); let res = source;
  if (normalize && source.I > -50) {
    let gain = Math.min(14, targetI - source.I), ceil = maxTP - 0.5;
    for (let it = 0; it < 6; it++) { writeWav(out, limitTruePeak(buf, gain, ceil)); res = loudness(out); const e = targetI - res.I, over = res.TP > maxTP; if (Math.abs(e) < 0.6 && !over) break; if (over) ceil -= res.TP - maxTP + 0.1; if (Math.abs(e) >= 0.6) gain = Math.min(16, gain + e * 0.85); }
  }
  return { out, dur, source, result: res };
}

// ---- analysis ----
export function envelope(file, hop = 0.02, af = null) { const sr = 16000, x = readPcm(file, { sr, ch: 1, af }), n = Math.round(sr * hop), e = []; for (let i = 0; i + n <= x.length; i += n) { let s = 0; for (let j = 0; j < n; j++) s += x[i + j] ** 2; e.push(Math.sqrt(s / n)); } return e; }
// low-band onset peaks → beat times in seconds (drives HUD heart / S.pulse)
export function detectBeats(file) {
  const hop = 0.02, e = envelope(file, hop, 'lowpass=f=160'), fl = e.map((v, i) => Math.max(0, v - (e[i - 1] ?? v)));
  const out = []; for (let i = 2; i < fl.length - 2; i++) { const a = Math.max(0, i - 25), w = fl.slice(a, i + 26), m = w.reduce((p, q) => p + q, 0) / w.length; if (fl[i] > m * 2.2 && fl[i] > 0.004 && fl[i] === Math.max(...fl.slice(Math.max(0, i - 6), i + 7)) && (!out.length || i * hop - out[out.length - 1] > 0.24)) out.push(+(i * hop).toFixed(2)); }
  return out;
}
// voiced regions by band energy (used when no ASR is available) → [[a, b], …]
export function voicedSegments(file, { minGap = 0.32, maxLen = 4 } = {}) {
  const hop = 0.02, e = envelope(file, hop, 'highpass=f=220,lowpass=f=3400'), sorted = [...e].sort((a, b) => a - b), lo = sorted[Math.floor(e.length * 0.1)] || 0, hi = sorted[Math.floor(e.length * 0.9)] || 0, th = lo + (hi - lo) * 0.28;
  const sm = e.map((_, i) => { const w = e.slice(Math.max(0, i - 3), i + 4); return w.reduce((a, b) => a + b, 0) / w.length; }), seg = []; let a = -1, quiet = 0;
  if (hi < 0.002) return [];
  sm.forEach((v, i) => { if (v > th) { if (a < 0) a = i; quiet = 0; } else if (a >= 0 && ++quiet * hop > minGap) { seg.push([a * hop, (i - quiet) * hop]); a = -1; quiet = 0; } }); if (a >= 0) seg.push([a * hop, sm.length * hop]);
  return seg.filter(([x, y]) => y - x > 0.35).flatMap(([x, y]) => { const n = Math.ceil((y - x) / maxLen); return Array.from({ length: n }, (_, i) => [+(x + ((y - x) * i) / n).toFixed(2), +(x + ((y - x) * (i + 1)) / n).toFixed(2)]); });
}
