// hud.js — 复古 RPG HUD：顶栏胶囊 + 5 格进度 · 底部像素歌词框（逐字卡拉 OK）· 气泡 · 道具横幅 · 标题
//   皮肤 S.skin：'classic'（深紫金边）| 'rain'（冷蓝）| 'crimson'（酒红）| 'neon'（赛博青粉）
//   所有尺寸以原生像素为单位，hi-res 层统一 × scale，四种画幅、×2 关键帧板、×4 成片排版完全一致
import { C, clamp, dpick, pulse } from './core.js';
import { heartSprite } from './characters.js';
import { FONT } from './fonts.js';

const INK = C('#14081c');
const skin = (o) => ({ ...o, _: Object.fromEntries(['bg1', 'bg2', 'dot', 'edge1', 'edge2', 'corner', 'cellA', 'cellB'].map((k) => [k, C(o[k])])) });
export const SKINS = {
  classic: skin({ bg1: '#2a1545', bg2: '#180c2c', dot: '#351c57', edge1: '#ffd257', edge2: '#ff6596', corner: '#fff0a8', cellA: '#ff6596', cellB: '#4ff2ff', heart: '#ff5c94', dim: '#a794c2', lit: '#fff8e8', left: '#fff0c8', right: '#fff3d6' }),
  rain: skin({ bg1: '#142278', bg2: '#080e52', dot: '#22349a', edge1: '#ffd257', edge2: '#6aaee8', corner: '#fff0a8', cellA: '#7cc8ff', cellB: '#ffd257', heart: '#ff9aa6', dim: '#8d9ccc', lit: '#f4faff', left: '#ffe9a8', right: '#d4ecff' }),
  crimson: skin({ bg1: '#2e0c34', bg2: '#0c0a2a', dot: '#46163e', edge1: '#ffd257', edge2: '#ff2d55', corner: '#fff0a8', cellA: '#ff2d55', cellB: '#ffd257', heart: '#ff2d55', dim: '#b8a8c8', lit: '#fff4f0', left: '#ffe9a8', right: '#ffd6e0' }),
  neon: skin({ bg1: '#141a48', bg2: '#0a0824', dot: '#2a2a78', edge1: '#4ff2ff', edge2: '#ff4fd0', corner: '#d8fdff', cellA: '#ff4fd0', cellB: '#4ff2ff', heart: '#ff4fd0', dim: '#8f94d0', lit: '#f0fdff', left: '#a8f8ff', right: '#ffc8f0' }),
};
const skinOf = (S) => SKINS[S.skin || 'classic'] || (() => { throw new Error(`skin 不支持 '${S.skin}'，可选：${Object.keys(SKINS).join(' / ')}`); })();
const LEAD = 0.06;
export function activeLine(lines, t) {
  let cur = null;
  lines.forEach((l, i) => { const n = lines[i + 1], to = n ? Math.min(n.start - LEAD, l.end + 0.8) : l.end + 0.7; if (t >= l.start - LEAD && t < to) cur = l; });
  return cur;
}

// ------------------------------------------------------------- low-res frames (LayerFB)
function drawPill(p, x, y, w, h, M) {
  const fb = p.fb, r = h / 2;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const cx = i < r ? r : i > w - r ? w - r : i, d = Math.hypot(i + 0.5 - cx, j + 0.5 - r); if (d > r) continue;
    const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= fb.w || Y >= fb.h) continue;
    fb.blend(Y * fb.w + X, d > r - 1 ? INK : d > r - 2 ? (j < r ? M._.edge1 : M._.edge2) : dpick(M._.bg1, M._.bg2, j / h, X, Y), d > r - 2 ? 1 : 0.92);
  }
}
export function drawRpgBox(p, x, y, w, h, skinName = 'classic') {
  const fb = p.fb, m = SKINS[skinName]._;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= fb.w || Y >= fb.h) continue;
    if (Math.min(i, w - 1 - i) + Math.min(j, h - 1 - j) < 3) continue;
    const e = Math.min(i, j, w - 1 - i, h - 1 - j);
    fb.blend(Y * fb.w + X, e === 0 || e === 2 ? INK : e === 1 ? (j < h / 2 ? m.edge1 : m.edge2) : (X & 7) === 0 && (Y & 7) === 0 ? m.dot : dpick(m.bg1, m.bg2, j / h, X, Y), e <= 2 ? 1 : 0.92);
  }
  for (const [cx, cy, sx, sy] of [[x + 4, y + 4, 1, 1], [x + w - 5, y + 4, -1, 1], [x + 4, y + h - 5, 1, -1], [x + w - 5, y + h - 5, -1, -1]]) for (let k = 0; k < 4; k++) { p.px(cx + sx * k, cy, m.corner); p.px(cx, cy + sy * k, m.corner); }
}
export function drawHudLow(p, S, F) {
  const M = skinOf(S), bp = pulse(S.t, S.beats || [], 6), y = F.pillY, rx = F.W - 5 - F.pillR;
  if (S.topHud !== false) {
    drawPill(p, 5, y, F.pillL, 15, M); drawPill(p, rx, y, F.pillR, 15, M);
    const ex = rx + F.pillR - 31, fill = clamp(S.progress ?? 0) * 5;
    for (let k = 0; k < 5; k++) {
      const x = ex + k * 5, part = clamp(fill - k), on = part >= 1;
      p.rect(x, y + 4, 4, 7, INK); p.rect(x + 1, y + 5, 2, 5, C('#3a2858'));
      if (part > 0) { const h = Math.max(1, Math.round(part * 5)); p.rect(x + 1, y + 10 - h, 2, h, k & 1 ? M._.cellB : M._.cellA); if (on) p.rect(x + 1, y + 5, 2, 1, C('#ffffff'), 0.8); }
    }
  }
  if (S.dialog !== false) {
    const D = F.dialog; drawRpgBox(p, D.x, D.y, D.w, D.h, S.skin || 'classic');
    p.sprite(heartSprite(M.heart), D.x + D.w - 14, D.y + D.h - 10 - (bp > 0.45 ? 1 : 0));
    const w = D.w - 40; p.rect(D.x + 18, D.y + D.h - 5, w, 1, C('#3a2858')); p.rect(D.x + 18, D.y + D.h - 5, Math.round(w * clamp(S.progress ?? 0)), 1, M._.edge1);
  }
}

// ------------------------------------------------------------- hi-res text
const mixHex = (a, b, k) => { const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16), ch = (s) => Math.round(((A >> s) & 255) * (1 - k) + ((B >> s) & 255) * k); return `rgb(${ch(16)},${ch(8)},${ch(0)})`; };
function fitFont(ctx, text, px, min, maxW, fam) { let z = px; do { ctx.font = `bold ${z}px ${fam}`; z -= px * 0.04; } while (ctx.measureText(text).width > maxW && z > min); }

export function drawHudHi(ctx, S, lines, F, s, toScreen) {
  const M = skinOf(S), t = S.t;
  ctx.save(); ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  // world-anchored signs: { x, y, text, size, color, glow, rot, screen }
  for (const g of S.signs || []) {
    const [x, y] = g.screen ? [g.x, g.y] : toScreen(g.x, g.y), z = g.screen ? 1 : S.cam.zoom;
    ctx.save(); ctx.translate(x * s, y * s); if (g.rot) ctx.rotate(g.rot);
    ctx.font = `bold ${Math.round((g.size || 8) * s * z)}px ${FONT.zh}`; ctx.textAlign = g.align || 'center';
    if (g.stroke !== false) { ctx.lineWidth = 1.75 * s * z; ctx.strokeStyle = g.strokeColor || '#14061f'; ctx.strokeText(g.text, 0, 0); }
    if (g.glow) { ctx.shadowColor = g.glow; ctx.shadowBlur = 4 * s; }
    ctx.fillStyle = g.color || '#ffe875'; ctx.fillText(g.text, 0, 0); ctx.restore();
  }
  if (S.topHud !== false) {
    const y = (F.pillY + 7.8) * s, rx = F.W - 5 - F.pillR, L = S.hudLeft || '★ PIXEL MV', R = S.hudRight || '';
    const put = (text, x, col, maxW, align) => { fitFont(ctx, text, 6.75 * s, 4 * s, maxW * s, FONT.label); ctx.textAlign = align; ctx.fillStyle = '#12051c'; ctx.fillText(text, (x + 0.5) * s, y + s / 2); ctx.fillStyle = col; ctx.fillText(text, x * s, y); };
    put(L, 5 + F.pillL / 2, M.left, F.pillL - 14, 'center'); if (R) put(R, rx + 8, M.right, F.pillR - 43, 'left');
  }
  for (const b of S.bubbles || []) drawBubble(ctx, b, s, F, b.screen ? [b.x, b.y] : toScreen(b.x, b.y));
  if (S.itemGet) drawBanner(ctx, S.itemGet, s, F);
  for (const c of S.titles || []) { // { text, x, y, size, color, glow } — screen space
    ctx.save(); ctx.textAlign = 'center'; const px = (c.size || 16) * s; fitFont(ctx, c.text, px, px * 0.4, (F.W - 20) * s, FONT.zh);
    const x = (c.x ?? F.W / 2) * s, y = (c.y ?? F.H * 0.25) * s; ctx.lineWidth = px * 0.2; ctx.strokeStyle = '#140520'; ctx.strokeText(c.text, x, y + px * 0.05); ctx.strokeText(c.text, x, y);
    ctx.shadowColor = c.glow || '#ff5ca8'; ctx.shadowBlur = 4 * s; ctx.fillStyle = c.color || '#ffe97a'; ctx.fillText(c.text, x, y); ctx.restore();
  }
  if (S.dialog !== false) drawLyric(ctx, S, activeLine(lines, t), F.dialog, s, M);
  ctx.restore();
}

function drawLyric(ctx, S, L, D, s, M) {
  const cx = (D.x + D.w / 2) * s, cy = (D.y + D.h / 2 - 1.5) * s, maxW = (D.w - 40) * s;
  if (!L) { // instrumental gap: idle credit line
    if (!S.credit) return;
    ctx.save(); ctx.textAlign = 'center'; fitFont(ctx, S.credit, 10 * s, 6 * s, maxW, FONT.zh); ctx.lineWidth = 1.75 * s; ctx.strokeStyle = '#12061c'; ctx.strokeText(S.credit, cx, cy); ctx.fillStyle = '#ffe599'; ctx.fillText(S.credit, cx, cy); ctx.restore(); return;
  }
  const W = L.words.map((w) => w.text), last = W.length - 1, base = L.sub ? 12.5 : 14; W[last] = W[last].trimEnd();
  const setup = (z) => { ctx.font = `bold ${z * s}px ${FONT.zh}`; return W.map((x) => ctx.measureText(x).width); };
  let size = base, ws = setup(size), sum = ws.reduce((a, b) => a + b, 0), rows = [[0, W.length]];
  if (sum > maxW) {
    size = Math.max(base * (maxW / sum), 0);
    if (size < 10.5 && W.length > 1) { // too small for one row → balanced two-row wrap
      size = Math.min(12.5, L.sub ? 10 : 12.5);
      for (;;) {
        ws = setup(size); sum = ws.reduce((a, b) => a + b, 0);
        let best = 1, bd = Infinity, acc = 0; for (let i = 0; i < last; i++) { acc += ws[i]; const d = Math.abs(acc - sum / 2) - (/\s$/.test(W[i]) ? size * s * 1.2 : 0); if (d < bd) { bd = d; best = i + 1; } }
        rows = [[0, best], [best, W.length]];
        if (Math.max(...rows.map(([a, b]) => ws.slice(a, b).reduce((x, y) => x + y, 0))) <= maxW || size <= 5) break; size -= 0.5;
      }
    } else ws = setup(size);
  }
  const lh = size * 1.32 * s, subH = L.sub ? 9 * s : 0, y0 = cy - ((rows.length - 1) * lh + subH) / 2;
  ctx.save(); ctx.globalAlpha = clamp(0.45 + (S.t - (L.start - LEAD)) / 0.1); ctx.textAlign = 'left'; ctx.font = `bold ${size * s}px ${FONT.zh}`;
  rows.forEach(([a, b], ri) => {
    let x = cx - ws.slice(a, b).reduce((p, q) => p + q, 0) / 2;
    for (let i = a; i < b; i++) {
      const w = L.words[i], k = clamp((S.t - w.start) / Math.max(0.05, w.end - w.start)), kw = L.colors?.[i], y = y0 + ri * lh - (k > 0 && k < 1 ? Math.sin(k * Math.PI) * 1.5 * s : 0);
      ctx.lineWidth = 2 * s; ctx.strokeStyle = '#12061c'; ctx.strokeText(W[i], x, y); ctx.fillStyle = kw ? mixHex(M.dim, kw, 0.5) : M.dim; ctx.fillText(W[i], x, y);
      if (k > 0) {
        ctx.save(); ctx.beginPath(); ctx.rect(x - s, y - size * s, (ws[i] + s) * k + s, size * 2 * s); ctx.clip();
        if (kw) { ctx.shadowColor = kw; ctx.shadowBlur = (k > 0.85 ? 4 : 2) * s; } ctx.fillStyle = kw || M.lit; ctx.fillText(W[i], x, y); ctx.restore();
      }
      x += ws[i];
    }
  });
  if (L.sub) { ctx.textAlign = 'center'; fitFont(ctx, L.sub, 7.5 * s, 5 * s, maxW, FONT.zh); const y = y0 + (rows.length - 1) * lh + size * 0.55 * s + 6 * s; ctx.lineWidth = 1.5 * s; ctx.strokeStyle = '#12061c'; ctx.strokeText(L.sub, cx, y); ctx.fillStyle = M.right; ctx.fillText(L.sub, cx, y); }
  ctx.restore();
}
// bubble { x, y, text, style:'speech'|'thought', color, bg, border, size } — (x, y) = tail tip; kept inside the frame
function drawBubble(ctx, b, s, F, [wx, wy]) {
  ctx.save(); ctx.globalAlpha = b.alpha ?? 1; const fs = (b.size || 8) * s; ctx.font = `bold ${fs}px ${FONT.label}`; ctx.textAlign = 'center';
  const pw = Math.round(ctx.measureText(b.text).width + 8 * s), ph = Math.round(fs + 5 * s), m = 5 * s, th = b.style === 'thought';
  const x = clamp(wx * s, m + pw / 2, F.W * s - m - pw / 2), top = (F.pillY + 19) * s, y = clamp(wy * s - 4 * s, top + ph, F.dialog.y * s - 6 * s), bx = Math.round(x - pw / 2), by = Math.round(y - ph);
  const bg = b.bg || (th ? '#efe8ff' : '#fff8ec'), bd = b.border || (th ? '#9c8ab5' : '#ff6d9a'), ink = '#1a0a24', tx = clamp(wx * s, bx + 5 * s, bx + pw - 5 * s);
  const box = (c, X, Y, w, h) => { ctx.fillStyle = c; ctx.fillRect(Math.round(X), Math.round(Y), Math.round(w), Math.round(h)); };
  box(ink, bx, by - s, pw, ph + 2 * s); box(ink, bx - s, by, pw + 2 * s, ph); box(bd, bx, by, pw, ph); box(bg, bx + s, by + s, pw - 2 * s, ph - 2 * s);
  if (th) for (const [dy, r] of [[2, 1.5], [5.5, 1]]) { box(ink, tx - (r + 1) * s, y + dy * s - s, (2 * r + 2) * s, (r + 2) * s); box(bg, tx - r * s, y + dy * s, 2 * r * s, r * s); }
  else { box(ink, tx - 3 * s, y, 6 * s, 2 * s); box(ink, tx - 2 * s, y + 2 * s, 4 * s, s); box(ink, tx - s, y + 3 * s, 2 * s, s); box(bg, tx - 2 * s, y - s, 4 * s, 2 * s); box(bg, tx - s, y + s, 2 * s, s); }
  ctx.fillStyle = b.color || (th ? '#5a4a78' : '#d92862'); ctx.fillText(b.text, x, by + ph / 2 + s / 4); ctx.restore();
}
// itemGet { text, icon, color } — centred RPG "item get" banner under the top bar
function drawBanner(ctx, it, s, F) {
  ctx.save(); ctx.globalAlpha = it.alpha ?? 1; const label = `${it.icon || '◆'} ${it.text}`; ctx.font = `bold ${8 * s}px ${FONT.label}`; ctx.textAlign = 'center';
  const pw = Math.round(ctx.measureText(label).width + 14 * s), ph = 15 * s, x = Math.round((it.x ?? F.W / 2) * s - pw / 2), y = (it.y ?? F.pillY + 24) * s;
  ctx.fillStyle = '#14081c'; ctx.fillRect(x - s, y - s, pw + 2 * s, ph + 2 * s); ctx.fillStyle = 'rgba(42,21,69,0.95)'; ctx.fillRect(x, y, pw, ph); ctx.fillStyle = '#ffd257'; ctx.fillRect(x, y, pw, s); ctx.fillStyle = '#ff6596'; ctx.fillRect(x, y + ph - s, pw, s);
  ctx.fillStyle = '#12051c'; ctx.fillText(label, x + pw / 2 + s / 2, y + ph / 2 + s / 2); ctx.fillStyle = it.color || '#ffe875'; ctx.fillText(label, x + pw / 2, y + ph / 2); ctx.restore();
}
