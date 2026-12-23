#!/usr/bin/env node
// align_lyrics.mjs — 识别完之后，用正确歌词一键对齐（不重跑 Whisper），同步更新 lyrics.json 与 lyrics.lrc
//   node align_lyrics.mjs --lyrics assets/lyrics.json --text 正确歌词.txt     每行一句，不需要时间戳
//   node align_lyrics.mjs --lyrics assets/lyrics.json                         手改过 lyrics.json 的 text 后，重排逐字时间并刷新 lyrics.lrc
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewAlerts } from '../engine/lyric_source.mjs';
import { readLyricsJson, readPlainLyrics, alignLyrics, windowLines, checkLines, cutoffHint, toLrc, stamp } from '../engine/lyrics.mjs';

try {
  const a = {}, argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) { const [k, eq] = argv[i].replace(/^--/, '').split(/=(.*)/s); if (!argv[i].startsWith('--') || !['lyrics', 'text', 'help'].includes(k)) throw new Error(`无法识别的参数：${argv[i]}`); if (k === 'help') { a.help = true; break; } a[k] = eq ?? argv[++i]; if (!a[k]) throw new Error(`--${k} 缺少取值`); }
  if (a.help || !a.lyrics) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 4).join('\n')); process.exit(a.help ? 0 : 2); }
  const file = path.resolve(a.lyrics), raw = path.join(path.dirname(file), 'lyrics.raw.json'), cur = readLyricsJson(file), dur = cur.clip?.dur ?? Infinity;
  if (a.text) {
    const old = readLyricsJson(fs.existsSync(raw) ? raw : file); if (old.needsFill) throw new Error('这份歌词是空白模板，没有识别结果可以对齐；请重新运行 extract_lyrics.mjs 并加 --text');
    const heard = old.heard ?? dur, r = alignLyrics(old.lines, readPlainLyrics(path.resolve(a.text)), { dur, heard }), hint = cutoffHint(r.lines, dur, { heard, max: cur.clip?.available ?? Infinity });
    if (!fs.existsSync(raw)) fs.copyFileSync(file, raw);
    cur.lines = windowLines(r.lines, 0, dur); cur.aligned = { text: path.basename(a.text), ...r.stats }; cur.needsFill = false;
    console.log(`对齐完成：${cur.lines.length} 句 ${r.stats.total} 字，原字命中 ${r.stats.exact}，同音 / 近音 ${r.stats.similar}，其余按节奏推算`); r.notes.forEach((n) => console.log('⚠ ' + n)); if (hint) console.log('⚠ ' + hint);
  } else console.log('未提供 --text：按 lyrics.json 现有文字重排逐字时间');
  const { warnings: _, ...json } = cur, chk = checkLines(cur.lines, dur);
  fs.writeFileSync(file, JSON.stringify(json, null, 1), 'utf8'); fs.writeFileSync(path.join(path.dirname(file), 'lyrics.lrc'), toLrc(cur.lines, cur.title), 'utf8');
  cur.lines.forEach((l, i) => console.log(`${String(i + 1).padStart(2)}   ${stamp(l.start)}   ${stamp(l.end)}   ${l.text}`)); [...chk.errors, ...chk.warnings].forEach((w) => console.log('⚠ ' + w));
  console.log(`已更新：${file} 与 lyrics.lrc${fs.existsSync(raw) ? '（原始识别结果在 lyrics.raw.json）' : ''}`);
} catch (e) { console.error('✗ ' + e.message); process.exit(1); }
