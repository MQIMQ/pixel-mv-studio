// encoder.mjs — 跨平台 FFmpeg 定位 + 实测可用的硬件编码器选择 + 裸 RGBA 管道直推
//   编码器优先级：h264_nvenc → h264_videotoolbox(macOS) → h264_qsv → h264_amf → libx264
//   每一项都用「正式渲染同款参数」试编 2 帧，能编出来才算可用（避免 NVENC API / 驱动版本不匹配）。
//   环境变量：MV_FFMPEG=/path/ffmpeg 指定程序；MV_ENCODER=libx264 强制编码器；MV_SCAN_SIBLINGS=1 允许借用邻居项目的 ffmpeg（默认关闭）
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SKILL_ROOT } from './core.js';

const EXE = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
// 只在 PATH 里找，返回绝对路径（直接 spawn 'ffmpeg' 时 Windows 会先执行当前目录里的同名程序，不安全）
function onPath() { for (const d of (process.env.PATH || process.env.Path || '').split(path.delimiter)) { const q = d.replace(/^"|"$/g, ''); if (path.isAbsolute(q) && isFile(path.join(q, EXE))) return path.join(q, EXE); } return null; }
// 只用可信来源：MV_FFMPEG → <skill>/tools → 系统 PATH → npm 内置版。绝不扫描其它项目目录，除非显式设置 MV_SCAN_SIBLINGS=1
const sources = new Map();
export function ffmpegCandidates() {
  const out = [], add = (f, from) => { if (f && !out.includes(f)) { out.push(f); sources.set(f, from); } }, own = path.join(SKILL_ROOT, 'tools', EXE);
  add(process.env.MV_FFMPEG, 'MV_FFMPEG'); if (isFile(own)) add(own, 'Skill tools'); add(onPath(), '系统 PATH');
  try { add(createRequire(import.meta.url)('@ffmpeg-installer/ffmpeg').path, 'npm 内置'); } catch { /* optional dependency */ }
  if (process.env.MV_SCAN_SIBLINGS === '1') for (const root of [process.cwd(), SKILL_ROOT]) for (let d = path.resolve(root), i = 0; i < 5; i++, d = path.dirname(d)) for (const n of ls(d)) if (n.startsWith('pixel-mv-')) { const f = path.join(d, n, 'tools', EXE); if (isFile(f)) add(f, '邻居项目'); }
  return out;
}
export const ffmpegSource = (exe) => sources.get(exe) || '';
const run = (exe, args, opt = {}) => spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, ...opt });
export const FFMPEG_HELP = `没有找到可用的 FFmpeg。任选一种方式安装：
  Windows : winget install Gyan.FFmpeg    （装完重开终端）
  macOS   : brew install ffmpeg
  Linux   : sudo apt install ffmpeg
  或在 ${SKILL_ROOT} 里执行 npm install（会自动附带一份内置 FFmpeg），或把 ${EXE} 放进 ${path.join(SKILL_ROOT, 'tools')}`;

let anyFf = null, best = null;
const works = new Map(), alive = (exe) => { if (!works.has(exe)) works.set(exe, run(exe, ['-hide_banner', '-version']).status === 0); return works.get(exe); };
export function findFfmpeg() { // any working binary: audio, probing, QC
  if (anyFf) return anyFf;
  anyFf = ffmpegCandidates().find(alive); if (!anyFf) throw new Error(FFMPEG_HELP);
  return anyFf;
}

const threads = String(Math.max(2, Math.floor(os.cpus().length / 2)));
const cap = (m) => (m ? ['-maxrate', `${m}k`, '-bufsize', `${m * 2}k`] : []);
// 码率档位：master = 高清母带（cq 19）；share = 微信转发轻量版（cq 23 + 峰值限制，15 秒约 6–8 MB）
export const PRESETS = { master: { quality: 19, maxKbps: 0, aacKbps: 256 }, share: { quality: 23, maxKbps: 3900, aacKbps: 160 } };
const PROFILES = [
  { name: 'h264_nvenc', label: 'NVIDIA 显卡硬编', on: () => process.platform !== 'darwin', sets: [(q, m) => ['-preset', 'p5', '-rc', 'vbr', '-cq', String(q), '-b:v', '0', ...cap(m)], (q, m) => ['-preset', 'slow', '-rc', 'vbr', '-cq', String(q), '-b:v', '0', ...cap(m)]] },
  { name: 'h264_videotoolbox', label: 'Apple 硬编', on: () => process.platform === 'darwin', sets: [(q, m) => (m ? ['-b:v', `${m}k`] : ['-q:v', '68']), (q, m) => ['-b:v', m ? `${m}k` : '14M']] },
  { name: 'h264_qsv', label: 'Intel 核显硬编', on: () => process.platform !== 'darwin', sets: [(q, m) => (m ? ['-preset', 'medium', '-b:v', `${Math.round(m * 0.9)}k`, ...cap(m)] : ['-preset', 'medium', '-global_quality', String(q)])] },
  { name: 'h264_amf', label: 'AMD 显卡硬编', on: () => process.platform === 'win32', sets: [(q, m) => (m ? ['-quality', 'quality', '-rc', 'vbr_peak', '-b:v', `${Math.round(m * 0.9)}k`, ...cap(m)] : ['-quality', 'quality', '-rc', 'cqp', '-qp_i', String(q), '-qp_p', String(q + 2)])] },
  { name: 'libx264', label: 'CPU 软编（兼容兜底）', on: () => true, sets: [(q, m) => ['-preset', 'medium', '-crf', String(q - 1), '-threads', threads, ...cap(m)]] },
];
export function pickEncoder({ log = true } = {}) {
  if (best) return best;
  const forced = process.env.MV_ENCODER, tried = [], cands = ffmpegCandidates().filter(alive);
  if (!cands.length) throw new Error(FFMPEG_HELP);
  if (forced && !PROFILES.some((p) => p.name === forced)) throw new Error(`MV_ENCODER=${forced} 不支持，可选：${PROFILES.map((p) => p.name).join(' / ')}`);
  for (const P of PROFILES) {
    if (forced ? P.name !== forced : !P.on()) continue;
    for (const exe of cands) for (const set of P.sets) {
      const r = run(exe, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x480:r=24', '-frames:v', '2', '-c:v', P.name, ...set(19), '-pix_fmt', 'yuv420p', '-f', 'null', '-'], { timeout: 20000 });
      if (r.status === 0) { best = { ffmpeg: exe, name: P.name, label: P.label, hardware: P.name !== 'libx264', args: set, tried }; if (log) console.log(`[encoder] 使用 ${P.name}（${P.label}） · ${exe}（${ffmpegSource(exe)}）`); return best; }
      tried.push({ encoder: P.name, ffmpeg: exe, why: (r.stderr || String(r.error?.message || '')).trim().split('\n').find((l) => /driver|required|Cannot|Unknown|Error|No /i.test(l))?.trim() || '不可用', detail: r.stderr || '' });
    }
  }
  throw new Error('没有可用的 H.264 编码器：\n' + tried.map((x) => `  ${x.encoder} @ ${x.ffmpeg}: ${x.why}`).join('\n'));
}

// 系统 FFmpeg 的 NVENC 版本比显卡驱动新时，给出人话说明 { why, fix }；没有这个问题返回 null
export function nvencMismatch(tried) {
  const x = tried.find((e) => e.encoder === 'h264_nvenc' && /nvenc API version/i.test(e.detail)); if (!x) return null;
  const need = x.detail.match(/Required:\s*([\d.]+)/i)?.[1], have = x.detail.match(/Found:\s*([\d.]+)/i)?.[1], drv = x.detail.match(/minimum required Nvidia driver[^\d]*([\d.]+)/i)?.[1], cur = run('nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader'], { timeout: 8000 }).stdout?.trim().split('\n')[0];
  const why = `显卡没问题，是 FFmpeg 比显卡驱动新：${x.ffmpeg} 需要 NVENC API ${need || '更高版本'}${drv ? `（驱动 ≥ ${drv}）` : ''}，你的驱动${cur ? ` ${cur} ` : ''}只支持 ${have || '较低版本'}`;
  return { why, fix: `① 升级 NVIDIA 驱动（nvidia.cn/drivers）；② 下载 FFmpeg 6.1 或 7.1 的静态包，把其中的 ${EXE} 放到 ${path.join(SKILL_ROOT, 'tools', EXE)}` };
}

// const enc = openEncoder({ w, h, fps, audio:'clip.wav', out:'x.mp4', frames }); await enc.write(rgba); await enc.close();
export function openEncoder({ w, h, fps = 24, audio = null, out, frames = null, preset = 'master', quality, aacKbps }) {
  const Q = PRESETS[preset]; if (!Q) throw new Error(`preset 不支持 '${preset}'，可选：${Object.keys(PRESETS).join(' / ')}`); quality ??= Q.quality; aacKbps ??= Q.aacKbps; const kbps = Q.maxKbps && Math.round((Q.maxKbps * w * h) / (1440 * 1080));
  const E = pickEncoder(); fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', 'pipe:0'];
  if (audio) args.push('-i', audio, '-map', '0:v:0', '-map', '1:a:0');
  args.push('-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', E.name, ...E.args(quality, kbps), '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
  if (audio) args.push('-c:a', 'aac', '-b:a', `${aacKbps}k`, '-ar', '48000');
  if (frames) args.push('-t', (frames / fps).toFixed(4)); else if (audio) args.push('-shortest');
  args.push(out);
  const proc = spawn(E.ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let err = '', dead = null; proc.stderr.on('data', (d) => { err += d; });
  const done = new Promise((res) => { proc.on('error', (e) => { dead = e; res(); }); proc.on('close', (c) => { if (c) dead = new Error(`FFmpeg 退出码 ${c}\n${err.trim()}`); else if (!dead) dead = false; res(); }); });
  proc.stdin.on('error', () => {}); // EPIPE is reported through the exit code
  return {
    encoder: E.name, ffmpeg: E.ffmpeg,
    write: async (buf) => { if (dead) throw dead; if (!proc.stdin.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength))) await Promise.race([new Promise((r) => proc.stdin.once('drain', r)), done]); if (dead) throw dead; },
    close: async () => { proc.stdin.end(); await done; if (dead) throw dead; return out; },
  };
}
