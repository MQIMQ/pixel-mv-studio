// world.js — 场景美术（只画背景与地面，不画人物）。所有坐标按 F.horizon / F.floor / W / H 推导，自动适配三种画幅
import { C, SKIES, fillDitherSky, drawSun, drawMoon, drawStars, drawCloud, drawSkyline, drawStringLights, drawLamp, drawSunsetSea, drawWoodPlanks, drawTileFloor, drawFerrisWheel, drawRainLayers, drawSplashes, drawPuddle, drawBrickWall, drawWindow, drawIndoorRoom, drawCloudSea, glowW } from './engine.js';

// ① 落日海边 + 灯串 + 摩天轮
export function seaside(p, S, { camX = 0, wheel = true } = {}) {
  const { F, W, H, t } = S, hz = F.horizon;
  fillDitherSky(p.fb, SKIES.coastSunset, 0, hz);
  drawSun(p, W * 0.5 - camX * 0.1, hz - 14, 24);
  drawCloud(p, W * 0.2 - camX * 0.15 + t * 1.5, hz * 0.36, 26, 7, C('#ffc9a0'), C('#d9748a'), C('#fff0d0'));
  drawCloud(p, W * 0.86 - camX * 0.15 + t, hz * 0.52, 20, 5, C('#ffb890'), C('#c9648a'), C('#ffe6c0'));
  drawSunsetSea(p.fb, t, { y0: hz, y1: F.floor, sunX: W * 0.5 - camX * 0.1 });                 // 顺序：海面 → 摩天轮 → 栏杆（由远到近）
  if (wheel) drawFerrisWheel(p, Math.round(W * 0.8 - camX * 0.3), hz - 46, 38, t, F.floor);
  drawWoodPlanks(p, 0, F.floor, W, H - F.floor);
  p.rect(0, F.floor, W, 2, C('#ffd9a0')); p.rect(0, F.floor - 14, W, 2, C('#5a2f4a')); for (let x = -((camX | 0) % 26); x < W; x += 26) p.rect(x, F.floor - 14, 2, 14, C('#5a2f4a'));
  const y = F.pillY + (H > W ? 58 : 30); drawStringLights(p, -6, y, W * 0.5, y, { t, sag: 14 }); drawStringLights(p, W * 0.5, y, W + 6, y, { t, sag: 14 });
}
// ② 夏夜屋顶 + 星空 + 城市天际线
export function rooftop(p, S, { camX = 0 } = {}) {
  const { F, W, H, t } = S, hz = F.horizon;
  fillDitherSky(p.fb, SKIES.rooftopNight, 0, F.floor);
  drawStars(p, t, Math.round(W / 6), F.pillY + 20, hz * 0.62); drawMoon(p, W * 0.18, F.pillY + 48, 13);
  drawSkyline(p, { x0: -30 - camX * 0.2, baseY: F.floor, minH: 26, varH: 40, seed: 7, colA: '#1a1444', colB: '#241a52', rim: '#3e2f78', lit: 0.62 });
  drawSkyline(p, { x0: -12 - camX * 0.45, baseY: F.floor, minH: 14, varH: 26, seed: 21, step: 34 });
  drawTileFloor(p, 0, F.floor, W, H - F.floor);
  p.rect(0, F.floor - 9, W, 11, C('#4a3568')); p.rect(0, F.floor - 9, W, 2, C('#7a5c9c')); p.rect(0, F.floor + 2, W, 2, C('#1c1236'));
  for (const x of [W * 0.06, W * 0.94]) p.rect(x, hz - 58, 2, F.floor - hz + 58, C('#1c1236'));
  drawStringLights(p, W * 0.06, hz - 56, W * 0.94, hz - 56, { t, sag: 20, bulbs: 13 });
}
// ③ 雨夜街角 + 霓虹
const shopX = (S, camX) => Math.round(S.W * (S.H > S.W ? 0.54 : 0.62) - camX * 0.6);
export function rainStreet(p, S, { camX = 0 } = {}) {
  const { F, W, H, t } = S, fl = F.floor, hz = F.horizon;
  fillDitherSky(p.fb, SKIES.rainyNight, 0, fl);
  drawSkyline(p, { x0: -20 - camX * 0.25, baseY: fl, minH: 50, varH: 50, seed: 33, colA: '#0e1440', colB: '#141c50', rim: '#2a3a80', lit: 0.7 });
  const bx = shopX(S, camX), bw = W;                                                 // 街角小店
  drawBrickWall(p, bx, hz - 66, bw, fl - hz + 66, C('#5a3560'), C('#48294f'), C('#7a5080')); p.rect(bx, hz - 69, bw, 4, C('#8a5c90'));
  p.rect(bx + 12, hz - 14, 54, fl - hz + 14, C('#ffdf94')); p.outline(bx + 11, hz - 15, 56, fl - hz + 15, C('#2a1836')); p.rect(bx + 38, hz - 14, 2, fl - hz + 14, C('#2a1836'));
  for (let i = 0; i < 9; i++) p.rect(bx + 8 + i * 7, hz - 24, 7, 10, C(i & 1 ? '#fff0dc' : '#ff5c78'));
  p.outline(bx + 14, hz - 52, 50, 19, C('#4ff2ff')); glowW(p, bx + 39, hz - 42, 34, C('#ff4fd0'), 0.4);    // 霓虹招牌（文字用 signs 叠加）
  drawTileFloor(p, 0, fl, W, H - fl, { grout: '#0c1238', a: '#18245a', b: '#142050', tw: 24, th: 9 }); p.rect(0, fl, W, 2, C('#4a5c9c'));
  drawPuddle(p, W * 0.3 - camX, fl + 44, 52, 7, t, { reflections: [{ x: W * 0.24 - camX, col: '#ffd56b', k: 0.8, w: 5 }] });
  drawPuddle(p, W * 0.74 - camX, fl + 14, 40, 5, t, { reflections: [{ x: W * 0.74 - camX, col: '#ff4fd0', k: 0.8, w: 7 }], seed: 9 });
  drawLamp(p, Math.round(W * 0.22 - camX), hz - 62, fl + 4, { r: 34, k: 0.5 });
}
export const rainFront = (p, S, camX = 0) => { drawSplashes(p, S.t, { y0: S.F.floor + 4, y1: S.F.dialog.y, camX }); drawRainLayers(p, S.t, { camX }); };
export const neonSign = (S, text = 'CAFE', camX = 0) => ({ x: shopX(S, camX) + 39, y: S.F.horizon - 42.5, text, size: 12, color: '#ffe0f6', glow: '#ff4fd0' });
// ④ 室内：style 'living' 温馨客厅 | 'studio' 工作室；night:false = 白天窗景
export const indoor = (p, S, o = {}) => drawIndoorRoom(p, { W: S.W, H: S.H, floorY: S.F.floor, t: S.t, ...o });
// ⑤ 梦幻云海：人物脚底照常用 S.F.feet
export const cloudSea = (p, S, o = {}) => drawCloudSea(p, { W: S.W, H: S.H, topY: S.F.horizon, t: S.t, ...o });
