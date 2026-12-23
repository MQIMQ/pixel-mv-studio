// dither.js — 4×4 Bayer 有序抖动后期 + 整数无损放大（含摄影机推拉）+ 环境美术生成器
//   天空 / 云 / 星月 / 天际线 / 灯串 / 路灯 / 砖墙 / 树 / 摩天轮 / 海面 / 雨 / 花瓣 / 光束 / 地板
import { C, R as RR, G as GG, B as BB, A as AA, bayer, dpick, clamp, lerp, hash, glow, glowW, mixc } from './core.js';

// =====================================================================================
// 1) POST — ordered-dither each channel to `levels` steps + soft vignette
// =====================================================================================
export function postDither(fb, { levels = 42, vignette = 0.14 } = {}) {
  const { w, h, u8 } = fb, step = 255 / (levels - 1);
  const cx = w / 2, cy = h / 2, rr = Math.hypot(cx, cy);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, t = bayer(x, y) - 0.5;
    let k = 1;
    if (vignette) { const d = Math.hypot(x - cx, y - cy) / rr; k = 1 - vignette * Math.max(0, d - 0.55) / 0.45; }
    for (let c = 0; c < 3; c++) {
      const v = u8[i + c] * k;
      u8[i + c] = Math.round(v / step + t * 0.9) * step;
    }
    u8[i + 3] = 255;
  }
}

// =====================================================================================
// 2) UPSCALE — nearest-neighbour camera resample straight into the hi-res buffer.
//    cam = { cx, cy, zoom } in native pixels; zoom 1 + centred == exact integer upscale.
//    Whole-frame zoom keeps ONE pixel density per frame (zero mixels). Safe range 1.0–1.45.
// =====================================================================================
export function upscaleCam(fb, out, OW, OH, scale, cam = null, dot = 0.08) {
  const W = fb.w, H = fb.h, src = fb.u32;
  const dst = out instanceof Uint32Array ? out : new Uint32Array(out.buffer, out.byteOffset, out.byteLength >> 2);
  const z = cam ? cam.zoom || 1 : 1, cx = cam ? cam.cx : W / 2, cy = cam ? cam.cy : H / 2;
  const k = 1 - dot, inv = 1 / (scale * z);
  const colX = new Int32Array(OW + 1), rowY = new Int32Array(OH + 1);
  for (let x = 0; x <= OW; x++) { const v = Math.floor(cx + ((x + 0.5) - OW / 2) * inv + 1e-7); colX[x] = v < 0 ? 0 : v >= W ? W - 1 : v; }
  for (let y = 0; y <= OH; y++) { const v = Math.floor(cy + ((y + 0.5) - OH / 2) * inv + 1e-7); rowY[y] = v < 0 ? 0 : v >= H ? H - 1 : v; }
  const dim = new Uint32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    dim[i] = ((255 << 24) | ((((c >>> 16) & 255) * k) << 16) | ((((c >>> 8) & 255) * k) << 8) | ((c & 255) * k)) >>> 0;
  }
  for (let y = 0; y < OH; y++) {
    const so = rowY[y] * W, edgeRow = dot > 0 && rowY[y] !== rowY[y + 1], o = y * OW;
    if (edgeRow) for (let x = 0; x < OW; x++) dst[o + x] = dim[so + colX[x]];
    else for (let x = 0; x < OW; x++) dst[o + x] = dot > 0 && colX[x] !== colX[x + 1] ? dim[so + colX[x]] : src[so + colX[x]];
  }
}
// -compatible alias (exact integer scale, no camera)
export function upscaleN(fb, out, scale = 4, dot = 0.08) { upscaleCam(fb, out, fb.w * scale, fb.h * scale, scale, null, dot); }

// composite a transparent LayerFB (HUD frames) over the hi-res buffer at exact integer scale
export function compositeLayer(layer, out, scale, dot = 0.08) {
  const W = layer.w, H = layer.h, OW = W * scale, src = layer.u32;
  const dst = out instanceof Uint32Array ? out : new Uint32Array(out.buffer, out.byteOffset, out.byteLength >> 2);
  const k = 1 - dot;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = src[y * W + x], a = AA(c);
    if (!a) continue;
    const af = a / 255, r = RR(c), g = GG(c), b = BB(c);
    for (let sy = 0; sy < scale; sy++) {
      const o = (y * scale + sy) * OW + x * scale, edgeRow = sy === scale - 1;
      for (let sx = 0; sx < scale; sx++) {
        const e = dot > 0 && (edgeRow || sx === scale - 1) ? k : 1;
        const d = dst[o + sx];
        const nr = (r * e - (d & 255)) * af + (d & 255), ng = (g * e - ((d >>> 8) & 255)) * af + ((d >>> 8) & 255), nb = (b * e - ((d >>> 16) & 255)) * af + ((d >>> 16) & 255);
        dst[o + sx] = ((255 << 24) | ((nb | 0) << 16) | ((ng | 0) << 8) | (nr | 0)) >>> 0;
      }
    }
  }
}

// =====================================================================================
// 3) SKY — 4×4 Bayer gradient sky + presets
// =====================================================================================
export function fillDitherSky(fb, stops, y0 = 0, y1 = fb.h, x0 = 0, x1 = fb.w, clip = null) {
  stops = stops.map((c) => C(c));
  const W = fb.w, H = fb.h, n = stops.length - 1;
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1) - 1);
  if (xa > xb || ya > yb) return;
  for (let y = ya; y <= yb; y++) {
    const u = clamp((y - y0) / Math.max(1, y1 - y0));
    const sf = u * n, i = Math.min(n - 1, Math.floor(sf)), k = sf - i;
    const a = stops[i], b = stops[i + 1], row = y * W;
    if (!clip) for (let x = xa; x <= xb; x++) fb.u32[row + x] = dpick(a, b, k, x, y);
    else for (let x = xa; x <= xb; x++) if (clip(x, y)) fb.u32[row + x] = dpick(a, b, k, x, y);
  }
}
// 天空预设（从上到下的色标，任意 2–6 个颜色即可自定义：[C('#..'), C('#..')]）
export const SKIES = {
  coastSunset: [C('#2b3c8a'), C('#874294'), C('#ed6488'), C('#ffa666'), C('#ffe69c')],    // 落日海岸
  plazaDusk: [C('#130b33'), C('#331a6b'), C('#8c327d'), C('#e86a82'), C('#ffb870')],      // 暮色广场
  rooftopNight: [C('#0a0a2c'), C('#191a58'), C('#3b2a80'), C('#7a3c94'), C('#d46a92')],   // 夏夜天台
  rainyNight: [C('#050a26'), C('#0c1a56'), C('#22267e'), C('#2e48a0'), C('#3e6ab0')],     // 伤感雨夜
  goldenFinale: [C('#3a247a'), C('#b84a8a'), C('#ff8866'), C('#ffe084'), C('#fff8cc')],   // 暖金终章
  cyberNeon: [C('#090821'), C('#1a144a'), C('#4a1c7a'), C('#a02a8c'), C('#ff4f9a')],      // 赛博霓虹
  daySky: [C('#2694e0'), C('#58ccf2'), C('#a8ecfa'), C('#ffe6be')],                       // 晴天
  crimsonNight: [C('#0c0816'), C('#1c0f26'), C('#38132e'), C('#691a3b'), C('#a8264e')],   // 绯红暗夜
};
// matching cold-sea colours for drawSunsetSea(…, { ...SEA_RAIN }) — warm glints only where a lamp reflects
export const SEA_RAIN = { top: '#1e5a9e', deep: '#0c2054', horizon: '#5aa2d6', glint: '#ffe2a6', glint2: '#7ab4e8' };

// =====================================================================================
// 3b) RAIN WORLD — 雨景通用模块（1:1 原生像素、确定性）
// =====================================================================================
// layered slanted rain with parallax: far (thin/slow/dim) · mid · fore (long/fast/bright)
export const RAIN_LAYERS = [
  { count: 70, len: 4, speed: 170, slant: 0.22, col: '#5a7cb4', alpha: 0.32, depth: 0.3, seed: 171 },
  { count: 56, len: 7, speed: 260, slant: 0.26, col: '#8eb2e2', alpha: 0.42, depth: 1.0, seed: 173 },
  { count: 16, len: 13, speed: 390, slant: 0.3, col: '#d6e8ff', alpha: 0.5, depth: 1.8, seed: 179 },
];
export function drawRainLayers(p, t, { camX = 0, W = p.fb.w, H = p.fb.h, k = 1, layers = RAIN_LAYERS, only = null } = {}) {
  if (k <= 0.01) return;
  layers.forEach((L, li) => {
    if (only != null && !only.includes(li)) return;
    const n = Math.round(L.count * k), span = W + 60;
    for (let i = 0; i < n; i++) {
      const x0 = hash(i, L.seed) * span + t * L.speed * L.slant - camX * L.depth;
      const x = (((x0 % span) + span) % span) - 30, y = ((hash(i, L.seed + 1) * (H + 30) + t * L.speed) % (H + 30)) - 15;
      p.line(x, y, x + L.len * L.slant, y + L.len, C(L.col), L.alpha * (0.7 + 0.3 * hash(i, L.seed + 2)), 1);
    }
  });
}
// wet puddle: dark mirror ellipse + vertical warm/cold light reflections + expanding raindrop ripple rings
//   reflections: [{ x, col, k, w }] in screen px (x = light's screen x)
export function drawPuddle(p, cx, cy, rx, ry, t, { base = '#142448', rim = '#4a6a9a', reflections = [], ripples = 3, seed = 1, rippleCol = '#bcd8ff' } = {}) {
  const fb = p.fb, inside = (x, y) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1;
  const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(fb.w - 1, Math.ceil(cx + rx)), y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(fb.h - 1, Math.ceil(cy + ry));
  const B0 = C(base), RIM = C(rim);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!inside(x, y)) continue;
    const e = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
    fb.u32[y * fb.w + x] = e > 0.78 ? dpick(B0, RIM, (e - 0.78) * 3, x, y) : B0;
    for (const r of reflections) {
      const hw = (r.w || 3) * (1 + Math.sin(y * 1.3 + t * 6) * 0.25), d = Math.abs(x + 0.5 - r.x - Math.sin(y * 0.9 + t * 4) * 0.8);
      if (d < hw) { const I = (r.k ?? 0.7) * (1 - d / hw); if (I > bayer(x, y) * 0.8) fb.add(y * fb.w + x, C(r.col), I); }
    }
  }
  // ripple rings: each ring lives ~0.9 s, respawns at a hashed spot
  for (let i = 0; i < ripples; i++) {
    const per = 0.9 + hash(i, seed) * 0.5, ph = t / per + hash(i, seed + 3), cyc = Math.floor(ph), k = ph - cyc;
    const rcx = cx + (hash(cyc, i, seed) - 0.5) * rx * 1.2, rcy = cy + (hash(cyc, i, seed + 1) - 0.5) * ry * 0.9;
    const rr = 1 + k * Math.min(rx * 0.45, 9), al = (1 - k) * 0.85;
    for (let a = 0; a < 28; a++) {
      const ang = (a / 28) * Math.PI * 2, X = Math.round(rcx + Math.cos(ang) * rr), Y = Math.round(rcy + Math.sin(ang) * rr * 0.42);
      if (X >= 0 && Y >= 0 && X < fb.w && Y < fb.h && inside(X, Y)) fb.blend(Y * fb.w + X, C(rippleCol), al);
    }
  }
}
// tiny crown splashes on a floor band (raindrops hitting the ground)
export function drawSplashes(p, t, { x0 = 0, x1 = p.fb.w, y0 = 180, y1 = 268, count = 14, seed = 31, col = '#c8dcff', camX = 0 } = {}) {
  for (let i = 0; i < count; i++) {
    const per = 0.45 + hash(i, seed) * 0.3, ph = t / per + hash(i, seed + 1), cyc = Math.floor(ph), k = ph - cyc;
    if (k > 0.5) continue;
    const span = x1 - x0, x = x0 + ((((hash(cyc, i, seed) * span - camX) % span) + span) % span), y = y0 + hash(cyc, i, seed + 2) * (y1 - y0);
    const s = 1 + Math.round(k * 4), a = 0.85 * (1 - k * 2);
    p.rect(Math.round(x - s), Math.round(y - s * 0.6), 1, 1, C(col), a); p.rect(Math.round(x + s), Math.round(y - s * 0.6), 1, 1, C(col), a);
    p.rect(Math.round(x), Math.round(y - s), 1, 1, C(col), a);
  }
}
// wet autumn leaves drifting down (2–3 px, deterministic flutter)
export function drawLeaves(p, t, count = 6, { W = p.fb.w, H = 210, cols = ['#d8643a', '#c24a30', '#e8a040', '#b8582c'], seed = 401, camX = 0, depth = 1.2 } = {}) {
  for (let i = 0; i < count; i++) {
    const sp = 14 + hash(i, seed + 1) * 12, span = W + 40;
    const x0 = hash(i, seed) * span + t * (9 + hash(i, seed + 2) * 8) + Math.sin(t * 1.7 + i * 2.1) * 9 - camX * depth;
    const x = (((x0 % span) + span) % span) - 20, y = (hash(i, seed + 3) * H + t * sp) % H;
    const flip = Math.sin(t * 4 + i) > 0, c = C(cols[i % cols.length]);
    if (flip) { p.rect(Math.round(x), Math.round(y), 3, 1, c); p.rect(Math.round(x) + 1, Math.round(y) + 1, 1, 1, c); }
    else { p.rect(Math.round(x), Math.round(y), 2, 2, c); p.rect(Math.round(x) + 1, Math.round(y), 1, 1, C('#ffd080')); }
  }
}
// vertical 1:1 mirror of a sprite into a wet floor (reflection), optional clip(x,y) & cold tint
export function reflectSprite(p, spr, x, feetY, { alpha = 0.32, tint = C('#1c3060'), tintK = 0.45, clip = null, wobble = 0, t = 0, maxRows = 40 } = {}) {
  if (!spr) return;
  const [X0, Y0] = p.tx(x - spr.ax, feetY), fb = p.fb, ox = Math.round(X0), fy = Math.round(Y0);
  for (let j = spr.h - 1, r = 0; j >= 0 && r < maxRows; j--, r++) {
    const Y = fy + r; if (Y < 0 || Y >= fb.h) continue;
    const dx = wobble ? Math.round(Math.sin(r * 0.8 + t * 5) * wobble) : 0, fade = 1 - r / maxRows;
    for (let i = 0; i < spr.w; i++) {
      const c = spr.d[j * spr.w + i]; if (!c) continue;
      const X = ox + i + dx; if (X < 0 || X >= fb.w || (clip && !clip(X, Y))) continue;
      fb.blend(Y * fb.w + X, mixc(c, tint, tintK), alpha * fade);
    }
  }
}

export function drawFluffyCloud(p, cx, cy, s, colMain, colShad, colHi) {
  const puffs = [[-18 * s, 4 * s, 13 * s, 9 * s], [-9 * s, -3 * s, 14 * s, 11 * s], [2 * s, -6 * s, 16 * s, 13 * s], [13 * s, -2 * s, 13 * s, 10 * s], [21 * s, 4 * s, 11 * s, 8 * s]];
  for (const [dx, dy, rx, ry] of puffs) p.ell(cx + dx, cy + dy + 3 * s, rx, ry, colShad);
  for (const [dx, dy, rx, ry] of puffs) p.ell(cx + dx, cy + dy, rx, ry, colMain);
  for (const [dx, dy, rx, ry] of puffs.slice(1, 4)) p.ell(cx + dx - 1 * s, cy + dy - 3 * s, rx * 0.72, ry * 0.56, colHi);
}
export function drawCloud(p, cx, cy, rx, ry, colMain, colShad, colHi) {
  p.ell(cx, cy + 2, rx * 0.95, ry * 0.72, colShad);
  p.ell(cx - rx * 0.45, cy + 2, rx * 0.55, ry * 0.62, colShad);
  p.ell(cx + rx * 0.45, cy + 2, rx * 0.52, ry * 0.58, colShad);
  p.ell(cx, cy, rx * 0.9, ry * 0.72, colMain);
  p.ell(cx - rx * 0.42, cy, rx * 0.52, ry * 0.58, colMain);
  p.ell(cx + rx * 0.42, cy, rx * 0.48, ry * 0.54, colMain);
  p.ell(cx - rx * 0.15, cy - ry * 0.25, rx * 0.5, ry * 0.35, colHi);
}
// 第 6 个参数可传 { x0, x1, seed } 限定横向范围（旧写法 seed, W 仍可用）
export function drawStars(p, t, count, yMin, yMax, seed = 10, W = p.fb.w) {
  let x0 = 0, x1 = W; if (seed && typeof seed === 'object') ({ x0 = 0, x1 = p.fb.w, seed = 10 } = seed);
  for (let i = 0; i < count; i++) {
    const sx = Math.floor(x0 + hash(i, seed) * (x1 - x0)), sy = Math.floor(yMin + hash(i, seed + 1) * (yMax - yMin));
    const tw = Math.sin(t * 4.2 + i * 2.3);
    if (tw > -0.25) {
      const col = i % 3 === 0 ? C('#8cf4ff') : i % 3 === 1 ? C('#ffeaa6') : C('#ffffff');
      p.rect(sx, sy, 1, 1, col);
      if (tw > 0.74) { p.rect(sx - 1, sy, 3, 1, col, 0.55); p.rect(sx, sy - 1, 1, 3, col, 0.55); }
    }
  }
}
export function drawSun(p, x, y, r = 26, { core = '#fff8cc', body = '#ffdc7a', halo = '#ffa966', haloR = 74, haloK = 0.42 } = {}) {
  p.ell(x, y, r, r, C(body));
  p.ell(x, y, r * 0.65, r * 0.65, C(core));
  const [X, Y] = p.tx(x, y);
  glow(p.fb, X, Y, haloR, C(halo), haloK, 5, p.clip);
}
export function drawMoon(p, x, y, r = 11) {
  // crescent: big disc minus offset disc, so the dithered sky shows through untouched
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (i * i + j * j > r * r || (i - r * 0.42) ** 2 + (j + r * 0.3) ** 2 < (r * 0.92) ** 2) continue;
    p.px(x + i, y + j, C(i < -r * 0.55 ? '#ffe2a0' : '#fff2c4'));
  }
  const [X, Y] = p.tx(x, y);
  glow(p.fb, X - 2, Y, r * 2.6, C('#ffdca0'), 0.24, 4, p.clip);
}

// =====================================================================================
// 4) CITY — layered skyline with lit windows (+ silhouette variant for sunsets)
// =====================================================================================
export function drawSkyline(p, { x0 = -4, x1 = p.fb.w + 4, baseY = 160, minH = 32, varH = 44, seed = 21, colA = '#221442', colB = '#2d1952', rim = '#4c2b7d', lit = 0.42, step = 28 } = {}) {
  for (let i = 0, bx = x0; bx < x1; i++, bx += step) {
    const bw = 24 + (i % 3) * 6, bh = minH + Math.floor(hash(i, seed) * varH), by = baseY - bh;
    p.rect(bx, by, bw, bh, i % 2 === 0 ? C(colA) : C(colB));
    p.rect(bx, by, bw, 2, C(rim));
    if (lit < 1) for (let wy = by + 5; wy < baseY - 8; wy += 7) for (let wx = bx + 4; wx < bx + bw - 5; wx += 6) {
      const hv = hash(wx, wy, i + seed);
      if (hv > lit) p.rect(wx, wy, 3, 4, hv > 0.86 ? C('#5ef2ff') : hv > 0.7 ? C('#ff7ca8') : C('#ffd875'));
    }
  }
}
// rolling hills silhouette band
export function drawHills(p, { x0 = 0, x1 = p.fb.w, baseY = 150, amp = 18, freq = 0.018, seed = 3, col = '#3a1f52', rim = null } = {}) {
  for (let x = Math.floor(x0); x < x1; x++) {
    const h = amp * (0.55 + 0.45 * Math.sin(x * freq + seed) * Math.sin(x * freq * 0.37 + seed * 2));
    const top = Math.round(baseY - h);
    p.rect(x, top, 1, baseY - top + 1, C(col));
    if (rim) p.rect(x, top, 1, 1, C(rim));
  }
}

// =====================================================================================
// 5) LIGHTS — sagging fairy string lights + Bayer glow, bokeh light spots
// =====================================================================================
export function drawStringLights(p, x0, y0, x1, y1, { sag = 18, bulbs = 11, cable = '#231438', cols = ['#ffe680', '#ff8cb4', '#7cf7ff'], t = 0, glowR = 12, glowK = 0.28, twinkle = true } = {}) {
  const n = Math.max(2, Math.ceil(Math.abs(x1 - x0) / 3));
  for (let k = 0; k <= n; k++) {
    const u = k / n, lx = lerp(x0, x1, u), ly = lerp(y0, y1, u) + Math.sin(u * Math.PI) * sag;
    p.rect(Math.round(lx), Math.round(ly), 3, 1, C(cable));
  }
  for (let k = 0; k < bulbs; k++) {
    const u = (k + 0.5) / bulbs, lx = Math.round(lerp(x0, x1, u)), ly = Math.round(lerp(y0, y1, u) + 1 + Math.sin(u * Math.PI) * sag);
    const bc = C(cols[k % cols.length]);
    const tw = twinkle ? 0.75 + 0.25 * Math.sin(t * 5 + k * 1.7) : 1;
    p.rect(lx - 1, ly, 3, 3, bc);
    p.rect(lx, ly + 1, 1, 1, C('#ffffff'));
    const [X, Y] = p.tx(lx, ly + 1);
    glow(p.fb, X, Y, glowR, bc, glowK * tw, 3, p.clip);
  }
}
// out-of-focus bokeh discs (dithered, additive) — macro/close-up backgrounds
export function drawBokeh(fb, count, { seed = 5, x0 = 0, x1 = fb.w, y0 = 0, y1 = fb.h, rMin = 6, rMax = 16, cols = ['#ffd27a', '#ff8cb4', '#7cf7ff'], k = 0.22, t = 0, drift = 3 } = {}) {
  for (let i = 0; i < count; i++) {
    const x = lerp(x0, x1, hash(i, seed)) + Math.sin(t * 0.8 + i) * drift, y = lerp(y0, y1, hash(i, seed + 1));
    const r = lerp(rMin, rMax, hash(i, seed + 2));
    const col = C(cols[i % cols.length]);
    for (let yy = Math.floor(y - r); yy <= y + r; yy++) for (let xx = Math.floor(x - r); xx <= x + r; xx++) {
      if (xx < 0 || yy < 0 || xx >= fb.w || yy >= fb.h) continue;
      const d = Math.hypot(xx + 0.5 - x, yy + 0.5 - y) / r; if (d > 1) continue;
      const I = (d > 0.82 ? 1.25 : 0.8) * k;
      if (I > bayer(xx, yy) * 0.9) fb.add(yy * fb.w + xx, col, I * 0.6);
    }
  }
}
export function drawLamp(p, x, topY, groundY, { head = '#fff0a6', post = '#361d38', glowCol = '#ffd56b', r = 20, k = 0.34 } = {}) {
  p.rect(x - 1, topY, 2, groundY - topY, C(post));
  p.ell(x, topY - 2, 4, 4, C(head));
  const [X, Y] = p.tx(x, topY - 2);
  glow(p.fb, X, Y, r, C(glowCol), k, 4, p.clip);
}

// =====================================================================================
// 6) ARCHITECTURE — brick wall / window / tree
// =====================================================================================
export function drawBrickWall(p, x, y, w, h, c1 = C('#c95b4e'), c2 = C('#a8443b'), mortar = C('#e3977b')) {
  c1 = C(c1); c2 = C(c2); mortar = C(mortar);
  p.face([x, y], [w, 0], [0, h], (u, v) => {
    const row = Math.floor(v / 5);
    if (Math.floor(v) % 5 === 0) return mortar;
    const off = (row & 1) * 5;
    if ((Math.floor(u) + off) % 10 === 0) return mortar;
    return ((Math.floor((u + off) / 10) + row) & 1) ? c1 : c2;
  }, w, h);
}
export const BRICK_DUSK = [C('#8e4258'), C('#76344c'), C('#b06a72')];
export function drawWindow(p, x, y, w, h, lit = false, frame = '#fff0db') {
  p.rect(x - 1, y - 1, w + 2, h + 2, C('#2c1828'));
  p.rect(x, y, w, h, lit ? C('#ffe68c') : C('#54a3d9'));
  if (!lit) p.line(x + 2, y + h - 2, x + w - 2, y + 2, C('#9ce2ff'), 0.8, 2);
  p.rect(x + Math.floor(w / 2), y, 1, h, C(frame));
  p.rect(x, y + Math.floor(h / 2), w, 1, C(frame));
  p.rect(x - 2, y + h, w + 4, 2, C(frame));
}
export function drawPixelTree(p, x, groundY, scale = 1) {
  const tw = Math.round(6 * scale), th = Math.round(24 * scale);
  p.rect(x - tw / 2, groundY - th, tw, th, C('#5e372c'));
  p.rect(x - tw / 2, groundY - th, Math.max(2, Math.round(2 * scale)), th, C('#3d221c'));
  const cy = groundY - th - Math.round(10 * scale), r = Math.round(16 * scale);
  p.ell(x, cy + 4, r * 1.1, r * 0.85, C('#1b5239'));
  p.ell(x - r * 0.5, cy + 1, r * 0.75, r * 0.7, C('#27784d'));
  p.ell(x + r * 0.5, cy + 1, r * 0.75, r * 0.7, C('#27784d'));
  p.ell(x, cy - 3, r * 0.9, r * 0.78, C('#38a35d'));
  p.ell(x - r * 0.25, cy - 6, r * 0.55, r * 0.45, C('#7de075'));
}
// carnival pennant string
export function drawPennants(p, x0, y0, x1, y1, t = 0, n = 8, cols = ['#ff5c8a', '#ffd54f', '#4ff2ff', '#ff8854']) {
  p.line(x0, y0, x1, y1, C('#33173d'), 0.9, 1);
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5) / n, fx = lerp(x0, x1, u), fy = lerp(y0, y1, u) + Math.sin(u * Math.PI) * 5, fl = Math.sin(t * 7 + k) * 1.5;
    p.poly([[fx - 4, fy], [fx + 4, fy], [fx + fl, fy + 8]], C(cols[k % cols.length]));
  }
}
// slowly rotating ferris wheel
export function drawFerrisWheel(p, fcx, fcy, fr, t, groundY) {
  const fAng = t * 0.24;
  p.line(fcx, fcy, fcx - 24, groundY, C('#2d1b47'), 1, 3);
  p.line(fcx, fcy, fcx + 24, groundY, C('#2d1b47'), 1, 3);
  const gondCols = [C('#ff6699'), C('#ffd54f'), C('#4ff2ff'), C('#6ef0a6')];
  for (let i = 0; i < 12; i++) {
    const a = fAng + (i / 12) * Math.PI * 2, na = fAng + ((i + 1) / 12) * Math.PI * 2;
    const gx = fcx + Math.cos(a) * fr, gy = fcy + Math.sin(a) * fr, nx = fcx + Math.cos(na) * fr, ny = fcy + Math.sin(na) * fr;
    p.line(fcx, fcy, gx, gy, C('#ffb878'), 0.72, 1);
    p.line(gx, gy, nx, ny, C('#ffe48a'), 1, 2);
    p.rect(Math.round(gx) - 3, Math.round(gy), 7, 6, C('#200f33'));
    p.rect(Math.round(gx) - 2, Math.round(gy) + 1, 5, 4, gondCols[i % 4]);
    p.rect(Math.round(gx) - 1, Math.round(gy) + 1, 3, 2, C('#fffce0'));
  }
  p.ell(fcx, fcy, 5, 5, C('#ff6596')); p.ell(fcx, fcy, 2.5, 2.5, C('#fff6b8'));
  const [X, Y] = p.tx(fcx, fcy); glow(p.fb, X, Y, 54, C('#ff9e78'), 0.28, 4, p.clip);
}

// =====================================================================================
// 7) WATER / WEATHER / PARTICLES
// =====================================================================================
// shimmering sunset sea with dithered sun-path glitter (screen-space rows)
export function drawSunsetSea(fb, t, { y0 = 148, y1 = 178, sunX = fb.w / 2, top = '#3ea8b8', deep = '#2b6a94', horizon = '#f0828c', glint = '#fff7ba', glint2 = '#ffba6b', x0 = 0, x1 = fb.w, clip = null } = {}) {
  const W = fb.w, cT = C(top), cD = C(deep), cH = C(horizon), g1 = C(glint), g2 = C(glint2);
  for (let y = Math.max(0, y0); y < Math.min(fb.h, y1); y++) {
    const k = (y - y0) / (y1 - y0), row = y * W;
    for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
      if (clip && !clip(x, y)) continue;
      let col = dpick(cT, cD, k, x, y);
      if (k < 0.35) col = dpick(cH, col, k / 0.35, x, y);
      const dx = Math.abs(x - sunX), waveW = 14 + k * 28 + Math.sin(y * 0.9 + t * 5) * 6;
      if (dx < waveW && ((y + Math.floor(t * 6 + x * 0.1)) % 3 === 0)) col = dx < waveW * 0.45 ? g1 : g2;
      fb.u32[row + x] = col;
    }
  }
}
export function drawRain(p, t, count = 70, { col = '#8fb6ff', len = 6, speed = 260, slant = 0.25, alpha = 0.55, W = p.fb.w, H = p.fb.h, seed = 70 } = {}) {
  for (let i = 0; i < count; i++) {
    const x = (hash(i, seed) * (W + 40) + t * speed * slant) % (W + 40) - 20, y = (hash(i, seed + 1) * H + t * speed) % (H + 20) - 10;
    p.line(x, y, x + len * slant, y + len, C(col), alpha, 1);
  }
}
export function drawPetals(p, t, count = 24, { W = p.fb.w, H = 218, cols = ['#ff8ec0', '#ffe578', '#fff4e8'], seed = 91, alpha = 0.88 } = {}) {
  for (let i = 0; i < count; i++) {
    const px = ((hash(i, seed) * W + t * (18 + hash(i, seed + 1) * 20)) % (W + 20)) - 10;
    const py = ((hash(i, seed + 2) * H + t * (12 + hash(i, seed + 3) * 14) + Math.sin(t * 3 + i) * 6) % H);
    p.rect(Math.round(px), Math.round(py), 2, 2, C(cols[i % cols.length]), alpha);
  }
}
// light shaft / backlit beam (dithered additive wedge)
export function drawLightBeam(fb, x0, y0, wTop, x1, y1, wBot, col = '#ffe2a0', k = 0.28) {
  const c = C(col);
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(fb.h, y1); y++) {
    const u = (y - y0) / (y1 - y0), cx = lerp(x0, x1, u), hw = lerp(wTop, wBot, u) / 2;
    for (let x = Math.max(0, Math.floor(cx - hw)); x < Math.min(fb.w, cx + hw); x++) {
      const e = 1 - Math.abs(x + 0.5 - cx) / hw, I = k * e * (1 - u * 0.5);
      if (I > bayer(x, y) * 0.5) fb.add(y * fb.w + x, c, I);
    }
  }
}

// =====================================================================================
// 8) FLOORS — boardwalk planks / rooftop tiles / platform tiles
// =====================================================================================
export function drawWoodPlanks(p, x, y, w, h, { seam = '#5e323c', a = '#b56c5c', b = '#9e594d', plankW = 28, plankH = 6 } = {}) {
  const S = C(seam), A1 = C(a), B1 = C(b);
  p.face([x, y], [w, 0], [0, h], (u, v) => {
    if (Math.floor(v) % plankH === 0) return S;
    return ((Math.floor(u / plankW) + Math.floor(v / plankH)) & 1) ? A1 : B1;
  }, w, h);
}
export function drawTileFloor(p, x, y, w, h, { grout = '#23163b', a = '#3b2859', b = '#32214d', tw = 20, th = 10 } = {}) {
  const G1 = C(grout), A1 = C(a), B1 = C(b);
  p.face([x, y], [w, 0], [0, h], (u, v) => {
    if (Math.floor(v) % th === 0 || Math.floor(u) % tw === 0) return G1;
    return ((Math.floor(u / tw) + Math.floor(v / th)) & 1) ? A1 : B1;
  }, w, h);
}
// vertical wood grain (bench slats, notebook covers…) — per-pixel deterministic grain
export function woodGrain(u, v, base = '#a8643e', dark = '#7c4428', light = '#c98454', seed = 1) {
  const g = Math.sin(u * 0.9 + Math.sin(v * 0.12 + seed) * 2.2) + hash(Math.floor(u), seed) * 0.6;
  return g > 1.05 ? C(light) : g < -0.85 ? C(dark) : C(base);
}

// =====================================================================================
// 9) 现成场景积木 — 室内房间 / 梦幻云海（直接铺满整幅，人物画在上面即可）
// =====================================================================================
// drawIndoorRoom(p, { W, H, floorY, t, style:'living'|'studio', night:true })：窗 + 墙 + 地板 + 家具，返回 { window, floorY }
export function drawIndoorRoom(p, { W = p.fb.w, H = p.fb.h, floorY = Math.round(H * 0.66), t = 0, style = 'living', night = true, wall, floor } = {}) {
  const studio = style === 'studio', c1 = C(wall || (studio ? '#3a2d5e' : '#e8b48c')), c2 = C(mixc(c1, studio ? '#1c1236' : '#a8605c', 0.45)), base = C(studio ? '#241a42' : '#8a4a48'), R = Math.round, INK = C('#2a1428');
  fillDitherSky(p.fb, [c1, c1, c2], 0, floorY);
  for (let x = 6; x < W; x += 18) for (let y = 10 + ((x / 18) & 1) * 9; y < floorY - 26; y += 18) p.rect(x, y, 2, 2, mixc(c1, '#ffffff', studio ? 0.12 : 0.22), 0.8);   // 墙纸小点
  p.rect(0, floorY - 18, W, 18, mixc(c2, base, 0.55)); p.rect(0, floorY - 19, W, 2, mixc(c1, '#ffffff', 0.3)); for (let x = 0; x < W; x += 24) p.rect(x, floorY - 16, 1, 14, mixc(c2, base, 0.9)); p.rect(0, floorY - 3, W, 3, base);
  drawWoodPlanks(p, 0, floorY, W, H - floorY, floor || (studio ? { seam: '#22183a', a: '#4c3a68', b: '#423260' } : { seam: '#6a3a34', a: '#b8785a', b: '#a8694e' }));
  // 窗：外面是夜空或晴天
  const ww = Math.min(112, R(W * 0.3)), wh = R(ww * 0.72), wx = R(W * 0.5 - ww / 2), wy = floorY - 34 - wh;
  p.rect(wx - 5, wy - 5, ww + 10, wh + 10, INK); p.rect(wx - 4, wy - 4, ww + 8, wh + 8, C('#fff0db'));
  p.clipRect(wx, wy, ww, wh, () => {
    fillDitherSky(p.fb, night ? SKIES.rooftopNight : SKIES.daySky, wy, wy + wh, wx, wx + ww);
    if (night) { drawStars(p, t, 22, wy + 2, wy + wh * 0.6, { x0: wx + 2, x1: wx + ww - 2 }); drawMoon(p, wx + ww * 0.76, wy + 16, 8); drawSkyline(p, { x0: wx - 4, x1: wx + ww, baseY: wy + wh, minH: 12, varH: 18, seed: 9, step: 22 }); }
    else { drawCloud(p, wx + ww * 0.3 + ((t * 2) % 20), wy + 18, 18, 7, '#ffffff', '#c8e4f4', '#ffffff'); drawHills(p, { x0: wx, x1: wx + ww, baseY: wy + wh, amp: 20, col: '#6ab87a', rim: '#a8e09a' }); }
  });
  p.rect(wx + (ww >> 1) - 1, wy, 3, wh, C('#fff0db')); p.rect(wx, wy + (wh >> 1) - 1, ww, 3, C('#fff0db')); p.rect(wx - 8, wy + wh + 5, ww + 16, 4, INK); p.rect(wx - 7, wy + wh + 5, ww + 14, 3, C('#ffe2c0'));
  const cur = C(studio ? '#7a4ab0' : '#e8607c'), curD = mixc(cur, '#1a0c2e', 0.35), curH = mixc(cur, '#ffffff', 0.3);
  p.rect(wx - 20, wy - 11, ww + 40, 3, C('#5a3428')); for (const q of [wx - 18, wx + ww + 2]) for (let k = 0; k < 16; k++) { const n = wh + 20 + ((k >> 2) & 1) * 2; p.rect(q + k, wy - 8, 1, n, k % 5 === 0 ? curD : k % 5 === 2 ? curH : cur); }
  // 左侧家具：客厅 = 书架，工作室 = 桌 + 双屏
  const fx = R(W * 0.045), fw = Math.min(66, R(W * 0.2)), cols = ['#ff7a8a', '#ffd257', '#4fc8d8', '#8a6ad8', '#6ac08a', '#f0f0ff'];
  if (studio) {
    p.rect(fx, floorY - 24, fw, 4, C('#8a5a48')); p.rect(fx, floorY - 24, fw, 1, C('#c08868')); for (const q of [fx + 2, fx + fw - 5]) p.rect(q, floorY - 20, 3, 22, C('#3a2430'));
    for (const [q, w] of [[fx + 4, 26], [fx + 33, Math.max(16, fw - 38)]]) { p.rect(q - 1, floorY - 47, w + 2, 20, C('#8a84b0')); p.rect(q, floorY - 46, w, 18, C('#101c48')); for (let k = 0; k * 3 < w - 4; k++) { const h = 3 + R(Math.abs(Math.sin(t * 4 + k * 1.3 + q)) * 10); p.rect(q + 2 + k * 3, floorY - 30 - h, 2, h, C(k & 1 ? '#ff4fd0' : '#4ff2ff')); } p.rect(q + (w >> 1) - 1, floorY - 27, 3, 3, INK); }
    glowW(p, fx + fw / 2, floorY - 36, 42, '#4ff2ff', 0.22);
  } else {
    const top = floorY - 82; p.rect(fx - 1, top - 1, fw + 2, 84, INK); p.rect(fx, top, fw, 82, C('#8a5238')); p.rect(fx + 3, top + 3, fw - 6, 76, C('#4a2a2c'));
    for (let r = 0; r < 3; r++) { const y = top + 27 + r * 26; for (let x = fx + 5, k = 0; x < fx + fw - 9; k++) { const w = 3 + R(hash(k, r) * 2), h = 13 + R(hash(k, r, 4) * 7); if (hash(k, r, 9) > 0.14) { p.rect(x, y - h, w, h, C(cols[(k + r * 2) % 6])); p.rect(x, y - h + 3, w, 1, C('#fff6e0'), 0.7); } x += w + 1; } p.rect(fx + 2, y, fw - 4, 3, C('#a86a48')); }
  }
  // 右侧：落地灯 + 绿植 + 相框
  const lx = R(W * 0.9), ly = floorY - 74; p.rect(lx - 1, ly, 2, 76, C('#4a3040')); p.rect(lx - 7, floorY + 1, 15, 2, C('#4a3040')); p.poly([[lx - 7, ly - 12], [lx + 7, ly - 12], [lx + 12, ly + 4], [lx - 12, ly + 4]], C('#ffe6a8')); p.rect(lx - 12, ly + 3, 24, 2, C('#ffb870')); glowW(p, lx, ly, 52, '#ffc878', 0.4);
  const gx = R(W * 0.8), pot = floorY + 3; for (const [dx, dy, r] of [[-7, -22, 6], [6, -24, 7], [0, -31, 7], [-3, -17, 6], [8, -16, 5]]) { p.ell(gx + dx, pot + dy, r, r * 0.8, C('#2f7a55')); p.ell(gx + dx - 1, pot + dy - 2, r * 0.6, r * 0.4, C('#6cc77e')); } p.poly([[gx - 8, pot - 12], [gx + 8, pot - 12], [gx + 6, pot], [gx - 6, pot]], C('#e08058')); p.rect(gx - 9, pot - 13, 18, 3, C('#f4a078'));
  if (W > 300) for (const [q, y, w, h, c] of [[R(fx + fw / 2 - 11), wy - 4, 22, 17, '#4fc8d8'], [R(W * 0.745), wy + 4, 22, 17, '#ffb3c8']]) { p.rect(q, y, w, h, INK); p.rect(q + 1, y + 1, w - 2, h - 2, C('#ffe6a0')); p.rect(q + 3, y + 3, w - 6, h - 6, C(c)); p.poly([[q + 3, y + h - 3], [q + w / 2, y + 7], [q + w - 3, y + h - 3]], C('#ffffff'), 0.7); }
  // 地毯
  const ry = floorY + Math.min(30, (H - floorY) * 0.34), rw = Math.min(W * 0.34, 130); p.ell(W / 2, ry, rw, 11, C(studio ? '#7a4ab0' : '#e8607c')); p.ell(W / 2, ry, rw - 6, 8, C(studio ? '#a878dc' : '#ffb0a8')); p.ell(W / 2, ry, rw - 14, 5.5, C(studio ? '#8a5ac4' : '#f08088'));
  return { window: { x: wx, y: wy, w: ww, h: wh }, floorY };
}
// drawCloudSea(p, { W, H, topY, t, sky, camX })：天空 + 三层流动云海，人物站在 feetY 附近像踩在云上
export function drawCloudSea(p, { W = p.fb.w, H = p.fb.h, topY = Math.round(H * 0.56), t = 0, sky = SKIES.goldenFinale, camX = 0, sun = true, stars = 26 } = {}) {
  fillDitherSky(p.fb, sky, 0, H); if (stars) drawStars(p, t, stars, 22, topY * 0.45); if (sun) drawSun(p, W * 0.5, topY - 20, 22);
  const L = [{ y: topY, r: 15, step: 23, v: 3, d: 0.25, c: ['#ffb8a8', '#d8789c', '#ffe0c0'] }, { y: topY + (H - topY) * 0.17, r: 20, step: 30, v: 6, d: 0.55, c: ['#ffd8cc', '#c884b4', '#fff0dc'] }, { y: topY + (H - topY) * 0.36, r: 26, step: 38, v: 10, d: 1, c: ['#fff4f0', '#d8a4d0', '#ffffff'] }];
  L.forEach((q, li) => {
    const off = t * q.v + camX * q.d, i0 = Math.floor((off - 60) / q.step), n = Math.ceil((W + 120) / q.step) + 1, at = (i) => { const r = q.r * (0.75 + hash(i, li, 5) * 0.55); return [i * q.step - off, q.y + (hash(i, li, 7) - 0.5) * q.r * 0.6 + Math.sin(t * 0.8 + i) * 1.5, r]; };
    for (let i = i0; i < i0 + n; i++) { const [x, y, r] = at(i); p.ell(x, y, r * 1.25, r, C(q.c[1])); }
    for (let i = i0; i < i0 + n; i++) { const [x, y, r] = at(i); p.ell(x, y + 3, r * 1.18, r * 0.95, C(q.c[0])); }
    for (let i = i0; i < i0 + n; i++) { const [x, y, r] = at(i); p.ell(x - r * 0.25, y - r * 0.38, r * 0.55, r * 0.3, C(q.c[2])); }
    const y0 = Math.round(q.y + 4), y1 = H, a = C(q.c[0]), b = C(li === 2 ? '#e4bce0' : q.c[1]); fillDitherSky(p.fb, [a, a, b], y0 + 2, y1);
  });
  return { topY };
}
export { mixc };
