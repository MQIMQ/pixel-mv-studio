#!/usr/bin/env node
// doctor.mjs — 一键体检：Node / canvas / FFmpeg / 编码器 / 字体 / 语音识别
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), rows = [], tips = [];
const add = (st, name, info, tip) => { rows.push([st, name, info]); if (tip) tips.push(`${name}：${tip}`); };
const [maj, min] = process.versions.node.split('.').map(Number), okNode = maj > 18 || (maj === 18 && min >= 17);
add(okNode ? 'PASS' : 'FAIL', 'Node.js', `v${process.versions.node} · ${process.platform}-${process.arch}`, okNode ? null : '请安装 Node.js 20 或更高版本 https://nodejs.org');
let canvas = false; try { const m = await import('@napi-rs/canvas'); m.createCanvas(4, 4).getContext('2d').fillRect(0, 0, 1, 1); canvas = true; add('PASS', '@napi-rs/canvas', '可用'); } catch (e) { add('FAIL', '@napi-rs/canvas', e.code || e.message.split('\n')[0], `在 ${SKILL} 里执行 npm install（国内可加 --registry=https://registry.npmmirror.com）`); }
if (canvas) {
  const E = await import('../engine/index.js');
  try { const f = E.findFfmpeg(); add('PASS', 'FFmpeg', `${f}（${E.ffmpegSource(f)}）`); } catch (e) { add('FAIL', 'FFmpeg', '未找到', e.message); }
  try { const p = E.pickEncoder({ log: false }); add(p.hardware ? 'PASS' : 'WARN', '视频编码器', `${p.name}（${p.label}） · ${p.ffmpeg}（${E.ffmpegSource(p.ffmpeg)}）`, p.hardware ? null : '没有可用的硬件编码器，将用 CPU 编码：能正常出片，只是稍慢'); [...new Map(p.tried.filter((x) => x.encoder !== p.name || x.ffmpeg !== p.ffmpeg).map((x) => [x.encoder + x.ffmpeg, x])).values()].forEach((x) => rows.push(['  · ', '跳过', `${x.encoder} @ ${x.ffmpeg} → ${x.why}`])); const mis = E.nvencMismatch(p.tried); if (mis && p.name !== 'h264_nvenc') tips.unshift(`显卡编码：${mis.why}。二选一即可用上显卡编码：${mis.fix}`); else if (mis) tips.push(`显卡编码：${mis.why}。已自动改用兼容的 ${E.ffmpegSource(p.ffmpeg)} FFmpeg，可以直接用；想让系统版本也能用：${mis.fix}`); } catch (e) { add('FAIL', '视频编码器', e.message.split('\n')[0], '重新安装完整版 FFmpeg'); }
  const r = await E.registerFonts(); add(r.zhOk ? 'PASS' : 'WARN', '中文字体', r.MVZH || (r.zhOk ? '系统字体回退' : '缺失'), r.zhOk ? null : '设置 MV_FONT=/path/中文字体.ttf，或把字体放进 assets/fonts/');
}
try { await import('opencc-js'); add('PASS', 'opencc-js', '可用（歌词简繁转换）'); } catch { add('WARN', 'opencc-js', '未安装', `在 ${SKILL} 里重新执行 npm install；缺少它时查到的繁体歌词不会转成简体`); }
const { findPython } = await import('./python.mjs'), py = findPython(), keys = ['SILICONFLOW_API_KEY', 'OPENAI_API_KEY', 'GROQ_API_KEY'].filter((k) => process.env[k]);
add(py?.asr ? 'PASS' : 'WARN', '歌词识别 ASR', [py?.asr && `本地 ${py.asr}（Python ${py.version}）`, keys.length && `云端密钥 ${keys.join(', ')}（默认不使用，需显式 --engine cloud）`].filter(Boolean).join(' + ') || (py ? `Python ${py.version}，未安装 Whisper` : '未找到 Python'), py?.asr ? null : `不影响出片（可自备 .lrc）。要自动识别歌词请安装${py ? '' : ' Python 3.9+，再执行'}：pip install faster-whisper（国内加 -i https://mirrors.aliyun.com/pypi/simple）`);
console.log('pixel-mv-studio 体检\n' + '─'.repeat(72)); rows.forEach(([s, n, i]) => console.log(`${s.padEnd(5)} ${n.padEnd(16)} ${i}`)); console.log('─'.repeat(72));
if (tips.length) console.log('建议：\n' + tips.map((t) => '  - ' + t).join('\n'));
const fail = rows.some((r) => r[0] === 'FAIL'); console.log(fail ? '结果：FAIL（请先处理上面的 FAIL 项）' : '结果：PASS，可以开始做 MV'); process.exit(fail ? 1 : 0);
