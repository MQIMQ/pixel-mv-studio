// core.js — 像素 MV 引擎内核：确定性软件光栅（不启动浏览器）
//  · 原生像素层（4:3 = 360×270 / 16:9 = 480×270 / 9:16 = 270×480）→ 4× 整数无损放大
//  · 颜色为小端 RGBA Uint32 (A<<24|B<<16|G<<8|R)，帧缓冲字节天然就是 FFmpeg rgba 顺序
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------- 画幅 ----------
// horizon = 天际/海平线 y，floor = 地面起始 y，feet = 默认人物脚底 y（恰好在歌词框上方），均为原生像素
export const FORMATS = {
  '4:3': { key: '4:3', W: 360, H: 270, horizon: 150, floor: 178, feet: 209, pillY: 4, pillL: 112, pillR: 140, dialog: { x: 10, y: 218, w: 340, h: 46 } },
  '16:9': { key: '16:9', W: 480, H: 270, horizon: 150, floor: 178, feet: 209, pillY: 4, pillL: 118, pillR: 149, dialog: { x: 34, y: 219, w: 412, h: 45 } },
  // 竖屏：顶栏下移、歌词框上移，避开短视频 App 的状态栏与底部文案区
  '9:16': { key: '9:16', W: 270, H: 480, horizon: 262, floor: 298, feet: 341, pillY: 24, pillL: 104, pillR: 126, dialog: { x: 10, y: 352, w: 250, h: 52 } },
  // 仅用于竖版封面
  '3:4': { key: '3:4', W: 270, H: 360, horizon: 232, floor: 262, feet: 338, pillY: 6, pillL: 104, pillR: 126, dialog: { x: 10, y: 304, w: 250, h: 46 } },
};
export function getFormat(f = '4:3') {
  const F = FORMATS[f];
  if (!F) throw new Error(`未知画幅 ${f}，可选：'4:3' | '16:9' | '9:16'`);
  return F;
}
// dot-grid strength per integer scale
export const DOT_GRID = { 1: 0, 2: 0.035, 3: 0.055, 4: 0.08, 5: 0.09, 6: 0.1 };

// ---------- hashing / math ----------
export function hash(a, b = 0, c = 0) {
  let h = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 1442695041;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, k) => a + (b - a) * k;
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const ease = {
  inOut: (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2),
  out: (k) => 1 - (1 - k) * (1 - k),
  out3: (k) => 1 - Math.pow(1 - k, 3),
  in2: (k) => k * k,
  in3: (k) => k * k * k,
  inOut3: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  back: (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); },
};
export function spring(t, hits, w = 14, z = 0.22) {
  let v = 0;
  for (const h of hits) {
    const d = t - h.t; if (d < 0 || d > 4) continue;
    v += h.a * Math.exp(-z * w * d) * Math.sin(w * Math.sqrt(1 - z * z) * d);
  }
  return v;
}
export function pulse(t, beats, decay = 7) {
  let v = 0;
  for (const b of beats || []) { const d = t - b; if (d >= 0 && d < 1.5) v = Math.max(v, Math.exp(-d * decay)); }
  return v;
}

// ---------- colour ----------
const cache = new Map();
// 颜色统一入口：'#rrggbb' / '#rgb' 字符串或已打包的 Uint32 都可以；写错会直接报错，不会静默画成黑块
export function C(hex, a = 255) {
  if (typeof hex === 'number') return a === 255 ? hex : ((hex & 0xffffff) | ((a & 255) << 24)) >>> 0;
  if (hex === null) return 0;                                   // null = 不画
  const key = hex + a; let v = cache.get(key);
  if (v === undefined) {
    if (typeof hex !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) throw new Error(`颜色必须是 '#rrggbb' 或 C('#rrggbb')，当前为 ${JSON.stringify(hex)}`);
    const n = parseInt(hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1), 16);
    v = (((a & 255) << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | ((n >> 16) & 255)) >>> 0;
    cache.set(key, v);
  }
  return v;
}
export const R = (c) => c & 255, G = (c) => (c >>> 8) & 255, B = (c) => (c >>> 16) & 255, A = (c) => c >>> 24;
const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
export const pack = (r, g, b, a = 255) => (((a & 255) << 24) | (cl(b) << 16) | (cl(g) << 8) | cl(r)) >>> 0;
export function mixc(a, b, k) { a = C(a); b = C(b); return pack(R(a) + (R(b) - R(a)) * k, G(a) + (G(b) - G(a)) * k, B(a) + (B(b) - B(a)) * k); }
export const hex = (c) => (typeof c === 'string' ? c : '#' + [R(c), G(c), B(c)].map((v) => v.toString(16).padStart(2, '0')).join(''));

// ---------- Bayer 4x4 ----------
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x, y) => (B4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
export const dpick = (a, b, k, x, y) => (k > bayer(x, y) ? b : a);

// ---------- framebuffer ----------
export class FB {
  constructor(w, h) { this.w = w; this.h = h; this.u32 = new Uint32Array(w * h); this.u8 = new Uint8ClampedArray(this.u32.buffer); }
  clear(c) { this.u32.fill(C(c)); }
  put(x, y, c) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.u32[y * this.w + x] = C(c); }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.u32[y * this.w + x] : 0; }
  blend(i, c, a) {
    if (a >= 1) { this.u32[i] = c; return; }
    const d = this.u32[i];
    this.u32[i] = pack(R(d) + (R(c) - R(d)) * a, G(d) + (G(c) - G(d)) * a, B(d) + (B(c) - B(d)) * a);
  }
  add(i, c, k) { const d = this.u32[i]; this.u32[i] = pack(R(d) + R(c) * k, G(d) + G(c) * k, B(d) + B(c) * k); }
  mul(i, k) { const d = this.u32[i]; this.u32[i] = pack(R(d) * k, G(d) * k, B(d) * k); }
}
// transparent overlay layer: proper "over" compositing keeps HUD alpha for the post-camera composite
export class LayerFB extends FB {
  clear() { this.u32.fill(0); }
  blend(i, c, a) {
    const d = this.u32[i], da = A(d) / 255;
    const oa = a + da * (1 - a);
    if (oa <= 0) return;
    const k = a / oa;
    this.u32[i] = pack(R(d) + (R(c) - R(d)) * k, G(d) + (G(c) - G(d)) * k, B(d) + (B(c) - B(d)) * k, Math.round(oa * 255));
  }
  add(i, c, k) { const d = this.u32[i]; this.u32[i] = pack(R(d) + R(c) * k, G(d) + G(c) * k, B(d) + B(c) * k, Math.max(A(d), Math.round(k * 255))); }
}

// 文字栅格化由 fonts.js 注册（core.js 本身不依赖 canvas，歌词脚本可单独运行）
let textRaster = null;
export const setTextRaster = (fn) => { textRaster = fn; };

// ---------- painter: world-space drawing through an affine matrix ----------
export class Painter {
  constructor(fb) { this.fb = fb; this.m = [1, 0, 0, 1, 0, 0]; this.stack = []; this.clip = null; this.fg = 0; }   // fg = 已画的前景物件数（自检用）
  save() { this.stack.push([this.m.slice(), this.clip]); }
  restore() { [this.m, this.clip] = this.stack.pop(); }
  setM(m) { this.m = m.slice(); }
  translate(x, y) { this.transform([1, 0, 0, 1, x, y]); }
  transform(t) { const m = this.m; this.m = [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]]; }
  get zoom() { return Math.hypot(this.m[0], this.m[1]); }
  tx(x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  inv() { const [a, b, c, d, e, f] = this.m, det = a * d - b * c; return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]; }

  // 裁剪：只在世界坐标矩形内绘制。p.clipRect(x, y, w, h, (q) => { … })
  clipRect(x, y, w, h, fn) {
    const [a, b, c, d, e, f] = this.inv(), old = this.clip, E = 1e-6;
    this.save();
    this.clip = (X, Y) => { const px = X + 0.5, py = Y + 0.5, u = a * px + c * py + e, v = b * px + d * py + f; return u >= x - E && u < x + w - E && v >= y - E && v < y + h - E && (!old || old(X, Y)); };
    try { return fn(this); } finally { this.restore(); }
  }
  // 场景文字（拱门 / 牌匾 / 纸面）：栅格化进原生像素层，随镜头缩放、被遮挡、参与转场，自动遵守 p.clip
  //   opts { size=12, color, stroke=null, align:'center'|'left'|'right', valign:'middle'|'top'|'bottom', alpha, bold=true, glow }；\n 换行
  text(str, x, y, { size = 12, color = '#fff6d8', stroke = null, align = 'center', valign = 'middle', alpha = 1, bold = true, glow: gl = null, lineHeight = 1.25 } = {}) {
    if (!textRaster) throw new Error('p.text 需要从引擎入口 engine/index.js 导入');
    const rows = String(str).split('\n'), lh = size * lineHeight, y0 = y - (valign === 'middle' ? ((rows.length - 1) * lh) / 2 : valign === 'bottom' ? (rows.length - 1) * lh + size / 2 : -size / 2);
    if (gl) glowW(this, x, y, size * 1.8, gl, 0.4);
    rows.forEach((s, i) => { if (s.trim()) this.sprite(textRaster(s, { size, color, stroke, align, bold }), Math.round(x), Math.round(y0 + i * lh), { alpha }); });
  }

  polyS(pts, col, alpha = 1) {
    if (typeof col !== 'function' && !(col = C(col))) return;
    const fb = this.fb, W = fb.w, H = fb.h;
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
    const fn = typeof col === 'function', n = pts.length, xs = [];
    const clp = this.clip;
    for (let y = ya; y <= yb; y++) {
      const yc = y + 0.5; xs.length = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = xa; x <= xb; x++) {
          if (clp && !clp(x, y)) continue;
          let c = fn ? col(x, y) : col;
          if (!c) continue; if (typeof c === 'string') c = C(c);
          fb.blend(y * W + x, c, alpha);
        }
      }
    }
  }
  poly(pts, col, alpha = 1) { this.polyS(pts.map((p) => this.tx(p[0], p[1])), col, alpha); }
  rect(x, y, w, h, col, alpha = 1) { this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], col, alpha); }
  // single native pixel (world space, rounded) — the "px" primitive
  px(x, y, col, alpha = 1) {
    const [X, Y] = this.tx(x, y), xi = Math.floor(X), yi = Math.floor(Y), fb = this.fb;
    if (xi < 0 || yi < 0 || xi >= fb.w || yi >= fb.h || (this.clip && !this.clip(xi, yi))) return;
    if ((col = C(col))) fb.blend(yi * fb.w + xi, col, alpha);
  }
  // 1px hollow box (UI frames, windows, sign borders)
  outline(x, y, w, h, col, alpha = 1) {
    this.rect(x, y, w, 1, col, alpha); this.rect(x, y + h - 1, w, 1, col, alpha);
    this.rect(x, y + 1, 1, h - 2, col, alpha); this.rect(x + w - 1, y + 1, 1, h - 2, col, alpha);
  }
  face(o, U, V, tex, lu = 1, lv = 1, alpha = 1) {
    const m = this.m;
    const O = this.tx(o[0], o[1]);
    const u = [m[0] * U[0] + m[2] * U[1], m[1] * U[0] + m[3] * U[1]];
    const v = [m[0] * V[0] + m[2] * V[1], m[1] * V[0] + m[3] * V[1]];
    const det = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(det) < 1e-6) return;
    const i00 = v[1] / det, i01 = -v[0] / det, i10 = -u[1] / det, i11 = u[0] / det;
    const pts = [O, [O[0] + u[0], O[1] + u[1]], [O[0] + u[0] + v[0], O[1] + u[1] + v[1]], [O[0] + v[0], O[1] + v[1]]];
    if (typeof tex !== 'function') { this.polyS(pts, tex, alpha); return; }
    this.polyS(pts, (x, y) => {
      const dx = x + 0.5 - O[0], dy = y + 0.5 - O[1];
      const a = clamp(i00 * dx + i01 * dy, 0, 0.99999), b = clamp(i10 * dx + i11 * dy, 0, 0.99999);
      return tex(a * lu, b * lv, x, y);
    }, alpha);
  }
  line(x0, y0, x1, y1, col, alpha = 1, th = 1) {
    const [a, b] = this.tx(x0, y0), [c, d] = this.tx(x1, y1);
    this.lineS(a, b, c, d, col, alpha, th);
  }
  lineS(a, b, c, d, col, alpha = 1, th = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(c - a), Math.abs(d - b))));
    const fb = this.fb; if (!(col = C(col))) return;
    for (let k = 0; k <= n; k++) {
      const x = Math.floor(a + ((c - a) * k) / n), y = Math.floor(b + ((d - b) * k) / n);
      for (let j = 0; j < th; j++) for (let i = 0; i < th; i++) {
        const X = x + i, Y = y + j;
        if (X >= 0 && Y >= 0 && X < fb.w && Y < fb.h && (!this.clip || this.clip(X, Y))) fb.blend(Y * fb.w + X, col, alpha);
      }
    }
  }
  ell(cx, cy, rx, ry, col, alpha = 1, seg = 28) {
    const pts = [];
    for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; pts.push(this.tx(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry)); }
    this.polyS(pts, col, alpha);
  }
  // sprite blit with full affine (inverse nearest sampling). spr: {w,h,ax,ay,d:Uint32Array}
  // 画风铁律：人物只允许 scale = 1（整数平移快速通道），近景请用摄影机整体推拉或专用微距模块
  sprite(spr, wx, wy, { scale = 1, flip = false, alpha = 1, tint = 0, tintK = 0 } = {}) {
    if (!spr) return; tint = C(tint); if (spr.h >= 22 && !spr.deco) this.fg++;
    const m = this.m, fb = this.fb, W = fb.w, H = fb.h;
    const sx = (flip ? -1 : 1) * scale, sy = scale;
    const L = [m[0] * sx, m[1] * sx, m[2] * sy, m[3] * sy];
    const O = this.tx(wx - spr.ax * sx, wy - spr.ay * sy);
    const det = L[0] * L[3] - L[2] * L[1];
    if (Math.abs(det) < 1e-9) return;
    const ox = Math.round(O[0]), oy = Math.round(O[1]);
    if (Math.abs(L[0] - (flip ? -1 : 1)) < 1e-6 && Math.abs(L[3] - 1) < 1e-6 && Math.abs(L[1]) < 1e-6 && Math.abs(L[2]) < 1e-6) {
      for (let py = 0; py < spr.h; py++) {
        const Y = oy + py; if (Y < 0 || Y >= H) continue;
        for (let px = 0; px < spr.w; px++) {
          const X = flip ? ox - 1 - px : ox + px; if (X < 0 || X >= W) continue;
          const c = spr.d[py * spr.w + px]; if (!c) continue;
          if (this.clip && !this.clip(X, Y)) continue;
          fb.blend(Y * W + X, tintK ? mixc(c, tint, tintK) : c, alpha);
        }
      }
      return;
    }
    const corners = [[0, 0], [spr.w, 0], [spr.w, spr.h], [0, spr.h]].map(([px, py]) => [O[0] + L[0] * px + L[2] * py, O[1] + L[1] * px + L[3] * py]);
    const i00 = L[3] / det, i01 = -L[2] / det, i10 = -L[1] / det, i11 = L[0] / det;
    this.polyS(corners, (x, y) => {
      const dx = x + 0.5 - O[0], dy = y + 0.5 - O[1];
      const px = Math.floor(i00 * dx + i01 * dy), py = Math.floor(i10 * dx + i11 * dy);
      if (px < 0 || py < 0 || px >= spr.w || py >= spr.h) return 0;
      const c = spr.d[py * spr.w + px];
      return c && tintK ? mixc(c, tint, tintK) : c;
    }, alpha);
  }
}

// ---------- screen-space dithered light (additive, quantised by Bayer) ----------
export function glow(fb, cx, cy, r, col, strength = 0.5, levels = 5, clip = null) {
  col = C(col);
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(fb.w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(fb.h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r; if (d >= 1) continue;
    if (clip && !clip(x, y)) continue;
    const I = (1 - d) * (1 - d) * strength;
    const q = Math.min(levels, Math.floor(I * levels + bayer(x, y))) / levels;
    if (q > 0) fb.add(y * fb.w + x, col, q);
  }
}
// glow at a world point through a painter's matrix (camera-safe convenience)
export function glowW(p, x, y, r, col, strength = 0.5, levels = 5) {
  const [X, Y] = p.tx(x, y);
  glow(p.fb, X, Y, r * p.zoom, col, strength, levels, p.clip);
}

// ---------- sprite class ----------
export class Spr {
  constructor(w, h, ax, ay) {
    this.w = w; this.h = h; this.ax = ax; this.ay = ay;
    this.d = new Uint32Array(w * h);
  }
  set(x, y, c) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || c == null) return;
    this.d[y * this.w + x] = typeof c === 'string' ? C(c) : c;
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.d[y * this.w + x];
  }
  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  ell(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, typeof c === 'function' ? c(x, y, dx, dy) : c);
      }
    }
  }
  line(x0, y0, x1, y1, c) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let k = 0; k <= n; k++) this.set(Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n), c);
  }
  poly(pts, c) {
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) {
          xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) {
          this.set(x, y, typeof c === 'function' ? c(x, y) : c);
        }
      }
    }
  }
  outline(c = '#1c0d1e') {
    const src = this.d.slice(), w = this.w, h = this.h, oc = C(c);
    const has = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x] !== 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (src[y * w + x] !== 0) continue;
      if (has(x - 1, y) || has(x + 1, y) || has(x, y - 1) || has(x, y + 1)) this.d[y * w + x] = oc;
    }
  }
  // pixel-art string sprite: rows of chars, palette { 'a': '#hex', ... }, '.'/' ' = empty
  static fromRows(rows, pal, ax = 0, ay = 0) {
    const h = rows.length, w = Math.max(...rows.map((r) => r.length));
    const s = new Spr(w, h, ax, ay);
    rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) { const k = r[x]; if (pal[k]) s.set(x, y, pal[k]); } });
    return s;
  }
}

export const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
