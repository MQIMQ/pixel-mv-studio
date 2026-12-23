// fonts.js — 跨平台字体自动探测（Windows / macOS / Linux），找不到时降级到系统无衬线字体并给出提示，绝不崩溃
//   自定义字体：设置环境变量 MV_FONT=/path/to/font.ttf，或把任意 .ttf/.otf/.ttc 放进 <skill>/assets/fonts/
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { SKILL_ROOT, Spr, C, setTextRaster } from './core.js';

const WIN = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'), MAC = '/System/Library/Fonts', LX = '/usr/share/fonts';
const local = () => { const d = path.join(SKILL_ROOT, 'assets', 'fonts'); try { return fs.readdirSync(d).filter((f) => /\.(ttf|otf|ttc)$/i.test(f)).map((f) => path.join(d, f)); } catch { return []; } };
const CANDIDATES = {
  MVZH: () => [process.env.MV_FONT, ...local(),
    ...['msyhbd.ttc', 'msyh.ttc', 'simhei.ttf', 'Deng.ttf', 'simsun.ttc'].map((f) => path.join(WIN, f)),
    ...['PingFang.ttc', 'STHeiti Medium.ttc', 'Hiragino Sans GB.ttc', 'STHeiti Light.ttc'].map((f) => `${MAC}/${f}`), '/System/Library/Fonts/Supplemental/Songti.ttc', '/Library/Fonts/Arial Unicode.ttf', '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
    ...['opentype/noto/NotoSansCJK-Bold.ttc', 'opentype/noto/NotoSansCJK-Regular.ttc', 'noto-cjk/NotoSansCJK-Bold.ttc', 'noto-cjk/NotoSansCJK-Regular.ttc', 'google-noto-cjk/NotoSansCJK-Bold.ttc', 'truetype/wqy/wqy-zenhei.ttc', 'truetype/wqy/wqy-microhei.ttc', 'wqy-zenhei/wqy-zenhei.ttc'].map((f) => `${LX}/${f}`),
    path.join(os.homedir(), '.local/share/fonts/NotoSansCJK-Bold.ttc')],
  MVEN: () => [path.join(WIN, 'arialbd.ttf'), `${MAC}/Supplemental/Arial Bold.ttf`, `${MAC}/Helvetica.ttc`, `${LX}/truetype/dejavu/DejaVuSans-Bold.ttf`, `${LX}/truetype/liberation/LiberationSans-Bold.ttf`],
  MVMONO: () => [path.join(WIN, 'consolab.ttf'), `${MAC}/Menlo.ttc`, `${LX}/truetype/dejavu/DejaVuSansMono-Bold.ttf`],
  MVSYM: () => [path.join(WIN, 'seguisym.ttf'), `${MAC}/Apple Symbols.ttf`, '/System/Library/Fonts/Supplemental/Arial Unicode.ttf', `${LX}/truetype/dejavu/DejaVuSans.ttf`],
};
const SYS = '"PingFang SC", "Hiragino Sans GB", "Heiti SC", "Microsoft YaHei", "Noto Sans CJK SC", "WenQuanYi Zen Hei", sans-serif';
export const FONT = { zh: `MVZH, MVEN, MVSYM, ${SYS}`, en: `MVEN, MVZH, ${SYS}`, mono: `MVMONO, MVZH, MVSYM, ${SYS}`, label: `MVZH, MVMONO, MVSYM, ${SYS}` };

let report = null;
export async function registerFonts() { return registerSync(); }
function registerSync() {
  if (report) return report;
  report = {};
  for (const [name, list] of Object.entries(CANDIDATES)) {
    report[name] = null;
    for (const f of list()) {
      if (!f || !fs.existsSync(f)) continue;
      try { if (GlobalFonts.registerFromPath(f, name)) { report[name] = f; break; } } catch { /* try the next candidate */ }
    }
  }
  report.zhOk = hasGlyphs('永国的爱');
  if (!report.MVZH && report.zhOk) console.log('[font] 未找到预设中文字体文件，已使用系统字体回退');
  if (!report.zhOk) console.log('[font] ⚠ 没有可用的中文字体，歌词会显示为方块。请设置 MV_FONT=/path/to/中文字体.ttf，或把字体放进 ' + path.join(SKILL_ROOT, 'assets', 'fonts'));
  return report;
}
// a missing glyph renders as the same tofu box for every character → distinct bitmaps mean real coverage
export function hasGlyphs(chars, font = FONT.zh) {
  const seen = new Set(), c = createCanvas(40, 40), g = c.getContext('2d');
  for (const ch of chars + '\u{10FFFD}') {
    g.fillStyle = '#000'; g.fillRect(0, 0, 40, 40); g.fillStyle = '#fff'; g.font = `bold 28px ${font}`; g.textBaseline = 'middle'; g.fillText(ch, 4, 20);
    seen.add(Buffer.from(g.getImageData(0, 0, 40, 40).data).toString('base64'));
  }
  return seen.size === [...chars].length + 1;
}

// p.text 的栅格化：文字先在原生分辨率二值化成像素，再当作精灵绘制（与场景同一像素密度）
const texts = new Map();
export function textSprite(str, { size = 12, color = '#fff6d8', stroke = null, align = 'center', bold = true } = {}) {
  const key = [str, size, color, stroke, align, bold].join('|'); let s = texts.get(key); if (s) return s;
  registerSync(); const font = `${bold ? 'bold ' : ''}${size}px ${FONT.zh}`, m = createCanvas(4, 4).getContext('2d'); m.font = font;
  const w = Math.ceil(m.measureText(str).width) + 6, h = Math.ceil(size * 1.6) + 6, c = createCanvas(w, h), g = c.getContext('2d'); g.font = font; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(str, 3, h / 2);
  const d = g.getImageData(0, 0, w, h).data, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 118, col = C(color), edge = stroke == null ? 0 : C(stroke);
  s = new Spr(w, h, align === 'left' ? 3 : align === 'right' ? w - 3 : w >> 1, h >> 1); s.deco = true;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) s.d[y * w + x] = col; else if (edge && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) || on(x - 1, y - 1) || on(x + 1, y + 1) || on(x + 1, y - 1) || on(x - 1, y + 1))) s.d[y * w + x] = edge;
  if (texts.size > 800) texts.clear(); texts.set(key, s); return s;
}
setTextRaster(textSprite);
