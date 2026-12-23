// keyframes.mjs — 静态检查 / 关键帧分镜板 / 多相位自检板 / 整片渲染 / 成片 QC / 竖版封面
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { createStage, renderFrame, frameRGBA, paint } from './frame.js';
import { openEncoder, findFfmpeg } from './encoder.mjs';
import { probeMedia, loudness } from './audio.mjs';
import { FONT } from './fonts.js';
import { camOn, TRANSITIONS } from './camera.js';
import { SKINS } from './hud.js';
import { checkLines, stamp } from './lyrics.mjs';
import { OVERLAY_FIELDS, steadyMid, transMid } from './timeline.js';

const save = async (canvas, out) => { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, await canvas.encode('png')); return path.resolve(out); };

// 关键帧分镜板：每帧以原生像素整数倍（默认 ×2）无损呈现
export async function renderKeyframeBoard({ title, subtitle = '', format = '4:3', scale = 2, cols, keyframes, buildState, raster, lines = [], cover = null, out }) {
  if (cover) keyframes = [...keyframes, { id: '封面', label: '3:4 封面预览', cover }];
  const stage = await createStage({ format, scale }), cw = stage.OW, ch = stage.OH, gap = 20, lab = 40, head = 108;
  cols ||= format === '9:16' ? Math.min(5, keyframes.length) : keyframes.length > 9 ? 4 : Math.min(3, keyframes.length);
  const rows = Math.ceil(keyframes.length / cols), BW = cols * cw + (cols + 1) * gap, BH = head + rows * (ch + lab + gap), board = createCanvas(BW, BH), g = board.getContext('2d');
  const fit = (s, w) => { let x = s; while (g.measureText(x).width > w && x.length > 3) x = x.slice(0, -2) + '…'; return x; };
  g.imageSmoothingEnabled = false; g.fillStyle = '#160a24'; g.fillRect(0, 0, BW, BH); g.fillStyle = '#24123a'; for (let y = 0; y < BH; y += 8) for (let x = (y / 8) % 2 ? 4 : 0; x < BW; x += 8) g.fillRect(x, y, 2, 2);
  g.fillStyle = '#ffd257'; g.fillRect(0, head - 12, BW, 3); g.fillStyle = '#ff6596'; g.fillRect(0, head - 9, BW, 2);
  g.textBaseline = 'middle'; g.font = `bold 40px ${FONT.zh}`; g.fillStyle = '#ffe97a'; g.fillText(fit(title, BW - 60), gap + 4, 34);
  g.font = `bold 20px ${FONT.zh}`; g.fillStyle = '#d8f6ff'; g.fillText(fit(`${subtitle ? subtitle + '  ·  ' : ''}${format}  ·  原生 ${stage.W}×${stage.H} ×${scale}  ·  ${keyframes.length} 格`, BW - 60), gap + 4, 74);
  for (const [i, k] of keyframes.entries()) {
    const x = gap + (i % cols) * (cw + gap), y = head + Math.floor(i / cols) * (ch + lab + gap);
    if (k.cover) { const c = await coverCanvas(k.cover), z = Math.min(cw / c.width, ch / c.height), w = Math.round(c.width * z); g.fillStyle = '#0c0616'; g.fillRect(x, y + lab, cw, ch); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(c, x + ((cw - w) >> 1), y + lab, w, Math.round(c.height * z)); g.imageSmoothingEnabled = false; }
    else if (k.t != null) { renderFrame(stage, buildState(k.t), raster, lines); g.drawImage(stage.canvas, x, y + lab); }
    g.fillStyle = '#2a1545'; g.fillRect(x, y, cw, lab - 4); g.fillStyle = '#ffd257'; g.fillRect(x, y, 6, lab - 4);
    g.font = `bold 20px ${FONT.mono}`; g.fillStyle = '#ffe97a'; g.fillText(k.id, x + 14, y + 18); g.fillStyle = '#5ef7ff'; let lx = x + 138; if (k.t != null) { const tc = `${k.t.toFixed(k.fine ? 2 : 1)}s`; g.fillText(tc, x + 76, y + 18); lx = Math.max(lx, x + 86 + g.measureText(tc).width); }
    g.font = `bold 19px ${FONT.zh}`; g.fillStyle = '#fff3d6'; g.fillText(fit(k.label || '', x + cw - 8 - lx), lx, y + 18); g.strokeStyle = '#ffd257'; g.lineWidth = 2; g.strokeRect(x - 1, y + lab - 1, cw + 2, ch + 2);
  }
  return save(board, out);
}
export async function renderStill({ format, scale = 4, t, buildState, raster, lines = [], out }) { const st = await createStage({ format, scale }); renderFrame(st, buildState(t), raster, lines); return save(st.canvas, out); }

// 多相位自检板：每行一个镜头 = [转场中点（硬切则为首帧） | 12% | 38% | 68% | 96%]，专查转场穿帮、走位穿模、道具悬空
export async function renderPhaseBoard({ timeline: T, title = '多相位自检', format = '4:3', scale, only = null, phases = [0.12, 0.38, 0.68, 0.96], lines = [], out }) {
  const shots = T.shots.map((s, i) => ({ s, i })).filter(({ s }) => !only || only.includes(s.id)); if (!shots.length) throw new Error(`没有匹配的镜头，可选：${T.shots.map((s) => s.id).join(' / ')}`);
  const keyframes = shots.flatMap(({ s, i }) => { const tr = s.trans && i > 0; return [{ id: s.id, t: tr ? transMid(s, T.transDur) : s.start, fine: true, label: tr ? `转场 ${s.trans} 中点` : '首帧（硬切）' }, ...phases.map((u) => ({ id: s.id, t: +(s.start + (s.end - s.start) * u).toFixed(3), fine: true, label: `${Math.round(u * 100)}%` }))]; });
  return renderKeyframeBoard({ title, subtitle: '每行一个镜头', format, scale: scale || (shots.length > 10 ? 1 : 2), cols: phases.length + 1, keyframes, buildState: T.buildState, raster: T.raster, lines, out });
}

// 全面自检：镜头表白名单 + 歌词表 + 每个镜头与转场中点低清预画 + 背景铺满 / 第 0 帧前景检查 → { errors, warnings }
export async function lintTimeline({ timeline: T, format = '4:3', lines = [], cover = null }) {
  const errors = [...T.errors], warnings = T.warnings.filter((w) => !T.errors.includes(w)), L = checkLines(lines, T.dur), put = (a, m) => { if (!a.includes(m)) a.push(m); };
  L.errors.forEach((m) => errors.push('歌词表：' + m)); L.warnings.forEach((m) => warnings.push('歌词表：' + m));
  if (T.shots.some((s) => typeof s.draw !== 'function' || !(s.end > s.start))) return { errors, warnings };
  const stage = await createStage({ format, scale: 1 }), { W, H } = stage, okShot = (s) => (s.trans == null || Object.hasOwn(TRANSITIONS, s.trans)) && (s.skin == null || Object.hasOwn(SKINS, s.skin));
  T.shots.forEach((s, i) => {
    if (!okShot(s)) return;
    const tr = s.trans && i > 0, at = [s.start, steadyMid(s, T.transDur, i), s.end - 1e-3];
    let t = s.start, gap = 0, gapY = H;
    try {
      for (t of at) {
        const S = T.buildState(t); S.transition = null;
        for (const k of Object.keys(s.overlay?.(S) || {})) if (!OVERLAY_FIELDS.includes(k)) put(warnings, `${s.id} 的 overlay 有未知字段 '${k}'；可用：${OVERLAY_FIELDS.join(' / ')}`);
        paint(stage, S, T.raster, 0); const u = stage.fb.u32; let n = 0;                  // 0 = 从未画过的像素
        for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) if (u[y * W + x] === 0) r++; n += r; if (r > W * 0.02) gapY = Math.min(gapY, y); }
        gap = Math.max(gap, n / u.length);
        if (i === 0 && t === 0 && !stage.p.fg) put(warnings, `${s.id} 第 0 帧没有人物或特写道具，开头不要空镜`);
      }
      for (t of tr ? [transMid(s, T.transDur), at[1]] : [at[1]]) if (!tr || okShot(T.shots[i - 1])) renderFrame(stage, T.buildState(t), T.raster, lines);
    } catch (e) { put(errors, `${s.id} 在 ${t.toFixed(2)}s 绘制报错：${e.message}`); return; }
    if (gap > 0.005) put(warnings, `${s.id} 背景没有画满：有 ${(gap * 100).toFixed(1)}% 画面是空的，从 y=${gapY} 开始。地面 / 天空要一直画到 S.H（${H}），否则歌词框周围露黑边`);
  });
  if (cover) try { await coverCanvas(cover); } catch (e) { errors.push('封面绘制报错：' + e.message); }
  return { errors, warnings };
}

// 整片：逐帧 → 裸 RGBA 管道 → FFmpeg（单路，低发热）
export async function renderVideo({ format = '4:3', scale = 4, fps = 24, dur, audio = null, buildState, raster, lines = [], out, preset = 'master', onProgress = true }) {
  const stage = await createStage({ format, scale }), frames = Math.round(dur * fps), enc = openEncoder({ w: stage.OW, h: stage.OH, fps, audio, out, frames, preset }), t0 = Date.now();
  for (let i = 0; i < frames; i++) {
    renderFrame(stage, buildState(i / fps), raster, lines); await enc.write(frameRGBA(stage));
    if (onProgress && ((i + 1) % (fps * 2) === 0 || i === frames - 1)) console.log(`[render] ${i + 1}/${frames} 帧 · ${((i + 1) / ((Date.now() - t0) / 1000)).toFixed(1)} fps`);
  }
  await enc.close(); return { out: path.resolve(out), frames, seconds: +((Date.now() - t0) / 1000).toFixed(1), encoder: enc.encoder, ffmpeg: enc.ffmpeg, megabytes: +(fs.statSync(out).size / 1e6).toFixed(1) };
}

// 成片 QC：规格 / 时长 / 响度 / 黑帧 + 逐镜头抽帧拼图（从 MP4 解码，不是重新渲染；取每镜避开转场的稳态中点 + 最后一帧）
export function qcVideo({ file, dur, w, h, fps = 24, contactSheet = null, shots = null, transDur = 0.34, audio = true }) {
  const m = probeMedia(file), issues = [], ffm = findFfmpeg();
  if (!m.video || m.video.w !== w || m.video.h !== h) issues.push(`分辨率 ${m.video?.w}×${m.video?.h}，应为 ${w}×${h}`);
  if (Math.abs(m.duration - dur) > 0.12) issues.push(`时长 ${m.duration}s，应为 ${dur}s`);
  if (audio && !m.audio) issues.push('缺少音轨');
  const black = spawnSync(ffm, ['-hide_banner', '-nostats', '-i', file, '-vf', 'blackdetect=d=0.08:pix_th=0.06', '-an', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true }).stderr.match(/black_start:[\d.]+/g);
  if (black) issues.push(`检测到黑帧：${black.join(', ')}`);
  const loud = m.audio ? loudness(file) : null; if (loud && loud.TP > 0) issues.push(`真峰值 ${loud.TP} dBTP，可能削波`);
  if (contactSheet) try { contactSheetFrom({ file, ffm, dur, w, h, fps, shots, transDur, out: contactSheet }); } catch (e) { issues.push('抽帧拼图失败：' + e.message); }
  return { ok: !issues.length, issues, video: m.video, duration: m.duration, loudness: loud, contactSheet };
}

function contactSheetFrom({ file, ffm, dur, w, h, fps, shots, transDur, out }) {
  const last = Math.round(dur * fps) - 1, list = shots?.length ? shots.map((s, i) => ({ id: s.id, label: s.label, t: steadyMid(s, transDur, i) })) : Array.from({ length: 9 }, (_, i) => ({ id: `#${i + 1}`, t: (dur * (i + 0.5)) / 9 }));
  const cells = [...list, { id: 'END', label: '最后一帧', t: last / fps }].map((c) => ({ ...c, f: Math.max(0, Math.min(last, Math.round(c.t * fps))) })), want = [...new Set(cells.map((c) => c.f))].sort((a, b) => a - b), cw = w / 2, ch = h / 2, size = cw * ch * 4;
  const r = spawnSync(ffm, ['-hide_banner', '-loglevel', 'error', '-i', file, '-an', '-vf', `select='${want.map((f) => `eq(n\\,${f})`).join('+')}',setpts=N/${fps}/TB,scale=${cw}:${ch}:flags=area,format=rgba`, '-r', String(fps), '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0 || r.stdout.length !== size * want.length) throw new Error(String(r.stderr).trim() || `应解码 ${want.length} 帧，实际 ${r.stdout.length / size} 帧`);
  const cols = w > h ? Math.min(4, cells.length) : Math.min(5, cells.length), gap = 12, lab = 36, rows = Math.ceil(cells.length / cols), c = createCanvas(cols * (cw + gap) + gap, rows * (ch + lab + gap) + gap), g = c.getContext('2d'); g.fillStyle = '#160a24'; g.fillRect(0, 0, c.width, c.height); g.textBaseline = 'middle';
  cells.forEach((k, i) => {
    const x = gap + (i % cols) * (cw + gap), y = gap + Math.floor(i / cols) * (ch + lab + gap), n = want.indexOf(k.f), one = createCanvas(cw, ch); one.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.stdout.buffer, r.stdout.byteOffset + n * size, size), cw, ch), 0, 0); g.drawImage(one, x, y + lab);
    g.fillStyle = '#2a1545'; g.fillRect(x, y, cw, lab); g.fillStyle = '#ffd257'; g.fillRect(x, y, 6, lab); g.font = `bold 21px ${FONT.mono}`; g.fillStyle = '#ffe97a'; g.fillText(k.id, x + 14, y + lab / 2); const tw = g.measureText(k.id).width; g.fillStyle = '#5ef7ff'; const tc = `${stamp(k.f / fps)}`; g.fillText(tc, x + 26 + tw, y + lab / 2);
    const lx = x + 38 + tw + g.measureText(tc).width; g.font = `bold 19px ${FONT.zh}`; g.fillStyle = '#fff3d6'; let s = k.label || ''; while (s && g.measureText(s).width > x + cw - lx - 6) s = s.replace(/…$/, '').slice(0, -1) + '…'; g.fillText(s, lx, y + lab / 2);
  });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, c.toBuffer('image/png'));
}

// 3:4 竖版封面（1080×1440）：取某一时刻的场景推近 + 真像素大标题（文字先在原生分辨率二值化，再整数放大）
export async function renderCover({ out, ...cover }) { return save(await coverCanvas(cover), out); }
async function coverCanvas({ t, title, subtitle = '', zoom = 1.4, buildStateFor }) {
  const { buildState, raster } = buildStateFor('3:4'), S = buildState(t), st = await createStage({ format: '3:4', scale: 4 });
  Object.assign(S, { dialog: false, topHud: false, transition: null, bubbles: [], signs: [], itemGet: null, titles: [], hud: false, cam: camOn(st.F, st.W / 2, st.F.feet, zoom, 36) });
  renderFrame(st, S, raster, []);
  const pixelText = (text, cy, size, minSize, top, bottom, edge) => {
    const w = st.W, h = size * 2, c = createCanvas(w, h), g = c.getContext('2d'); let z = size; g.textAlign = 'center'; g.textBaseline = 'middle';
    do { g.font = `bold ${z}px ${FONT.zh}`; z--; } while (g.measureText(text).width > w - 22 && z > minSize);
    g.fillText(text, w / 2, h / 2); const a = g.getImageData(0, 0, w, h).data, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 118, y0 = Math.round(cy - h / 2);
    const px = (x, y, col) => { st.ctx.fillStyle = col; st.ctx.fillRect(x * 4, (y0 + y) * 4, 4, 4); }, near = (x, y, r) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.abs(i) + Math.abs(j) <= r + 1 && on(x + i, y + j)) return true; return false; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (on(x, y)) px(x, y, !on(x, y - 1) ? '#ffffff' : y < h / 2 ? top : bottom); else if (edge && (on(x, y - 1) || on(x, y - 2))) px(x, y, edge); else if (near(x, y, 2) || (edge && near(x, y - 2, 2))) px(x, y, '#1a0a2c'); }
  };
  pixelText(title, 64, 60, 14, '#fff0a0', '#ffc940', '#e0507c');
  if (subtitle) pixelText(subtitle, 112, 17, 9, '#ffffff', '#c8f6ff', null);
  return st.canvas;
}
