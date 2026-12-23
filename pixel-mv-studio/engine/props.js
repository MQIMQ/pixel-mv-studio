// props.js — 手绘「微距特写」道具（1:1 原生像素重新绘制，绝不把小精灵放大，避免 mixel）
//   macroHand · macroCan(奶茶) · macroPhone(手机) · macroTicket(票根) · macroPolaroid(拍立得)
//   macroStarJar / macroLuckyStar(幸运星) · macroNotebook(笔记本) · topDownSlats(俯拍木板)
import { C, clamp, lerp, hash, dpick, glow } from './core.js';
import { castColors, shade } from './characters.js';
import { woodGrain } from './dither.js';

const INK = C('#1c0d1e'), CHEEK = C('#ff9ab2');

// ----- chibi mitten hand on a sleeve. (tipX, tipY) = fingertip, angle = direction the arm points
//       (0 = to the right, -0.5 = up-right, Math.PI + 0.5 = up-left). 袖子颜色自动取自角色配色。
//       who: 'boy' | 'girl'，preset / palette / outfit 与 pixelBoy / pixelGirl 相同（直接 ...BOY / ...GIRL），袖子与肤色和人物一致。
export function macroHand(p, tipX, tipY, { who = 'boy', preset = 'sunset', palette = {}, hairStyle, outfit, th = 22, angle = 0, len = 420 } = {}) {
  const K = castColors(who, { preset, palette, hairStyle, outfit }); p.fg++;
  const SKIN = C(K.skin), SKIN_DK = C(shade(K.skin, -0.16)), SKIN_HI = C(shade(K.skin, 0.45));
  const sleeve = C(K.sleeve), sleeveDk = C(shade(K.sleeve, -0.22)), sleeveHi = C(shade(K.sleeve, 0.22));
  const cuff = C(K.accent), cuffDk = C(shade(K.accent, -0.2));
  const c = Math.cos(angle), s = Math.sin(angle), fy = c < 0 ? -1 : 1;     // keep the thumb on top
  p.save(); p.transform([c, s, -s * fy, c * fy, tipX, tipY]);
  const hr = th * 0.62, vr = th * 0.5, wrist = -2 * hr + 2, cuffW = 7;
  // sleeve (ink edge, body, shade, highlight)
  p.rect(-len, -th / 2 - 2, len + wrist - cuffW + 1, th + 4, INK);
  p.rect(-len, -th / 2 - 1, len + wrist - cuffW, th + 2, sleeve);
  p.rect(-len, th / 2 - 4, len + wrist - cuffW, 3, sleeveDk);
  p.rect(-len, -th / 2 + 1, len + wrist - cuffW, 2, sleeveHi);
  // cuff band
  p.rect(wrist - cuffW - 1, -th / 2 - 3, cuffW + 2, th + 6, INK);
  p.rect(wrist - cuffW, -th / 2 - 2, cuffW, th + 4, cuff);
  p.rect(wrist - cuffW, th / 2 - 1, cuffW, 3, cuffDk);
  // mitten: ink rims, palm, thumb, highlight, knuckle creases, blush tip
  p.ell(-hr, 0, hr + 1.4, vr + 1.4, INK);
  p.ell(-hr * 1.05, -vr * 0.82, th * 0.24 + 1.4, th * 0.2 + 1.4, INK);
  p.ell(-hr, 0, hr, vr, SKIN);
  p.ell(-hr * 0.95, vr * 0.42, hr * 0.85, vr * 0.42, SKIN_DK);
  p.ell(-hr * 0.9, vr * 0.15, hr * 0.9, vr * 0.55, SKIN);
  p.ell(-hr * 1.05, -vr * 0.82, th * 0.24, th * 0.2, SKIN);
  p.ell(-hr * 1.2, -vr * 0.3, hr * 0.35, vr * 0.2, SKIN_HI);
  for (const k of [-0.28, 0.08, 0.42]) p.rect(-hr * 0.62, vr * k, hr * 0.5, 1, SKIN_DK);   // finger splits
  p.rect(-4, -1, 2, 2, CHEEK, 0.7);
  p.restore();
  return { tipX, tipY };
}
// ----- warm milk-tea can (cylinder) with label, heart, lid ring, steam
export function macroCan(p, cx, bottom, w = 44, h = 70, t = 0, { body = '#e9b77a', bodyDk = '#b87a42', band = '#fff1dc', heart = '#ff5c8a' } = {}) {
  p.fg++;
  const x0 = Math.round(cx - w / 2), y0 = Math.round(bottom - h);
  const [GX, GY] = p.tx(cx, bottom - h * 0.55); glow(p.fb, GX, GY, w * 1.4 * p.zoom, C('#ffb86b'), 0.32, 5, p.clip);
  p.rect(x0 - 1, y0 - 1, w + 2, h + 2, INK);
  p.face([x0, y0], [w, 0], [0, h], (u, v, X, Y) => {
    const k = u / w;                                    // cylinder shading: dark rim, warm body, highlight stripe
    let c = k < 0.12 ? C(bodyDk) : k > 0.9 ? dpick(C(body), C(bodyDk), (k - 0.9) / 0.1, X, Y) : C(body);
    if (k > 0.2 && k < 0.27) c = C('#ffe2b8');
    if (v > h * 0.36 && v < h * 0.66) c = k < 0.12 ? C('#e8d2b4') : k > 0.9 ? C('#e6d0b0') : C(band);
    if (v > h * 0.36 && v < h * 0.38) c = C(bodyDk);
    if (v > h * 0.64 && v < h * 0.66) c = C(bodyDk);
    return c;
  }, w, h);
  // lid ring + pull tab
  p.ell(cx, y0, w / 2 + 1, 5, INK); p.ell(cx, y0, w / 2, 4, C('#d9dbe6')); p.ell(cx, y0, w / 2 - 4, 2.5, C('#b8bccb'));
  p.rect(cx + 2, y0 - 2, 8, 3, C('#eef0f6')); p.rect(cx + 4, y0 - 1, 3, 1, C('#9a9eb0'));
  p.ell(cx, bottom, w / 2 + 1, 4, INK); p.ell(cx, bottom - 1, w / 2, 3, C(bodyDk));
  // pixel heart on the band
  const hy = y0 + h * 0.43;
  for (const [dx, dy] of [[-4, 0], [-3, 0], [1, 0], [2, 0], [-5, 1], [-4, 1], [-3, 1], [-2, 1], [-1, 1], [0, 1], [1, 1], [2, 1], [3, 1], [-4, 2], [-3, 2], [-2, 2], [-1, 2], [0, 2], [1, 2], [2, 2], [-3, 3], [-2, 3], [-1, 3], [0, 3], [1, 3], [-2, 4], [-1, 4], [0, 4], [-1, 5]]) p.rect(cx + dx, hy + dy, 1, 1, C(heart));
  p.rect(cx - 4, hy, 1, 1, C('#ffd0de'));
  // rising steam wisps (dithered, wavy)
  for (let i = 0; i < 3; i++) for (let k = 0; k < 16; k++) {
    const ph = (t * 0.9 + i * 0.33) % 1, yy = y0 - 6 - k * 2 - ph * 10, xx = cx - 10 + i * 10 + Math.sin(k * 0.6 + t * 3 + i) * 3;
    if ((k + i) % 2 === 0) p.rect(xx, yy, 2, 2, C('#fff8f0'), clamp(0.75 - k / 18) * (1 - ph * 0.6));
  }
}

// ----- intercity train ticket (paper, perforated stub, barcode, colour band). Returns text slots.
export function macroTicket(p, x, y, w = 120, h = 56, { band = '#5aa9e6', paper = '#fff4e6', paperDk = '#ead8c4', accent = '#ff6596' } = {}) {
  p.fg++;
  p.rect(x + 3, y + 3, w, h, C('#3a1f2a'), 0.35);                      // drop shadow
  p.rect(x - 1, y - 1, w + 2, h + 2, INK);
  p.face([x, y], [w, 0], [0, h], (u, v, X, Y) => dpick(C(paper), C(paperDk), (v / h) * 0.35 + hash(X, Y) * 0.15, X, Y), w, h);
  p.rect(x, y, w, 9, C(band)); p.rect(x, y + 9, w, 1, C('#2c4a7a'));
  const sx = x + Math.round(w * 0.74);
  for (let yy = y + 2; yy < y + h - 1; yy += 3) p.rect(sx, yy, 1, 1, C('#b8a08a'));   // perforation
  for (const ny of [y + h * 0.5]) { p.ell(x, ny, 3, 3, INK); p.ell(x + w, ny, 3, 3, INK); }
  for (let i = 0; i < 18; i++) p.rect(sx + 5 + i, y + h - 13, 1, (hash(i, 7) > 0.4 ? 8 : 6), C('#2a1e30'));
  p.rect(x + 8, y + h * 0.5 + 1, Math.round(w * 0.6), 1, C('#d2bca4'));
  p.rect(x + 6, y + h - 9, 14, 5, C(accent)); p.rect(x + 7, y + h - 8, 3, 3, C('#ffffff'));
  return { title: [x + w * 0.37, y + 5], from: [x + w * 0.2, y + h * 0.36], arrow: [x + w * 0.39, y + h * 0.36], to: [x + w * 0.58, y + h * 0.36], info: [x + w * 0.37, y + h * 0.72], stub: [x + w * 0.87, y + h * 0.33] };
}

// ----- polaroid: white frame, thick chin, photo area drawn by callback in LOCAL photo coords
export function macroPolaroid(p, x, y, w, h, photo, { tape = '#ffd7e6' } = {}) {
  p.fg++;
  const pw = w - 10, ph = Math.round(pw * 0.92);
  p.rect(x + 4, y + 4, w, h, C('#2a1424'), 0.38);
  p.rect(x - 1, y - 1, w + 2, h + 2, INK);
  p.rect(x, y, w, h, C('#fffdf7')); p.rect(x, y + h - 3, w, 3, C('#ece6dc'));
  p.rect(x + 4, y + 4, pw + 2, ph + 2, C('#3a2a3a'));
  p.clipRect(x + 5, y + 5, pw, ph, () => { p.translate(x + 5, y + 5); photo(p, pw, ph); });
  if (tape) { p.rect(x + w / 2 - 12, y - 5, 24, 9, C(tape), 0.85); p.rect(x + w / 2 - 12, y - 5, 24, 1, C('#ffffff'), 0.6); }
  return { capX: x + w / 2, capY: y + ph + 5 + (h - ph - 5) / 2 };
}

// ----- puffy folded lucky star
export function macroLuckyStar(p, cx, cy, r = 6, col = '#ffd54f', hi = '#fff6b8', dk = '#d89a1e') {
  p.fg++;
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.55 : r; pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
  p.poly(pts.map(([x, y]) => [x + (x - cx) * 0.18, y + (y - cy) * 0.18]), INK);
  p.poly(pts, (X, Y) => (Y > p.tx(cx, cy)[1] + r * 0.2 ? C(dk) : C(col)));
  p.rect(cx - r * 0.35, cy - r * 0.3, Math.max(1, r * 0.3), Math.max(1, r * 0.25), C(hi));
}
export function macroStarJar(p, cx, bottom, w = 30, h = 38, t = 0) {
  p.fg++;
  const x0 = Math.round(cx - w / 2), y0 = Math.round(bottom - h);
  p.rect(x0 - 1, y0 + 5, w + 2, h - 4, INK);
  p.rect(x0, y0 + 6, w, h - 6, C('#bfeaff'), 0.55);
  const cols = ['#ffd54f', '#ff7aa8', '#5ef2ff', '#b478ff', '#7cf08a', '#ff9b5e'];
  for (let i = 0; i < 22; i++) {
    const sx = x0 + 4 + hash(i, 3) * (w - 8), sy = bottom - 4 - hash(i, 4) * (h * 0.62);
    macroLuckyStar(p, sx, sy, 3 + (i % 2), cols[i % cols.length], '#ffffff', cols[(i + 3) % cols.length]);
  }
  p.rect(x0 + 2, y0 + 8, 2, h - 12, C('#ffffff'), 0.75);
  p.rect(x0 + 2, y0, w - 4, 7, INK); p.rect(x0 + 3, y0 + 1, w - 6, 5, C('#b0783e')); p.rect(x0 + 3, y0 + 1, w - 6, 1, C('#d89a5e'));
  p.rect(x0 + w / 2 - 6, y0 + 6, 12, 2, C('#ff5c8a'));
}

// ----- open retro notebook (top-down-ish), ruled pages; returns page rects for stickers/text
export function macroNotebook(p, x, y, w, h, { cover = '#c8584e', coverDk = '#8e3a36', page = '#fff6e6', rule = '#d8c8e0' } = {}) {
  p.fg++;
  p.rect(x + 5, y + 6, w, h, C('#1c0d1e'), 0.35);
  p.rect(x - 4, y - 4, w + 8, h + 8, INK);
  p.rect(x - 3, y - 3, w + 6, h + 6, C(cover)); p.rect(x - 3, y + h + 1, w + 6, 2, C(coverDk));
  const half = Math.floor(w / 2);
  for (const [px] of [[x], [x + half + 1]]) {
    p.rect(px, y, half - 1, h, C(page));
    for (let ry = y + 10; ry < y + h - 4; ry += 7) p.rect(px + 4, ry, half - 9, 1, C(rule));
    p.rect(px + 4, y + 4, 1, h - 8, C('#ffb0c4'), 0.7);
  }
  p.rect(x + half - 2, y, 4, h, C('#e6d6c2')); p.rect(x + half, y, 1, h, C('#b8a894'));      // gutter shadow
  for (let ry = y + 6; ry < y + h - 3; ry += 8) p.rect(x + half - 3, ry, 6, 3, C('#9aa0b4'));   // ring binder
  return { left: [x, y, half - 1, h], right: [x + half + 1, y, half - 1, h] };
}
// ----- smartphone close-up; screen(p, w, h) paints in LOCAL screen coords
export function macroPhone(p, cx, cy, w = 62, h = 104, screen = null, { body = '#2b2740', bg = '#1c2a5c' } = {}) {
  p.fg++;
  const x = Math.round(cx - w / 2), y = Math.round(cy - h / 2), sw = w - 8, sh = h - 16;
  p.rect(x + 4, y + 5, w, h, C('#10081c'), 0.35);
  p.rect(x, y - 1, w, h + 2, INK); p.rect(x - 1, y, w + 2, h, INK);
  p.rect(x + 1, y, w - 2, h, C(body)); p.rect(x, y + 1, w, h - 2, C(body)); p.rect(x + 1, y + 1, 1, h - 2, C(shade(body, 0.35)));
  p.rect(x + w / 2 - 7, y + 3, 14, 2, INK); p.rect(x + w / 2 - 5, y + h - 5, 10, 2, C(shade(body, 0.35)));
  p.rect(x + 4, y + 8, sw, sh, C(bg));
  if (!screen) return;
  p.clipRect(x + 4, y + 8, sw, sh, () => { p.translate(x + 4, y + 8); screen(p, sw, sh); });
}
// overhead bench slats (90° top-down) with per-pixel wood grain
export function topDownSlats(p, x, y, w, h, slatH = 22, gapH = 4) {
  for (let yy = y, i = 0; yy < y + h; yy += slatH + gapH, i++) {
    p.rect(x, yy + slatH, w, gapH, C('#2a1830'));
    p.face([x, yy], [w, 0], [0, slatH], (u, v) => (v < 1 ? C('#e0a070') : v > slatH - 2 ? C('#7a4428') : woodGrain(u, v + i * 17, '#b06c46', '#8a5032', '#c98454', i + 1)), w, slatH);
    p.rect(x + 18, yy + slatH / 2 - 2, 4, 4, C('#5a3a48')); p.rect(x + w - 22, yy + slatH / 2 - 2, 4, 4, C('#5a3a48'));
  }
}
