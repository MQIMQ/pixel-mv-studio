// characters.js — 可换色 Q 版主角（2.5 头身、1px 深色描边、58px 高）+ 小动物 / 图标 / 长椅
//
//   pixelBoy({ preset:'sunset', palette:{ top:'#3a7bd5' }, expr:'happy', pose:'wave', dir:'right', item:'milkTea', t:S.t })
//   pixelGirl({ … 同上 … })            → Sprite，用 p.sprite(sprite, x, feetY) 画到场景里（锚点 = 脚底中心）
//
//   preset     'sunset' | 'campus' | 'street'
//   palette    { hair, top, topAccent, bottom, shoe, accent, skin }  任意键可单独覆盖，暗部/高光自动推导
//   hairStyle  男 'swept' | 'curly' | 'cap'        女 'ponytail' | 'bob' | 'twintail'
//   outfit     男 'varsity' | 'vest' | 'hoodie'    女 'overall' | 'sailor' | 'bomber'
//   expr       happy smile calm shy sad teary tearySmile cheer surprised
//   pose       front left right back walk run sit wave holdItem cheerArms slash holdHands
//   dir        'left' | 'right' | 'front' | 'back'（可与任意 pose 组合）
//   item       milkTea star phone umbrella guitar heart flower gift sword mic bouquet；也可直接传 Spr 精灵或回调 (s, x, y) => {…}（x, y = 手的位置）
//   handSide   'left' | 'right'：holdHands 伸哪只手（默认朝向侧）；walking:true 让 holdHands 同时迈步
//   t          传入当前秒数即自动呼吸 / 眨眼 / 走路 / 挥手 / 发丝摆动；不传则静止
import { C, Spr, hex as toHex } from './core.js';
export { Spr };

const cache = new Map();
const memo = (key, fn) => { let v = cache.get(key); if (!v) { v = fn(); cache.set(key, v); } return v; };
const INK = '#1a1020', EYE = '#2a1a2e';

// lighten (k>0) / darken (k<0) a #rrggbb colour; darkening leans slightly cool, lightening slightly warm
export function shade(hex, k) {
  hex = toHex(hex);
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255], tgt = k > 0 ? [255, 246, 226] : [26, 12, 46], a = Math.abs(k);
  return '#' + c.map((v, i) => Math.round(v + (tgt[i] - v) * a).toString(16).padStart(2, '0')).join('');
}

// =====================================================================================
// 配色预设
// =====================================================================================
export const PALETTES = {
  // 夕阳海风：青绿棒球外套 × 向日葵 T 恤牛仔背带裙
  sunset: {
    boy: { hair: '#7a4630', top: '#2f8f98', topAccent: '#fff1d6', bottom: '#3d4c78', shoe: '#fff6ea', accent: '#ffb03b', hairStyle: 'swept', outfit: 'varsity' },
    girl: { hair: '#a3573a', top: '#ffd166', topAccent: '#fff6e0', bottom: '#4a78c2', shoe: '#ff7b5c', accent: '#ff6f59', hairStyle: 'ponytail', outfit: 'overall' },
  },
  // 校园青春：藏蓝针织背心 × 水手服
  campus: {
    boy: { hair: '#4a3040', top: '#3c5fa8', topAccent: '#ffffff', bottom: '#5a6078', shoe: '#6b3f34', accent: '#e8504f', hairStyle: 'swept', outfit: 'vest' },
    girl: { hair: '#5c3a30', top: '#fdfdff', topAccent: '#3c5fa8', bottom: '#3c5fa8', shoe: '#6b3f34', accent: '#e8504f', hairStyle: 'bob', outfit: 'sailor' },
  },
  // 街头潮流：番茄红卫衣 + 蓝卷发 × 紫色飞行夹克 + 樱粉双马尾
  street: {
    boy: { hair: '#35507f', top: '#ef5b48', topAccent: '#fff1d6', bottom: '#e0c89a', shoe: '#ffffff', accent: '#38e0c8', hairStyle: 'curly', outfit: 'hoodie' },
    girl: { hair: '#f0a3ae', top: '#6f58d8', topAccent: '#ffe07a', bottom: '#3a3560', shoe: '#ffffff', accent: '#38e0c8', hairStyle: 'twintail', outfit: 'bomber' },
  },
};
const SKIN = '#ffdcbc';
export const HAIR_STYLES = { boy: ['swept', 'curly', 'cap'], girl: ['ponytail', 'bob', 'twintail'] };
export const OUTFIT_STYLES = { boy: ['varsity', 'vest', 'hoodie'], girl: ['overall', 'sailor', 'bomber'] };
export const EXPRESSIONS = ['happy', 'smile', 'calm', 'shy', 'sad', 'teary', 'tearySmile', 'cheer', 'surprised'];
export const POSES = ['front', 'left', 'right', 'back', 'walk', 'sit', 'wave', 'holdItem', 'cheerArms', 'run', 'slash', 'holdHands'];
export const ITEMS = ['milkTea', 'star', 'phone', 'umbrella', 'guitar', 'heart', 'flower', 'gift', 'sword', 'mic', 'bouquet'];
const pick = (what, v, list) => { if (!list.includes(v)) throw new Error(`${what} 不支持 '${v}'，可选：${list.join(' / ')}`); return v; };

// resolved colours of a character — also used by props.js so macro hands match the cast
export function castColors(who, { preset = 'sunset', palette = {}, hairStyle, outfit } = {}) {
  pick('preset', preset, Object.keys(PALETTES));
  const P = { skin: SKIN, ...PALETTES[preset][who], ...palette };
  for (const k of ['hair', 'top', 'topAccent', 'bottom', 'shoe', 'accent', 'skin']) if (!/^#[0-9a-f]{6}$/i.test(P[k])) throw new Error(`palette.${k} 必须是 #rrggbb 格式，当前为 ${P[k]}`);
  P.hairStyle = pick('hairStyle', hairStyle || P.hairStyle, HAIR_STYLES[who]);
  P.outfit = pick('outfit', outfit || P.outfit, OUTFIT_STYLES[who]);
  P.sleeve = P.outfit === 'varsity' || P.outfit === 'vest' ? P.topAccent : P.top;
  return P;
}

// =====================================================================================
// 人物构建。局部坐标：x 以人物中轴为 0，y 0–61（61 = 脚底）；统一画「朝右 / 正面 / 背面」，朝左 = 镜像
// =====================================================================================
export const SIT = { bodyDrop: 6, seatAbove: 6 };       // 座面顶 = feetY - SIT.seatAbove
export const HAND = { holdItem: [15, -25], wave: [14, -41], holdHands: [23, -20] };   // 相对脚底锚点的手部位置（朝左时 x 取反）
const SW = 105, SH = 104, OX = 52, OY = 40;

function buildChibi(o) {
  const s = new Spr(SW, SH, OX, OY + 61), K = o.K, d = o.dir, back = o.back, girl = o.who === 'girl';
  const R = (x, y, w, h, c) => s.rect(OX + x, OY + y, w, h, c), D = (x, y, c) => s.set(OX + x, OY + y, c);
  const E = (x, y, rx, ry, c) => s.ell(OX + x + 0.5, OY + y + 0.5, rx, ry, c), PL = (pts, c) => s.poly(pts.map(([x, y]) => [OX + x + 0.5, OY + y]), c);
  const get = (x, y) => s.get(OX + x, OY + y);
  const f = o.walk, run = o.pose === 'run', walking = o.pose === 'walk' || o.moving, sit = o.pose === 'sit';
  const by = (sit ? SIT.bodyDrop : 0) + (run ? (f & 1 ? -2 : 0) : walking ? (f & 1 ? 0 : -1) : o.breathe), hy = 17 + by, sw = o.sway;
  const hair = K.hair, hairDk = shade(hair, -0.32), hairHi = shade(hair, 0.38);
  const top = K.top, topDk = shade(top, -0.24), acc = K.topAccent, accDk = shade(acc, -0.2);
  const bot = K.bottom, botDk = shade(bot, -0.28), sleeve = K.sleeve, sleeveDk = shade(sleeve, -0.24);
  const skin = K.skin, skinDk = shade(skin, -0.16), pop = K.accent, popDk = shade(pop, -0.25), shoe = K.shoe, sole = shade(shoe, -0.55);
  const skirt = girl && K.outfit !== 'bomber', shorts = girl && K.outfit === 'bomber';

  // ---------- hair that hangs behind the body ----------
  const strand = (pts, rs) => { // tapered blob chain
    for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k <= 6; k++) {
      const u = k / 6, r = rs[i] + (rs[i + 1] - rs[i]) * u;
      E(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u, r, r + 0.6, (x, y, dx) => (dx > 0.35 ? hairDk : hair));
    }
    const m = pts[Math.floor(pts.length / 2)]; D(Math.round(m[0]) - 2, Math.round(m[1]) - 1, hairHi); D(Math.round(m[0]) - 2, Math.round(m[1]), hairHi); D(Math.round(m[0]) - 1, Math.round(m[1]) + 2, hairHi);
  };
  const tie = (x, y) => { R(x - 1, y - 1, 3, 4, pop); D(x, y, shade(pop, 0.5)); };
  const ponytail = () => {
    const x = back ? 0 : -11;
    if (back) { strand([[0, hy - 8], [sw * 0.5, hy + 2], [sw, hy + 13], [sw * 1.5, hy + 19]], [4, 4.8, 3.6, 1.4]); tie(0, hy - 10); }
    else strand([[x, hy - 7], [x - 6 + sw * 0.3, hy - 3], [x - 7 + sw * 0.8, hy + 7], [x - 5 + sw * 1.3, hy + 16]], [3.2, 4.4, 3.8, 1.3]);
  };
  const twintails = () => { for (const q of [-1, 1]) { strand([[q * 11, hy - 4], [q * 15 + sw * 0.3, hy + 2], [q * 15 + sw * 0.8, hy + 11], [q * 13 + sw * 1.2, hy + 19]], [3, 4, 3.4, 1.2]); } };
  if (girl && !back) {
    if (K.hairStyle === 'ponytail') ponytail();
    if (K.hairStyle === 'twintail') twintails();
    if (K.hairStyle === 'bob') { PL([[-12, hy - 2], [12, hy - 2], [13, hy + 10], [10, hy + 13], [-10, hy + 13], [-13, hy + 10]], hairDk); }
  }

  // ---------- legs ----------
  const legCol = skirt || shorts ? skin : bot, legDk = skirt || shorts ? skinDk : botDk, sock = girl ? '#fffaf2' : null;
  const foot = (x, y) => { // 5px leg column → shoe pointing right (or neutral when front/back)
    const ex = d ? 1 : 0; R(x, y, 5, 3, shoe); R(x + (d ? 1 : 0), y + 1, 5, 2, shoe); D(x + 1, y + 1, pop); D(x + 2, y + 1, pop); R(x, y + 3, 5 + ex, 1, sole);
  };
  if (sit) {
    if (d) { // side: thighs forward, shins hanging
      for (const off of [-3, 0]) { R(6 + off, 52, 5, 6, off ? legDk : legCol); if (sock) R(6 + off, 54, 5, 3, sock); foot(6 + off, 57); }
      R(-7, 48, 17, 6, skirt ? bot : legCol); R(-7, 53, 17, 1, skirt ? botDk : legDk);
      if (shorts) R(-7, 48, 12, 6, bot);
    } else {
      for (const lx of [-6, 2]) { R(lx, 53, 5, 5, legCol); if (sock) R(lx, 55, 5, 2, sock); foot(lx, 57); }
      R(-7, 48, 15, 6, skirt || shorts ? bot : legCol); if (skirt) PL([[-8, 48], [8, 48], [10, 54], [-10, 54]], bot);
      R(skirt ? -10 : -7, 53, skirt ? 20 : 15, 1, skirt || shorts ? botDk : legDk); R(0, 50, 1, 4, skirt || shorts ? botDk : legDk);
    }
  } else {
    // [xOffset, lift] for far / near leg
    const G = run ? (d ? [[[13, -3], [-13, -5]], [[5, -2], [-4, -7]], [[-6, -5], [6, -3]], [[3, -7], [-3, -2]]][f] : [[[0, 0], [0, -5]], [[0, -2], [0, -2]], [[0, -5], [0, 0]], [[0, -2], [0, -2]]][f]) : walking ? (d ? [[[0, 0], [0, -2]], [[-4, -1], [4, 0]], [[0, -2], [0, 0]], [[4, 0], [-4, -1]]][f] : [[[0, 0], [0, 0]], [[0, -2], [0, 0]], [[0, 0], [0, 0]], [[0, 0], [0, -2]]][f]) : [[0, 0], [0, 0]];
    [[-6, legDk], [2, legCol]].forEach(([lx, c], i) => {
      const [ox, lift] = G[i], x = lx + ox;
      if (ox) PL([[lx, 45 + by], [lx + 5, 45 + by], [x + 5, 56 + lift], [x, 56 + lift]], c); else R(lx, 45 + by, 5, 11 + lift - by, c);
      if (!skirt && !shorts && !i) R(lx, 45 + by, 5, 11 + lift - by, ox ? null : legCol);
      if (skirt || shorts) { if (!ox) R(x, 45 + by, 5, 11 + lift - by, legCol); if (sock) R(x, 53 + lift, 5, 3, sock); }
      else if (!ox) R(lx + 4, 48 + by, 1, 6 + lift, legDk);
      foot(x, 56 + lift);
    });
    if (skirt) {
      PL([[-7, 41 + by], [7, 41 + by], [11 + sw * 0.4, 51 + by], [-11 + sw * 0.4, 51 + by]], bot);
      for (const x of [-6, -2, 2, 6]) s.line(OX + x, OY + 45 + by, OX + Math.round(x * 1.35 + sw * 0.4), OY + 50 + by, botDk);
      R(-9, 50 + by, 19, 1, K.outfit === 'sailor' ? acc === bot ? '#ffffff' : botDk : botDk);
    } else {
      R(-7, 42 + by, 15, shorts ? 8 : 6, bot); R(0, 45 + by, 1, shorts ? 5 : 3, botDk); if (shorts) { R(-7, 49 + by, 15, 1, botDk); }
    }
  }

  // ---------- torso ----------
  PL([[-6, 28 + by], [6, 28 + by], [8, 31 + by], [8, 44 + by], [-8, 44 + by], [-8, 31 + by]], top);
  R(-8, 32 + by, 2, 11, topDk); R(-8, 42 + by, 17, 1, topDk);
  if (!back) R(-2, 27 + by, 5, 2, skinDk);
  if (K.outfit === 'varsity') {
    R(-8, 42 + by, 17, 1, acc); R(-8, 43 + by, 17, 1, topDk);
    if (!back) { PL([[-4, 28 + by], [4, 28 + by], [0, 35 + by]], '#ffffff'); R(0, 34 + by, 1, 8, topDk); for (const y of [36, 39]) D(1, y + by, pop); for (const [x, y] of [[4, 34], [3, 35], [4, 35], [5, 35], [4, 36]]) D(x, y + by, pop); }
    else { R(-3, 33 + by, 7, 1, acc); for (const [x, y] of [[0, 35], [-1, 36], [0, 36], [1, 36], [-2, 37], [-1, 37], [0, 37], [1, 37], [2, 37], [-1, 38], [1, 38]]) D(x, y + by, pop); }
  } else if (K.outfit === 'vest') {
    if (!back) { PL([[-5, 28 + by], [5, 28 + by], [0, 36 + by]], acc); R(0, 30 + by, 1, 5, pop); R(-1, 30 + by, 3, 1, pop); D(-1, 33 + by, pop); D(1, 33 + by, pop); D(-5, 29 + by, accDk); D(5, 29 + by, accDk); }
    else R(-5, 28 + by, 11, 2, acc);
    R(-8, 40 + by, 17, 1, pop); R(-8, 42 + by, 17, 1, acc);
  } else if (K.outfit === 'hoodie') {
    R(-7, 28 + by, 15, 3, topDk); if (!back) { R(-3, 28 + by, 7, 2, shade(top, -0.45)); R(-3, 31 + by, 1, 3, acc); R(3, 31 + by, 1, 3, acc); }
    R(-8, 36 + by, 17, 3, acc); R(-8, 37 + by, 17, 1, pop); if (back) PL([[-6, 28 + by], [6, 28 + by], [4, 35 + by], [-4, 35 + by]], topDk);
  } else if (K.outfit === 'overall') {
    R(-6, 36 + by, 13, 8, bot); R(-6, 29 + by, 2, 8, bot); R(5, 29 + by, 2, 8, bot); R(-6, 36 + by, 13, 1, shade(bot, 0.3));
    if (!back) { R(-2, 38 + by, 5, 4, shade(bot, 0.16)); D(-6, 36 + by, pop); D(6, 36 + by, pop); D(0, 39 + by, pop); D(-1, 39 + by, pop); D(1, 39 + by, pop); D(0, 40 + by, pop); } else { s.line(OX - 5, OY + 30 + by, OX + 5, OY + 36 + by, botDk); s.line(OX + 5, OY + 30 + by, OX - 5, OY + 36 + by, botDk); }
  } else if (K.outfit === 'sailor') {
    if (!back) { PL([[-7, 28 + by], [7, 28 + by], [5, 33 + by], [0, 37 + by], [-5, 33 + by]], acc); PL([[-3, 28 + by], [3, 28 + by], [0, 33 + by]], skin); R(-2, 34 + by, 5, 2, pop); D(-3, 36 + by, pop); D(3, 36 + by, pop); D(-2, 37 + by, popDk); D(2, 37 + by, popDk); D(0, 34 + by, popDk); }
    else { R(-7, 28 + by, 15, 8, acc); R(-6, 34 + by, 13, 1, '#ffffff'); }
  } else if (K.outfit === 'bomber') {
    if (!back) { R(-3, 29 + by, 7, 13, acc); R(-3, 34 + by, 7, 1, pop); R(-4, 29 + by, 1, 13, topDk); R(4, 29 + by, 1, 13, topDk); }
    else { for (const [x, y] of [[0, 34], [-1, 35], [1, 35], [-2, 36], [0, 36], [2, 36], [-1, 37], [1, 37], [0, 38]]) D(x, y + by, pop); }
    R(-8, 41 + by, 17, 2, topDk);
  }

  // ---------- arms: shoulder → elbow → hand, 3px sleeve with a soft inner edge over the torso ----------
  const arm = (side, ex, ey, hx, hy2) => {
    const P = [[side * 8, 33 + by], [ex, ey + by], [hx, hy2 + by]], pts = [];
    for (let i = 0; i < 2; i++) { const [a, b] = [P[i], P[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))); for (let k = 0; k <= n; k++) pts.push([Math.round(a[0] + ((b[0] - a[0]) * k) / n), Math.round(a[1] + ((b[1] - a[1]) * k) / n)]); }
    const edge = (x, y) => { for (const [i, j] of [[-2, 0], [2, 0], [0, 2], [0, -2]]) if (get(x + i, y + j)) for (let q = -1; q <= 1; q++) { const X = i ? x + i : x + q, Y = i ? y + q : y + j; if (get(X, Y)) D(X, Y, sleeveDk); } };
    for (const [x, y] of pts.slice(2)) edge(x, y);
    pts.forEach(([x, y], i) => R(x - 1, y - 1, 3, 3, i > pts.length - 4 ? pop : sleeve));
    for (const [x, y] of pts.slice(0, -3)) D(x + side, y, sleeveDk);
    R(hx - 1, hy2 + by - 1, 3, 3, skin); D(hx + side, hy2 + by + 1, skinDk);
  };
  const waveX = o.wave ? 2 : 0, swing = walking && d ? [0, 3, 0, -3][f] : 0;
  const drawArms = () => {
    if (o.item === 'guitar') return;
    if (o.pose === 'cheerArms') { arm(-1, -12, 28, -14, 18 - o.wave); arm(1, 12, 28, 14, 18 - o.wave); return; }
    if (run) { const k = [1, 0.3, -1, -0.3][f], far = d ? [[8 + 3 * k, 38], [8 + 8 * k, 35 - Math.abs(k) * 2]] : [[11, 37], [9, 33 + 3 * k]], nr = d ? [[-8 - 3 * k, 38], [-8 - 6 * k, 39 - 3 * k]] : [[-11, 37], [-9, 33 - 3 * k]]; arm(-1, ...nr[0], ...nr[1]); if (o.item) arm(1, 10, 38, 15, 36); else arm(1, ...far[0], ...far[1]); return; }
    if (o.pose === 'slash') { const [ex, ey, hx, hy2] = [[13, 27, 14, 19], [14, 31, 19, 28], [13, 36, 19, 38]][o.slash]; if (d) arm(-1, -11, 37, -12, 41); else arm(-1, -10, 38, -10, 43); arm(1, ex, ey, hx, hy2); return; }
    if (o.pose === 'holdHands') { const q = o.hold; arm(-q, -q * 10, 38, o.item ? -q * 14 : -q * 10, o.item ? 37 : 43); arm(q, q * 15, 38, q * 22, 41); return; }
    const free = (q) => (sit ? arm(q, q * 9, 39, q * 5, 43) : arm(q, q * 10 - swing * q * 0.5, 38, q * 10 - swing * q, 43));
    free(-1);
    if (o.pose === 'wave') arm(1, 13, 30, 14 + waveX, 20);
    else if (o.item === 'umbrella') arm(1, 11, 37, 12, 32);
    else if (o.item === 'mic') arm(1, 13, 38, 9 + d * 2, 30);
    else if (o.item === 'gift' || o.item === 'bouquet') { arm(1, 10, 38, 12, 38); }
    else if (o.item) arm(1, 10, 38, 15, 36);
    else free(1);
  };

  // ---------- head ----------
  const cap = () => { // crown volume shared by all styles
    E(0, hy - 1, 11.2, 10.4, (x, y, dx, dy) => (dx > 0.62 && dy > -0.2 ? hairDk : hair));
  };
  const sheen = () => { for (const [x, y] of [[-7, -4], [-6, -5], [-5, -6], [-4, -6], [-3, -7], [2, -7], [3, -7], [4, -6]]) D(x, hy + y, hairHi); };
  const headBack = () => {
    cap(); E(0, hy + 3, 10, 7.4, (x, y, dx, dy) => (dy > 0.45 || dx > 0.55 ? hairDk : hair)); sheen();
    if (girl) {
      if (K.hairStyle === 'bob') { PL([[-12, hy - 2], [12, hy - 2], [13, hy + 10], [10, hy + 13], [-10, hy + 13], [-13, hy + 10]], hair); for (const x of [-7, -2, 3, 8]) R(x, hy + 4, 1, 8, hairDk); }
      if (K.hairStyle === 'ponytail') ponytail();
      if (K.hairStyle === 'twintail') { twintails(); for (const q of [-1, 1]) tie(q * 11, hy - 4); R(0, hy - 8, 1, 14, hairDk); }
    } else {
      R(-4, hy + 9, 9, 2, hairDk);
      if (K.hairStyle === 'curly') curls();
      if (K.hairStyle === 'cap') capHat();
      if (K.hairStyle === 'swept') cowlick();
    }
  };
  const curls = () => { for (const [x, y, r] of [[-10, -3, 3.4], [-8, -8, 3.6], [-3, -11, 3.8], [3, -11, 3.8], [8, -8, 3.6], [10, -3, 3.4]]) E(x, hy + y, r, r, (X, Y, dx, dy) => (dx + dy > 0.8 ? hairDk : dx + dy < -1 ? hairHi : hair)); };
  const cowlick = () => { R(-1, hy - 13, 3, 2, hair); R(1, hy - 15, 3, 2, hair); D(3, hy - 16, hair); D(4, hy - 16, hair); };
  const capHat = () => {
    E(0, hy - 4, 11.6, 8.6, (x, y, dx, dy) => (dy > 0.32 ? null : dx > 0.55 ? popDk : pop)); R(-11, hy - 3, 23, 2, popDk); D(0, hy - 13, shade(pop, 0.4)); R(0, hy - 11, 1, 7, popDk);
    if (!back) { R(d ? 3 : -8, hy - 2, d ? 14 : 17, 2, pop); R(d ? 3 : -8, hy, d ? 14 : 17, 1, popDk); R(-3 + d * 3, hy - 9, 5, 3, '#ffffff'); }
  };
  const head = () => {
    cap();
    const fx = d * 1.4;
    if (!girl) { R(-11, hy + 2, 2, 4, skin); D(-11, hy + 5, skinDk); if (!d) R(10, hy + 2, 2, 4, skin); }
    E(fx, hy + 2.6, 9.1, 7.7, (x, y, dx, dy) => (dy > 0.82 || dx < -0.9 ? skinDk : skin));
    // bangs
    if (K.hairStyle === 'swept' || K.hairStyle === 'cap') PL([[-11, hy - 5], [11, hy - 5], [11, hy + 3], [9, hy + 1], [7, hy - 2], [3, hy - 3], [0, hy], [-4, hy + 1.6], [-7, hy + 0.6], [-9, hy + 4], [-11, hy + 4]], hair);
    else if (K.hairStyle === 'curly') { PL([[-11, hy - 5], [11, hy - 5], [11, hy + 2], [9, hy], [-9, hy], [-11, hy + 3]], hair); for (const x of [-7, -2, 3, 7]) E(x, hy - 1, 2.7, 2.2, hair); D(-2, hy - 1, hairHi); D(4, hy - 1, hairHi); }
    else if (K.hairStyle === 'ponytail') { PL([[-11, hy - 5], [11, hy - 5], [11, hy + 9], [9, hy + 7], [8, hy], [4, hy - 3], [2, hy], [-2, hy + 1], [-5, hy - 1], [-8, hy + 1], [-9, hy + 7], [-11, hy + 9]], hair); }
    else if (K.hairStyle === 'bob') { PL([[-11, hy - 5], [11, hy - 5], [12, hy + 9], [10, hy + 12], [8, hy + 9], [8, hy], [-7, hy], [-8, hy + 9], [-10, hy + 12], [-12, hy + 9]], hair); for (const x of [-4, 0, 4]) R(x, hy - 2, 1, 2, hairDk); R(-12, hy + 4, 1, 5, hairDk); R(11, hy + 4, 1, 5, hairDk); }
    else if (K.hairStyle === 'twintail') { PL([[-11, hy - 5], [11, hy - 5], [11, hy + 6], [9, hy + 5], [8, hy], [5, hy + 1], [0, hy - 4], [-5, hy + 1], [-8, hy], [-9, hy + 5], [-11, hy + 6]], hair); R(0, hy - 10, 1, 5, hairDk); }
    sheen();
    if (K.hairStyle === 'curly') curls();
    if (K.hairStyle === 'swept') cowlick();
    if (K.hairStyle === 'cap') capHat();
    if (K.hairStyle === 'ponytail') { tie(-10, hy - 7); D(3, hy - 12, hair); R(0, hy - 13, 3, 1, hair); }
    if (K.hairStyle === 'twintail') for (const q of [-1, 1]) tie(q * 11, hy - 4);
    if (K.hairStyle === 'bob') { R(6, hy - 5, 3, 1, pop); R(7, hy - 6, 1, 3, pop); }     // star pin
    face();
  };
  const face = () => {
    const x1 = -5 + d * 2, x2 = 3 + d * 2, w2 = 3, mx = d * 2, iris = shade(hair, 0.18), x = o.expr;
    const brow = (sl) => { const c = hairDk; D(x1, hy + (sl > 0 ? 1 : 0), c); D(x1 + 1, hy, c); D(x1 + 2, hy + (sl > 0 ? -1 : 0), c); D(x2, hy + (sl > 0 ? -1 : 0), c); D(x2 + 1, hy, c); D(x2 + 2, hy + (sl > 0 ? 1 : 0), c); };
    const open = (ex, w) => { R(ex, hy + 1, w, 4, EYE); D(ex, hy + 2, '#ffffff'); D(ex + 1, hy + 4, iris); };
    const arc = (ex, up) => { D(ex, hy + (up ? 3 : 2), EYE); D(ex + 1, hy + (up ? 2 : 3), EYE); D(ex + 2, hy + (up ? 3 : 2), EYE); };
    const T = '#6fdcff', TH = '#e2fbff', LIP = '#c8485f';
    if (x === 'happy' || x === 'cheer') { arc(x1, true); arc(x2, true); }
    else if (x === 'shy' || (o.blink && x !== 'surprised')) { arc(x1, false); arc(x2, false); }
    else if (x === 'surprised') { for (const ex of [x1, x2]) { R(ex, hy, 3, 5, '#ffffff'); R(ex, hy + 1, 3, 3, EYE); D(ex, hy + 1, '#ffffff'); } }
    else if (x === 'sad') { for (const ex of [x1, x2]) { R(ex, hy + 2, 3, 3, EYE); D(ex, hy + 3, '#ffffff'); } brow(1); }
    else if (x === 'teary' || x === 'tearySmile') { for (const ex of [x1, x2]) { R(ex, hy + 1, 3, 4, EYE); D(ex, hy + 2, '#ffffff'); D(ex + 2, hy + 3, '#ffffff'); R(ex, hy + 5, 3, 1, T); } brow(1); R(x1, hy + 6, 1, 2, T); D(x1, hy + 7, TH); if (x === 'teary') { R(x2 + 2, hy + 6, 1, 2, T); } }
    else { open(x1, 3); open(x2, w2); }
    // cheeks
    const strong = ['shy', 'cheer', 'tearySmile'].includes(x), ck = '#ff9d9a';
    R(x1 - 2, hy + 5, strong ? 3 : 2, strong ? 2 : 1, ck); R(x2 + (strong ? 2 : 3), hy + 5, strong ? 3 : 2, strong ? 2 : 1, ck);
    // mouth
    const m = hy + 6;
    if (x === 'happy' || x === 'cheer') { R(mx - 1, m, 3, 2, '#a3324c'); D(mx, m + 1, '#ff8fa0'); if (x === 'cheer') { R(mx - 1, m, 3, 1, '#ffffff'); R(mx - 1, m + 1, 3, 1, '#a3324c'); D(mx, m + 2, '#ff8fa0'); } }
    else if (x === 'smile' || x === 'tearySmile' || !x) { D(mx - 1, m, LIP); D(mx, m + 1, LIP); D(mx + 1, m, LIP); }
    else if (x === 'surprised') { R(mx, m, 2, 2, '#a3324c'); }
    else if (x === 'sad') { D(mx - 1, m + 1, LIP); D(mx, m, LIP); D(mx + 1, m + 1, LIP); }
    else if (x === 'teary') { D(mx - 1, m, LIP); D(mx, m + 1, LIP); D(mx + 1, m, LIP); D(mx + 2, m + 1, LIP); }
    else R(mx, m, 2, 1, LIP); // calm / shy
  };

  // ---------- items ----------
  const guitar = () => {
    const w = '#d98a3d', wd = '#96521f';
    s.line(OX + 6, OY + 37 + by, OX + 20, OY + 29 + by, '#4a2c24'); s.line(OX + 6, OY + 38 + by, OX + 20, OY + 30 + by, '#7a4a34'); R(20, 26 + by, 4, 4, '#4a2c24'); D(21, 26 + by, '#ffe08a'); D(23, 28 + by, '#ffe08a');
    E(2, 40 + by, 5, 4.4, w); E(-4, 42 + by, 6, 5.4, (x, y, dx, dy) => (dy > 0.55 ? wd : w)); E(-1, 41 + by, 1.8, 1.8, '#3a1c18'); R(-7, 42 + by, 1, 3, wd);
    arm(-1, -11, 38, -4, 40); arm(1, 12, 36, 14, 33);
  };
  const umbrella = () => {
    const ux = 12; s.line(OX + ux, OY - 10 + by, OX + ux, OY + 32 + by, '#4a3a5c'); const c = o.umbrella || pop, cD = shade(c, -0.25), cH = shade(c, 0.3), cx = 5;
    PL([[cx - 22, 1 + by], [cx - 19, -7 + by], [cx - 11, -13 + by], [cx, -16 + by], [cx + 11, -13 + by], [cx + 19, -7 + by], [cx + 22, 1 + by]], c);
    PL([[cx - 8, 1 + by], [cx - 5, -12 + by], [cx, -16 + by], [cx + 5, -12 + by], [cx + 8, 1 + by]], cH); PL([[cx + 12, 1 + by], [cx + 9, -13 + by], [cx + 19, -7 + by], [cx + 22, 1 + by]], cD);
    R(cx, -18 + by, 1, 2, '#4a3a5c'); for (let x = -20; x <= 20; x += 8) R(cx + x, by, 3, 1, 0);
  };

  // ---------- compose ----------
  if (back) { drawArms(); headBack(); if (o.item === 'umbrella') umbrella(); }
  else {
    const armsOver = o.pose === 'cheerArms' || o.pose === 'wave';
    if (!armsOver) drawArms();
    head();
    if (armsOver) drawArms();
    if (o.item === 'guitar') guitar();
    else if (o.item === 'umbrella') { umbrella(); R(11, 31 + by, 3, 3, skin); }
    else if (o.item) {
      const [hx, hy2] = o.pose === 'cheerArms' ? [14, 18 - o.wave] : o.pose === 'wave' ? [14 + waveX, 20] : o.pose === 'slash' ? [[14, 19], [19, 28], [19, 38]][o.slash] : o.pose === 'holdHands' ? [-o.hold * 14, 37] : o.item === 'mic' ? [9 + d * 2, 30] : o.item === 'gift' || o.item === 'bouquet' ? [12, 38] : [15, 36];
      drawItem(s, o.item, OX + hx, OY + hy2 + by, o.pose === 'slash' ? [-1.95, -0.7, 0.25][o.slash] : -1.25); R(hx - 1, hy2 + by, 3, 2, skin);
    }
  }
  if (run && d) { // 整体前倾：越靠上越往前错位
    const src = s.d.slice(); s.d.fill(0); for (let y = 0; y < SH; y++) { const k = Math.max(0, Math.round(((OY + 46 - y) / 46) * 6)); for (let x = 0; x < SW; x++) if (x - k >= 0) s.d[y * SW + x] = src[y * SW + x - k]; }
  }
  s.outline(INK);
  if (s.halo) { // 发光剑：描边外再撒一圈抖动亮点
    for (const [x, y] of s.halo) for (const [i, j] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2], [2, -2], [-2, 2]]) { const X = Math.round(x + i), Y = Math.round(y + j); if (((X + Y) & 1) === 0 && ((X * 3 + Y) & 3) !== 1 && !s.get(X, Y)) s.set(X, Y, '#7cf0ff'); }
  }
  return s;
}
function mirror(s) {
  const m = new Spr(s.w, s.h, s.w - 1 - s.ax, s.ay);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) m.d[y * s.w + s.w - 1 - x] = s.d[y * s.w + x];
  return m;
}

const sprIds = new WeakMap(); let sprSeq = 0;
function human(who, { preset, palette, hairStyle, outfit, expr = 'smile', pose = 'front', dir, item = null, t = null, walk, walking = false, handSide, seed = who === 'girl' ? 3 : 1, umbrella = null } = {}) {
  pick('expr', expr, EXPRESSIONS); pick('pose', pose, POSES); if (typeof item === 'string') pick('item', item, ITEMS); else if (item && !(item instanceof Spr) && typeof item !== 'function') throw new Error('item 只能是道具名、Spr 精灵或 (s, x, y) => {…} 回调');
  const D = pick('dir', dir || (['left', 'right', 'front', 'back'].includes(pose) ? pose : ['walk', 'run', 'slash', 'holdItem', 'holdHands'].includes(pose) || item ? 'right' : 'front'), ['left', 'right', 'front', 'back']);
  if (pose === 'holdItem' && !item) item = 'milkTea';
  const T = t == null ? null : t + seed * 1.37, base = ['left', 'right', 'front', 'back'].includes(pose) ? 'stand' : pose;
  const o = {
    who, K: castColors(who, { preset, palette, hairStyle, outfit }), expr, item, umbrella, pose: base, back: D === 'back', dir: D === 'left' || D === 'right' ? 1 : 0,
    walk: base === 'walk' || base === 'run' || walking ? (walk ?? (t == null ? (base === 'run' ? 0 : 1) : Math.floor(t * (base === 'run' ? 11 : 7)) & 3)) & 3 : 0,
    moving: base === 'holdHands' && !!walking, slash: base === 'slash' ? (t == null ? 1 : [0, 0, 1, 2, 2, 2, 1][Math.floor(t * 9) % 7]) : 0,
    hold: base !== 'holdHands' ? 1 : D === 'left' || D === 'right' ? (handSide && handSide !== D ? -1 : 1) : handSide === 'left' ? -1 : 1,
    breathe: T == null || base === 'cheerArms' || base === 'slash' ? 0 : Math.sin(T * 2.6) > 0.35 ? 1 : 0,
    blink: T != null && T % 3.1 < 0.13, wave: T == null ? 0 : Math.floor(T * 5) & 1,
    sway: T == null ? 0 : base === 'run' ? -4 + Math.round(Math.sin(T * 11)) : base === 'walk' ? -2 + Math.round(Math.sin(T * 7)) : Math.round(Math.sin(T * 1.9) * 1.6),
  };
  const make = () => { const s = buildChibi(o); return D === 'left' ? mirror(s) : s; };
  if (typeof item === 'function') return make();                                         // 回调道具可能随时间变化，不缓存
  if (item instanceof Spr && !sprIds.has(item)) sprIds.set(item, ++sprSeq);
  return memo(`${who}|${D}|${JSON.stringify(item instanceof Spr ? { ...o, item: 'SPR' + sprIds.get(item) } : o)}`, make);
}
export const pixelBoy = (opts = {}) => human('boy', opts);
export const pixelGirl = (opts = {}) => human('girl', opts);

// 路人：同一套骨架 + 8 组不同配色 / 发型，i 任意整数
const NPC = [
  ['boy', { hair: '#3a2b28', top: '#58b368', topAccent: '#f4fff0', bottom: '#4a4a6a', shoe: '#f2f2f2', accent: '#ffd54f' }, 'curly', 'hoodie'],
  ['girl', { hair: '#4a2b22', top: '#ff9f6b', topAccent: '#fff4d4', bottom: '#6a4a8c', shoe: '#fff2e6', accent: '#4ad0c0' }, 'bob', 'overall'],
  ['boy', { hair: '#8a5a34', top: '#8a6ad8', topAccent: '#efe6ff', bottom: '#33405e', shoe: '#ffffff', accent: '#ff6f91' }, 'cap', 'varsity'],
  ['girl', { hair: '#d99a4e', top: '#ffffff', topAccent: '#e8607c', bottom: '#e8607c', shoe: '#7a3a4a', accent: '#5ab4f0' }, 'twintail', 'sailor'],
  ['boy', { hair: '#55565e', top: '#c98a3a', topAccent: '#fff8ea', bottom: '#4c4038', shoe: '#4e3428', accent: '#7ab86a' }, 'swept', 'vest'],
  ['girl', { hair: '#6a3a5c', top: '#4a9ae0', topAccent: '#eaf6ff', bottom: '#f0e2c8', shoe: '#ffffff', accent: '#ffcf4a' }, 'ponytail', 'bomber'],
];
export function npcSprite(i = 0, opts = {}) { const [who, palette, hairStyle, outfit] = NPC[((i % NPC.length) + NPC.length) % NPC.length]; return human(who, { palette, hairStyle, outfit, seed: i * 1.7 + 5, ...opts }); }

// ---------- distant mini cast (手绘 ~24px，远景用；绝不缩小主角精灵) ----------
export function pixelMini(who = 'boy', { preset, palette, hairStyle, outfit, pose = 'stand', dir = 'front' } = {}) {
  const K = castColors(who, { preset, palette, hairStyle, outfit });
  return memo(`MINI|${who}|${pose}|${dir}|${JSON.stringify(K)}`, () => {
    const s = new Spr(21, 30, 10, 27), X = 10, girl = who === 'girl', hd = shade(K.hair, -0.32), back = dir === 'back', d = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
    if (girl) { if (K.hairStyle === 'ponytail') s.ell(X - (d || 1) * 6, 10, 2, 4.5, hd); if (K.hairStyle === 'twintail') { s.ell(X - 6, 10, 1.8, 4.5, hd); s.ell(X + 7, 10, 1.8, 4.5, hd); } if (K.hairStyle === 'bob') s.rect(X - 5, 6, 11, 7, hd); }
    for (const x of [X - 2, X + 1]) { s.rect(x, 20, 2, 5, girl ? K.skin : K.bottom); s.rect(x, 25, 2, 2, K.shoe); }
    s.rect(X - 3, 12, 7, 7, K.top); s.rect(X - 3, 16, 7, 1, K.topAccent); if (girl) s.poly([[X - 3, 18], [X + 4, 18], [X + 5, 22], [X - 4, 22]], K.bottom); else s.rect(X - 3, 19, 7, 2, K.bottom);
    s.rect(X - 4, 13, 1, 5, K.sleeve); if (pose === 'wave') { s.rect(X + 4, 8, 1, 5, K.sleeve); s.rect(X + 4, 6, 2, 2, K.skin); } else s.rect(X + 4, 13, 1, 5, K.sleeve);
    s.ell(X + 0.5, 6.5, 5.2, 5, K.hair);
    if (!back) { s.ell(X + 0.5 + d * 0.6, 8, 4, 3.2, K.skin); s.rect(X - 4, 4, 9, 2, K.hair); s.rect(X - 2 + d, 7, 1, 2, EYE); s.rect(X + 2 + d, 7, 1, 2, EYE); }
    if (K.hairStyle === 'cap') s.rect(X - 4, 2, 9, 3, K.accent);
    s.outline(INK); return s;
  });
}

// =====================================================================================
// 手持道具（描边前画进人物精灵；底部中心 = 手）
// =====================================================================================
function drawItem(s, kind, cx, bot, angle = -1.25) {
  if (typeof kind === 'function') { kind(s, cx, bot); return; }
  if (kind instanceof Spr) { const x0 = cx - (kind.w >> 1), y0 = bot - kind.h + 2; for (let y = 0; y < kind.h; y++) for (let x = 0; x < kind.w; x++) if (kind.d[y * kind.w + x]) s.set(x0 + x, y0 + y, kind.d[y * kind.w + x]); return; }
  if (kind === 'milkTea') {
    const x = cx - 3, y = bot - 9;
    s.rect(x, y + 2, 7, 8, '#d9a066'); s.rect(x, y + 2, 2, 8, '#f0c890'); s.rect(x, y + 1, 7, 2, '#fffaf0'); s.rect(x + 4, y - 3, 1, 4, '#ff6f91');
    for (const [i, j] of [[1, 8], [3, 9], [5, 8], [2, 7], [4, 7]]) s.set(x + i, y + j, '#4a2a24'); s.set(x + 5, y + 4, '#fff0d8');
  } else if (kind === 'star') { stamp(s, STAR, cx - 4, bot - 8, { 1: '#ffd54f', 2: '#fff6b8', 3: '#e8a030' }); }
  else if (kind === 'heart') { stamp(s, HEART, cx - 4, bot - 7, { 1: '#ff4d6d', 2: '#ffc2cc', 3: '#c8304f' }); }
  else if (kind === 'phone') { s.rect(cx - 2, bot - 8, 5, 9, '#2e2a44'); s.rect(cx - 1, bot - 7, 3, 6, '#7ce8ff'); s.set(cx - 1, bot - 7, '#ffffff'); s.set(cx + 1, bot - 3, '#ff7aa8'); }
  else if (kind === 'flower') { s.rect(cx, bot - 5, 1, 7, '#4a9a5c'); s.set(cx + 1, bot - 2, '#7cd08a'); for (const [i, j] of [[0, -8], [-2, -7], [2, -7], [-1, -5], [1, -5]]) s.rect(cx + i, bot + j, 2, 2, '#ff8fb3'); s.rect(cx, bot - 7, 2, 2, '#ffe07a'); }
  else if (kind === 'gift') { // 红金礼盒
    const x = cx - 6, y = bot - 10; s.rect(x, y + 3, 13, 9, '#e8364e'); s.rect(x, y + 3, 2, 9, '#ff7a86'); s.rect(x, y + 11, 13, 1, '#a81f3a'); s.rect(x - 1, y, 15, 3, '#ff5a68'); s.rect(x - 1, y + 2, 15, 1, '#b8243e'); s.rect(x + 5, y, 3, 12, '#ffd257'); s.rect(x + 5, y, 1, 12, '#fff0a8');
    s.rect(x + 2, y - 4, 4, 3, '#ffd257'); s.rect(x + 7, y - 4, 4, 3, '#ffd257'); s.rect(x + 3, y - 3, 2, 1, '#c88a20'); s.rect(x + 8, y - 3, 2, 1, '#c88a20'); s.rect(x + 5, y - 2, 3, 2, '#fff0a8');
  } else if (kind === 'sword') { // 发光像素剑：从手沿 angle 伸出
    const c = Math.cos(angle), q = Math.sin(angle), at = (d, n = 0) => [cx + 0.5 + c * d - q * n, bot + 0.5 + q * d + c * n], ln = (d0, d1, n, col) => s.line(...at(d0, n).map(Math.floor), ...at(d1, n).map(Math.floor), col);
    ln(5, 24, -1, '#5ce8ff'); ln(5, 24, 1, '#a878ff'); ln(5, 27, 0, '#f4feff'); ln(4, 4, 0, '#ffd257'); for (const n of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) { const [x, y] = at(3.5, n).map(Math.floor); s.set(x, y, Math.abs(n) === 4 ? '#ff6596' : '#ffd257'); } ln(-3, 2, 0, '#6a4a8c'); { const [x, y] = at(-4).map(Math.floor); s.set(x, y, '#ffd257'); }
    s.halo = [8, 12, 16, 20, 24, 28].map((d) => at(d));
  } else if (kind === 'mic') { s.rect(cx - 1, bot - 4, 3, 7, '#3a3650'); s.set(cx, bot - 2, '#ff5c94'); s.ell(cx + 0.5, bot - 6.5, 3, 3, '#c8ccdc'); s.set(cx - 1, bot - 8, '#ffffff'); s.set(cx + 1, bot - 6, '#8a90a8'); s.set(cx - 1, bot - 5, '#8a90a8'); s.rect(cx - 2, bot - 4, 5, 1, '#ffd257'); }
  else if (kind === 'bouquet') { // 花束：包装纸 + 五朵花
    s.poly([[cx - 5, bot - 6], [cx + 6, bot - 6], [cx + 2, bot + 4], [cx - 1, bot + 4]], '#fff0dc'); s.poly([[cx + 1, bot - 6], [cx + 6, bot - 6], [cx + 2, bot + 4], [cx + 1, bot + 4]], '#f0c8b4'); s.rect(cx - 2, bot, 5, 2, '#ff6596');
    for (const [i, j] of [[-6, -8], [5, -8], [0, -6]]) s.rect(cx + i, bot + j, 2, 2, '#5cb070'); for (const [i, j, a, b] of [[-3, -8, '#ff6f91', '#ffd0dc'], [3, -8, '#ffd257', '#fff6c0'], [0, -12, '#ff8fb3', '#ffe4ee'], [-5, -12, '#ffffff', '#ffe07a'], [5, -12, '#c89aff', '#f0e2ff']]) { s.rect(cx + i - 1, bot + j, 4, 2, a); s.rect(cx + i, bot + j - 1, 2, 4, a); s.rect(cx + i, bot + j, 2, 2, b); }
  }
}
const STAR = ['....1....', '....1....', '...121...', '111221113', '.1121113.', '..11113..', '..11113..', '.113.113.', '.1.....3.'];
const HEART = ['.11...11.', '1221.1113', '121111113', '111111133', '.1111133.', '..11133..', '...133...', '....3....'];
function stamp(s, rows, x, y, pal) { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (pal[r[i]]) s.set(x + i, y + j, pal[r[i]]); }); }
export const heartSprite = (col = '#ff4d6d', hi = '#ffd0d8') => memo(`HEART|${col}|${hi}`, () => { const s = new Spr(11, 10, 5, 5); stamp(s, HEART, 1, 1, { 1: col, 2: hi, 3: shade(col, -0.25) }); s.outline(INK); return s; });
export const starSprite = (col = '#ffd54f', hi = '#fff6b8') => memo(`STAR|${col}|${hi}`, () => { const s = new Spr(11, 11, 5, 5); stamp(s, STAR, 1, 1, { 1: col, 2: hi, 3: shade(col, -0.22) }); s.outline(INK); return s; });
export const noteSprite = (col = '#5cf2ff') => memo(`NOTE|${col}`, () => { const s = new Spr(10, 11, 5, 5); s.rect(3, 1, 6, 2, col); s.rect(3, 1, 1, 7, col); s.rect(8, 1, 1, 6, col); s.rect(1, 7, 3, 2, col); s.rect(6, 6, 3, 2, col); s.outline(INK); return s; });
// 情绪贴纸：汗滴 / 感叹号 / 闪光（画在头顶附近，锚点 = 中心）
export const sweatSprite = (col = '#6fd4ff') => memo(`SWEAT|${col}`, () => { const s = new Spr(9, 12, 4, 6); s.poly([[4.5, 1], [7.5, 6.5], [4.5, 10.5], [1.5, 6.5]], col); s.ell(4.5, 7.5, 2.9, 2.9, col); s.rect(3, 6, 1, 3, '#ffffff'); s.rect(5, 9, 2, 1, shade(col, -0.25)); s.outline(INK); return s; });
export const exclaimSprite = (col = '#ff4d6d') => memo(`EXCL|${col}`, () => { const s = new Spr(10, 18, 5, 9); s.rect(3, 2, 4, 5, col); s.rect(4, 7, 2, 3, col); s.rect(3, 12, 4, 3, col); s.rect(3, 2, 1, 4, shade(col, 0.5)); s.rect(3, 12, 1, 1, shade(col, 0.5)); s.outline('#fff8ec'); s.outline(INK); return s; });
export const sparkleSprite = (col = '#ffe97a') => memo(`SPARK|${col}`, () => { const s = new Spr(13, 13, 6, 6); s.line(6, 1, 6, 11, col); s.line(1, 6, 11, 6, col); s.rect(5, 4, 3, 5, col); s.rect(4, 5, 5, 3, col); s.rect(6, 4, 1, 5, '#ffffff'); s.rect(4, 6, 5, 1, '#ffffff'); s.outline(INK); return s; });

// =====================================================================================
// 小动物（锚点 = 脚底；pose: 'sit' | 'walk'，传 t 自动摇尾巴 / 迈步）
// =====================================================================================
export function dogSprite({ pose = 'sit', dir = 'right', t = 0, col = '#e6a35c' } = {}) {
  const f = Math.floor(t * 6) & 1;
  return memo(`DOG|${pose}|${dir}|${f}|${col}`, () => {
    const s = new Spr(31, 25, 15, 22), dk = shade(col, -0.25), cr = '#fff4e2';
    if (pose === 'walk') {
      s.line(6, 11, 3, 6 + f * 2, col); s.line(7, 11, 4, 6 + f * 2, col); s.ell(12, 14, 7, 4.4, col); s.ell(13, 16.5, 5, 2, cr);
      for (const [x, k] of [[7, f], [10, 1 - f], [15, f], [18, 1 - f]]) { s.rect(x, 17, 2, 5 - k, k ? dk : col); s.rect(x, 20 - k, 2, 2, cr); }
    } else {
      s.line(8, 18, 4, 15 - f * 2, col); s.line(8, 17, 4, 14 - f * 2, col); s.ell(13, 16, 6, 6, col); s.ell(16, 16.5, 3, 4.4, cr); s.rect(15, 17, 2, 5, col); s.rect(18, 17, 2, 5, col); s.rect(15, 20, 6, 2, cr); s.rect(8, 20, 6, 2, dk);
    }
    const hx = pose === 'walk' ? 20 : 17, hy = 8;
    s.ell(hx, hy, 6.4, 5.4, col); s.ell(hx + 2.5, hy + 2.2, 4, 2.6, cr); s.ell(hx - 5, hy + 1, 2, 4.4, dk); s.ell(hx + 5.6, hy - 1, 1.7, 3.6, dk);
    s.rect(hx - 1, hy - 1, 2, 2, EYE); s.rect(hx + 4, hy - 1, 2, 2, EYE); s.set(hx - 1, hy - 1, '#ffffff'); s.set(hx + 4, hy - 1, '#ffffff'); s.rect(hx + 2, hy + 1, 2, 1, EYE); s.rect(hx + 2, hy + 3, 2, 2, '#ff8a9a');
    if (pose !== 'walk') s.rect(hx - 3, 13, 7, 1, '#e8504f');
    s.outline(INK); return dir === 'left' ? mirror(s) : s;
  });
}
export function catSprite({ pose = 'sit', dir = 'right', t = 0, col = '#8d93a8' } = {}) {
  const f = Math.floor(t * (pose === 'walk' ? 7 : 2.4)) & 1, blink = t > 0 && t % 2.7 < 0.14;
  return memo(`CAT|${pose}|${dir}|${f}|${blink}|${col}`, () => {
    const s = new Spr(31, 25, 15, 22), dk = shade(col, -0.3), cr = '#fff6ec';
    if (pose === 'walk') {
      s.line(6, 13, 3, 7, col); s.line(7, 13, 4, 7, col); s.rect(3, 4 + f, 2, 4, dk); s.ell(12, 14, 7, 3.6, col); for (const x of [9, 12, 15]) s.rect(x, 11, 1, 3, dk);
      for (const [x, k] of [[7, f], [10, 1 - f], [15, f], [18, 1 - f]]) { s.rect(x, 16, 2, 6 - k, k ? dk : col); s.rect(x, 20 - k, 2, 2, cr); }
    } else {
      s.line(8, 20, 4, 18, col); s.line(4, 18, 3 + f, 13, col); s.line(5, 18, 4 + f, 13, col); s.rect(3 + f, 11, 2, 2, dk); s.ell(14, 16, 5.4, 6, col); s.ell(16.5, 17, 2.6, 4, cr); s.rect(9, 15, 3, 1, dk); s.rect(9, 18, 3, 1, dk); s.rect(15, 20, 5, 2, cr); s.rect(9, 20, 5, 2, col);
    }
    const hx = pose === 'walk' ? 20 : 16, hy = 8;
    s.poly([[hx - 6, hy - 1], [hx - 5, hy - 7], [hx - 1, hy - 4]], col); s.poly([[hx + 6, hy - 1], [hx + 5, hy - 7], [hx + 1, hy - 4]], col); s.set(hx - 4, hy - 4, '#ff9fb0'); s.set(hx + 3, hy - 4, '#ff9fb0');
    s.ell(hx, hy, 6.2, 4.8, col); s.ell(hx + 1, hy + 2.4, 3.4, 2, cr); s.rect(hx - 1, hy - 4, 1, 2, dk); s.rect(hx + 1, hy - 4, 1, 2, dk);
    if (blink) { s.rect(hx - 3, hy, 2, 1, EYE); s.rect(hx + 3, hy, 2, 1, EYE); } else { s.rect(hx - 3, hy - 1, 2, 2, '#ffe07a'); s.rect(hx + 3, hy - 1, 2, 2, '#ffe07a'); s.rect(hx - 2, hy - 1, 1, 2, EYE); s.rect(hx + 3, hy - 1, 1, 2, EYE); }
    s.set(hx + 1, hy + 1, '#ff8a9a'); s.outline(INK); return dir === 'left' ? mirror(s) : s;
  });
}

// ---------- 长椅：'back' 在坐着的人之前画，'front'（扶手）在人之后画，杜绝穿模 ----------
// x = 长椅中心，feetY = 坐着的人脚底所在行；人物用 pose:'sit' 且同一个 feetY
export function drawBench(p, x, feetY, w = 72, layer = 'back', { wood = '#b87446', iron = '#2e2440' } = {}) {
  const sy = feetY - SIT.seatAbove, x0 = Math.round(x - w / 2), I = C(iron), W = C(wood), H = C(shade(wood, 0.3)), K = C(shade(wood, -0.35));
  if (layer === 'back') {
    for (const q of [x0 + 3, x0 + w - 5]) { p.rect(q, sy - 21, 2, 21, I); p.rect(q, sy + 3, 2, feetY - sy - 2, I); }
    for (const y of [sy - 20, sy - 13]) { p.rect(x0, y, w, 5, W); p.rect(x0, y, w, 1, H); p.rect(x0, y + 4, w, 1, K); }
    p.rect(x0 - 1, sy, w + 2, 4, W); p.rect(x0 - 1, sy, w + 2, 1, H); p.rect(x0 - 1, sy + 3, w + 2, 1, K);
  } else for (const q of [x0 - 2, x0 + w - 1]) { p.rect(q, sy - 7, 3, 10, I); p.rect(q - 1, sy - 8, 5, 2, I); }
}
