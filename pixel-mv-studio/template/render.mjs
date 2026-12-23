// render.mjs — node render.mjs lint | keyframes | phases | frame <秒> | cover | full [--preset share]
import path from 'node:path';
import * as E from './engine.js';
import { ROOT, TITLE, SLUG, FORMAT, FPS, DUR, AUDIO, LINES } from './song.js';
import { timelineFor, COVER } from './scenes.js';

const USAGE = `用法：node render.mjs <命令>
  lint                    静态检查：转场 / 皮肤 / 重复 id / 未知字段 / 歌词时间 / 背景铺满 / 第 0 帧人物
  keyframes [--no-cover]  关键帧分镜板 qa/keyframe_board.png（末格附 3:4 封面预览）
  phases [--shots S03,S05]  多相位 + 转场中点自检板 qa/qa_phases.png
  frame <秒>              单帧检查
  cover                   3:4 封面
  full [--preset share]   整片；share = 微信转发轻量版（默认 master 高清母带）`;
const argv = process.argv.slice(2), cmd = argv[0]?.startsWith('--') ? 'keyframes' : argv[0] || 'keyframes', at = (...p) => path.join(ROOT, ...p);
const opt = (k) => { const i = argv.findIndex((a) => a === '--' + k || a.startsWith(`--${k}=`)); return i < 0 ? null : argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1]; };
const T = timelineFor(FORMAT), base = { format: FORMAT, buildState: T.buildState, raster: T.raster, lines: LINES }, cover = { ...COVER, buildStateFor: timelineFor };
const fail = (m, code = 1) => { console.error('✗ ' + m); process.exit(code); };

// 出图 / 渲染前先整体检查（含每个转场中点低清预画）；有错误立即停止，不会拖到整片渲染中途才崩
async function check() {
  const r = await E.lintTimeline({ timeline: T, format: FORMAT, lines: LINES, cover });
  r.warnings.forEach((w) => console.log('⚠ ' + w));
  if (r.errors.length) { r.errors.forEach((e) => console.error('✗ ' + e)); fail(`检查未通过：${r.errors.length} 个错误，请先修改`); }
  return r;
}

if (cmd === 'lint') {
  const r = await check(); console.log(`${r.warnings.length ? `检查完成：0 个错误，${r.warnings.length} 条警告（请逐条处理）` : '✓ 检查通过'} · ${T.shots.length} 个镜头 · ${LINES.length} 句歌词 · 片长 ${DUR}s`);
} else if (cmd === 'keyframes') {
  await check();
  console.log('关键帧分镜板 →', await E.renderKeyframeBoard({ ...base, title: `《${TITLE}》关键帧分镜板`, subtitle: `片长 ${DUR}s`, keyframes: T.keyframes, cover: argv.includes('--no-cover') ? null : cover, out: at('qa', 'keyframe_board.png') }));
} else if (cmd === 'phases') {
  await check(); const only = opt('shots')?.split(',');
  console.log('多相位自检板 →', await E.renderPhaseBoard({ timeline: T, title: `《${TITLE}》多相位自检`, format: FORMAT, only, lines: LINES, out: at('qa', 'qa_phases.png') }));
} else if (cmd === 'frame') {
  const t = +argv[1] || 0; console.log('单帧 →', await E.renderStill({ ...base, t, out: at('qa', `frame_${t.toFixed(2)}.png`) }));
} else if (cmd === 'cover') {
  console.log('封面 →', await E.renderCover({ ...cover, out: at('output', `${SLUG}_cover_3x4.png`) }));
} else if (cmd === 'full') {
  const preset = opt('preset') || 'master'; if (!E.PRESETS[preset]) fail(`--preset 可选：${Object.keys(E.PRESETS).join(' / ')}`, 2);
  await check(); if (!AUDIO) console.log('⚠ assets/clip_audio.wav 不存在，将渲染无声视频');
  const out = at('output', `${SLUG}_pixel_mv${preset === 'master' ? '' : '_' + preset}.mp4`), F = E.getFormat(FORMAT);
  const r = await E.renderVideo({ ...base, fps: FPS, dur: DUR, audio: AUDIO, preset, out });
  console.log(`渲染完成：${r.frames} 帧，用时 ${r.seconds}s，编码器 ${r.encoder}，${r.megabytes} MB`);
  const qc = E.qcVideo({ file: out, dur: r.frames / FPS, w: F.W * 4, h: F.H * 4, fps: FPS, audio: !!AUDIO, shots: T.shots, transDur: T.transDur, contactSheet: at('qa', 'contact_sheet.png') });
  console.log(qc.ok ? '✓ QC 通过' : '✗ QC 问题：' + qc.issues.join('；'), JSON.stringify({ duration: qc.duration, video: qc.video, loudness: qc.loudness }));
  console.log(`成片 → ${out}\n逐镜抽帧 → ${qc.contactSheet}`); if (!qc.ok) process.exitCode = 1;
} else fail(`未知命令 '${cmd}'\n${USAGE}`, 2);
