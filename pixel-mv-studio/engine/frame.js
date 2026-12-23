// frame.js — 逐帧合成器：场景光栅 → Bayer 抖动 → 整帧最近邻推镜放大 → HUD 像素层 → 高清歌词 → RGBA
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { FB, LayerFB, Painter, getFormat, DOT_GRID } from './core.js';
import { postDither, upscaleCam, compositeLayer } from './dither.js';
import { drawHudLow, drawHudHi } from './hud.js';
import { registerFonts } from './fonts.js';
import { clampCam, bakeCam, TRANSITIONS } from './camera.js';

const CLEAR = 0xff1c0814;
export async function createStage({ format = '4:3', scale = 4 } = {}) {
  await registerFonts();
  const F = getFormat(format), { W, H } = F, OW = W * scale, OH = H * scale, fb = new FB(W, H), hud = new LayerFB(W, H);
  const canvas = createCanvas(OW, OH), ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
  return { F, W, H, scale, OW, OH, dot: DOT_GRID[scale] ?? 0.08, fb, p: new Painter(fb), A: new FB(W, H), B: new FB(W, H), hud, hudP: new Painter(hud), canvas, ctx, big: new Uint8ClampedArray(OW * OH * 4) };
}
export function paint(stage, S, raster, clear = CLEAR) {
  const { fb, p } = stage; fb.clear(clear); p.fg = 0; p.setM([1, 0, 0, 1, 0, 0]); p.clip = null; p.stack.length = 0;
  Object.assign(S, { F: stage.F, W: stage.W, H: stage.H }); raster(p, S);
}
// raster(p, S) 把场景画进原生像素层。S.cam = { cx, cy, zoom }；S.transition = { kind, k, from:上一镜头的 S }
export function renderFrame(stage, S, raster, lines = []) {
  const { fb, W, H, OW, OH, scale, ctx, big, hud, hudP, F } = stage, mid = { cx: W / 2, cy: H / 2, zoom: 1 }, T = S.transition;
  let cam = clampCam(S.cam || mid, W, H);
  if (T) {
    const fx = TRANSITIONS[T.kind]; if (!fx) throw new Error(`转场不支持 '${T.kind}'，可选：${Object.keys(TRANSITIONS).join(' / ')}`);
    paint(stage, T.from, raster); bakeCam(fb, stage.A, T.from.cam || mid);
    paint(stage, S, raster); bakeCam(fb, stage.B, cam);
    fx(stage.A, stage.B, fb, T.k); cam = mid;
  } else paint(stage, S, raster);
  postDither(fb, { levels: 42, vignette: S.vignette ?? 0.14 });
  upscaleCam(fb, big, OW, OH, scale, cam, stage.dot);
  // 转场前半段 HUD（皮肤 / 顶栏文字 / 固定像素层）沿用上一镜头，过半才切到新镜头，不抢跑
  const own = T && T.k < 0.5 ? T.from : S, H2 = { ...S, skin: own.skin, hudLeft: own.hudLeft, hudRight: own.hudRight, topHud: own.topHud, dialog: own.dialog };
  hud.clear(); hudP.setM([1, 0, 0, 1, 0, 0]); hudP.clip = null; hudP.stack.length = 0; drawHudLow(hudP, H2, F); if (own.hud !== false) own.shot?.hud?.(hudP, own); compositeLayer(hud, big, scale, stage.dot);
  ctx.putImageData(new ImageData(big, OW, OH), 0, 0);
  // 场景文字（气泡 / 招牌 / 道具横幅 / 标题）跟随当前占满画面的镜头，切口经过时隐藏
  const src = !T ? S : T.k < 0.25 ? T.from : T.k > 0.85 ? S : null, tc = clampCam(src?.cam || mid, W, H);
  drawHudHi(ctx, { ...H2, cam: tc, bubbles: src?.bubbles || [], signs: src?.signs || [], itemGet: src?.itemGet || null, titles: src?.titles || [] }, lines, F, scale, (x, y) => [(x - tc.cx) * tc.zoom + W / 2, (y - tc.cy) * tc.zoom + H / 2]);
  return stage.canvas;
}
export const frameRGBA = (stage) => stage.ctx.getImageData(0, 0, stage.OW, stage.OH).data;
