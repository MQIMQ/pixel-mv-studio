// camera.js — 安全像素摄影机 + 空间型转场
// 场景永远画在原生像素层；zoom 在最终放大时整帧统一做最近邻采样，同一帧里人物、砖缝、灯串
// 永远同一像素密度（零 mixel）。zoom 被硬限制在 SAFE_ZOOM，视野不会露出画布外（零黑边）。
// 转场零溶解、零全屏闪白：whipH / whipV / sweep / slash / iris，一般通过 timeline 的 trans 字段使用。
import { clamp, lerp, ease, hash, C, mixc } from './core.js';

export const SAFE_ZOOM = [1.0, 1.45];

export const IDENTITY_CAM = (W, H) => ({ cx: W / 2, cy: H / 2, zoom: 1 });

// keep zoom inside the safe band and the view inside the world (no black borders)
export function clampCam(cam, W, H) {
  const zoom = clamp(cam.zoom || 1, SAFE_ZOOM[0], SAFE_ZOOM[1]);
  const hw = W / (2 * zoom), hh = H / (2 * zoom);
  return { cx: clamp(cam.cx ?? W / 2, hw, W - hw), cy: clamp(cam.cy ?? H / 2, hh, H - hh), zoom };
}
// 对准人物：把世界坐标 (x, feetY) 放到歌词框正上方。drop > 0 会让脚沉到歌词框后面（半身近景用 14–26）。
export function camOn(F, x, feetY = F.feet, zoom = 1.3, drop = 0) {
  const z = clamp(zoom, SAFE_ZOOM[0], SAFE_ZOOM[1]);
  return clampCam({ cx: x, cy: feetY + 5 - (F.dialog.y + drop - F.H / 2) / z, zoom: z }, F.W, F.H);
}
// eased dolly between two framings
export function dolly(t, t0, t1, from, to, fn = ease.inOut) {
  const k = fn(clamp((t - t0) / (t1 - t0)));
  return { cx: lerp(from.cx, to.cx, k), cy: lerp(from.cy, to.cy, k), zoom: lerp(from.zoom, to.zoom, k) };
}
// keyed path [[t,{cx,cy,zoom}],…]
export function camPath(keys, t, fn = ease.inOut) {
  if (t <= keys[0][0]) return { ...keys[0][1] };
  for (let i = 0; i < keys.length - 1; i++) {
    const [ta, a] = keys[i], [tb, b] = keys[i + 1];
    if (t <= tb) return dolly(t, ta, tb, a, b, fn);
  }
  return { ...keys[keys.length - 1][1] };
}
export const parallax = (worldX, depth, camX = 0) => Math.round(worldX - camX * depth);
export const wrap = (x, a, b) => { const w = b - a; return a + ((((x - a) % w) + w) % w); };
export function handheld(t, amp = 1.2, seed = 0) {
  return { dx: Math.sin(t * 1.31 + seed) * amp + Math.sin(t * 2.7 + seed * 2) * amp * 0.3, dy: Math.cos(t * 1.07 + seed) * amp * 0.7 };
}
export function microShake(frame, { frames = 4, amp = 2, seed = 7 } = {}) {
  const k = frame < frames ? 1 : Math.max(0, 1 - (frame - frames) / 5) * 0.35;
  const sg = frame & 1 ? 1 : -1;
  return { dx: Math.round(sg * amp * k * (0.6 + 0.4 * hash(frame, seed))), dy: Math.round(-sg * amp * 0.6 * k * hash(frame, seed, 1)) };
}

// resample a native buffer through a camera (only used while two shots are being composited)
export function bakeCam(src, dst, cam) {
  const W = src.w, H = src.h, q = clampCam(cam, W, H);
  for (let y = 0; y < H; y++) {
    const sy = clamp(Math.floor(q.cy + (y + 0.5 - H / 2) / q.zoom), 0, H - 1) * W;
    for (let x = 0; x < W; x++) dst.u32[y * W + x] = src.u32[sy + clamp(Math.floor(q.cx + (x + 0.5 - W / 2) / q.zoom), 0, W - 1)];
  }
}

// ---------------------------------------------------------------- buffer transitions
// all take rendered native FBs A (outgoing) and B (incoming) and write into `out`
export function whipH(A, B, out, k, streak = C('#5ef7ff')) {
  const W = out.w, H = out.h, kk = ease.inOut3(clamp(k)), dx = Math.round(kk * W), seam = W - dx;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.u32[y * W + x] = x < seam ? A.u32[y * W + x + dx] : B.u32[y * W + x - seam];
  for (let y = 16; y < H - 50; y += 3) for (let i = -5; i < 5; i++) { const X = seam + i; if (X >= 0 && X < W) out.u32[y * W + X] = Math.abs(i) <= 2 ? C('#ffffff') : streak; }
}
export function whipV(A, B, out, k) {
  const W = out.w, H = out.h, kk = ease.inOut3(clamp(k)), sh = Math.round(kk * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.u32[y * W + x] = y >= sh ? A.u32[(y - sh) * W + x] : B.u32[(y - sh + H) * W + x];
  const vel = Math.sin(kk * Math.PI);
  if (vel > 0.25) for (let i = 0; i < 24; i++) {
    const sx = Math.floor(hash(i, 101) * W), sy = Math.floor(hash(i, 102) * H), L = Math.round(14 * vel);
    for (let j = 0; j < L; j++) if (sy + j < H) out.u32[(sy + j) * W + sx] = mixc(out.u32[(sy + j) * W + sx], C('#ffe4b8'), vel * 0.45);
  }
}
// golden-sunbeam diagonal sweep: B revealed behind a slanted moving edge
export function diagonalSweep(A, B, out, k, edge = C('#ffe675'), slope = 0.45) {
  const W = out.w, H = out.h, sweep = lerp(-120, W + 140, ease.inOut3(clamp(k))), white = C('#ffffff');
  for (let y = 0; y < H; y++) {
    const cut = sweep - y * slope;
    for (let x = 0; x < W; x++) {
      const d = x - cut, i = y * W + x;
      out.u32[i] = d > 6 ? A.u32[i] : d > 2 ? edge : d > -2 ? white : B.u32[i];
    }
  }
}
// sword-slash split: A is cut along a diagonal and both halves slide apart over B
export function diagonalSlash(A, B, out, k, { y0 = 0.83, y1 = 0.04, edgeA = C('#4cf6ff'), edgeB = C('#b85eff') } = {}) {
  const W = out.w, H = out.h, dist = ease.in2(clamp(k)) * (W * 0.62);
  const ly = (x) => H * y0 - (x / W) * H * (y0 - y1);
  const L = Math.hypot(W, H * (y0 - y1)), nx = -(H * (y0 - y1)) / L, ny = -W / L;
  const oxA = Math.round(nx * dist), oyA = Math.round(ny * dist), white = C('#ffffff');
  out.u32.set(B.u32);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sx = x - oxA, sy = y - oyA;
    if (sx >= 0 && sx < W && sy >= 0 && sy < H) {
      const d = ly(sx) - sy;
      if (d >= 0) { out.u32[y * W + x] = d < 2.2 ? white : d < 5.5 ? edgeA : d < 9 ? edgeB : A.u32[sy * W + sx]; continue; }
    }
    sx = x + oxA; sy = y + oyA;
    if (sx >= 0 && sx < W && sy >= 0 && sy < H) {
      const d = sy - ly(sx);
      if (d >= 0) out.u32[y * W + x] = d < 2.2 ? white : d < 5.5 ? edgeA : d < 9 ? edgeB : A.u32[sy * W + sx];
    }
  }
}
export function irisWipe(A, B, out, k, ring = C('#5ef7ff'), cx = out.w / 2, cy = out.h * 0.46) {
  const W = out.w, H = out.h, rad = ease.inOut3(clamp(k)) * Math.hypot(W, H) * 0.62;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, d = Math.hypot(x - cx, (y - cy) * 1.15);
    out.u32[i] = d > rad + 5 ? A.u32[i] : d > rad ? ring : B.u32[i];
  }
}
// static diagonal split-screen composition (left = A, right = B) with a slash edge band
export function splitScreen(A, B, out, { x0 = 0.56, x1 = 0.44, band = [C('#ffffff'), C('#ffe675'), C('#ff6596')], bw = [1.5, 3.5, 5.5] } = {}) {
  const W = out.w, H = out.h;
  for (let y = 0; y < H; y++) {
    const cut = lerp(W * x0, W * x1, y / (H - 1));
    for (let x = 0; x < W; x++) {
      const d = x - cut, i = y * W + x, ad = Math.abs(d);
      out.u32[i] = ad < bw[0] ? band[0] : ad < bw[1] ? band[1] : ad < bw[2] ? band[2] : d < 0 ? A.u32[i] : B.u32[i];
    }
  }
}
export function fadeTo(fb, col, k) {
  if (k <= 0) return;
  const c = typeof col === 'string' ? C(col) : col;
  for (let i = 0; i < fb.u32.length; i++) fb.u32[i] = mixc(fb.u32[i], c, clamp(k));
}
export const TRANSITIONS = { slash: diagonalSlash, sweep: diagonalSweep, whip: whipH, whipV, iris: irisWipe };
