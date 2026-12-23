#!/usr/bin/env node
// extract_lyrics.mjs — 视频/音频 → clip_audio.wav（混音用）+ 带时间戳歌词 lyrics.lrc / lyrics.json
//   node extract_lyrics.mjs --input 视频.mp4 [--start 0] [--dur 15] [--title 歌名] [--artist 歌手] [--out-dir ./assets]
//        [--text 正确歌词.txt]      每行一句的纯文本，自动对齐到识别出的时间（推荐，最省事也最准）
//        [--lyrics 歌词.lrc|.yrc|.srt] [--lyrics-offset 0]      已有带时间戳的歌词文件，不做识别
//        [--lang zh|en|ja|auto] [--model auto|small|medium|large-v3-turbo] [--device auto|cpu|cuda] [--prompt "歌名 歌手 关键词"]
//        [--no-online]                 不联网查歌词（默认会用歌名 / 歌手查 LRCLIB 公开歌词接口，只发文字，不上传音频）
//        [--engine local|none|cloud|siliconflow|openai|groq]    默认只在本机识别；写了云端服务名才会上传音频片段
//   歌词优先级：--lyrics / --text → 音频内嵌歌词 → LRCLIB 公开歌词 → 本机识别原文
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractClip, probeMedia, detectBeats, voicedSegments, readPcm, writeWav } from '../engine/audio.mjs';
import { parseLyricsFile, parseLrc, parsePlainLyrics, windowLines, splitWords, spread, tokenize, toLrc, stamp, readPlainLyrics, alignLyrics, checkLines, cutoffHint } from '../engine/lyrics.mjs';
import { readEmbedded, songIdentity, lrclibQueries, lrclibSearch, toSimplified, hasConverter, rateCandidates, verdict, pct, reviewAlerts, GATE } from '../engine/lyric_source.mjs';
import { findPython } from './python.mjs';

const LISTEN = 3;                                             // 识别时向后多听几秒，用来发现最后一句被截断
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FLAGS = ['input', 'start', 'dur', 'text', 'lyrics', 'lyrics-offset', 'lang', 'model', 'engine', 'device', 'prompt', 'title', 'artist', 'out-dir'], SWITCHES = ['no-online'];
function parseArgs(argv) {
  const a = {}; for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`无法识别的参数：${argv[i]}（带空格的路径请加引号）`);
    const [k, eq] = argv[i].slice(2).split(/=(.*)/s); if (k === 'help') return { help: true }; if (SWITCHES.includes(k)) { a[k] = eq !== 'false'; continue; }
    if (!FLAGS.includes(k)) throw new Error(`未知参数 --${k}，可用：${[...FLAGS, ...SWITCHES].map((f) => '--' + f).join(' ')}`);
    a[k] = eq ?? argv[++i]; if (a[k] === undefined) throw new Error(`--${k} 缺少取值`);
  } return a;
}
const num = (v, d, name) => { if (v == null) return d; const n = String(v).includes(':') ? String(v).split(':').reduce((a, b) => a * 60 + +b, 0) : +v; if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} 不是有效的秒数：${v}`); return n; };

// ---------------------------------------------------------------- ASR 结果 → 歌词行
const NOISE = /以下是中文流行歌曲|字幕|订阅|點贊|点赞|Amara|谢谢(观看|大家)|感谢(观看|收看)|明镜|by\s*索兰娅|MING PAO|優優獨播|请不吝|打赏|www\.|\.com/i;
const PUNCT = /[，。！？、；：,.!?;:"“”‘’（）()【】《》…~\-—♪♫]+/g;
export function toLines(segments, prompt = '') {
  const out = [];
  for (const s of segments) {
    if (!s.text || NOISE.test(s.text) || (prompt && s.text.trim() === prompt.trim())) continue;
    let W = s.words?.length ? s.words : spread(s.text, s.start, s.end), cur = [];
    const flush = () => {
      const words = splitWords(cur.map((w) => ({ ...w, text: w.text.replace(PUNCT, ' ').replace(/^\s+/, '').replace(/\s+/g, ' ') })).filter((w) => w.text.trim())); cur = [];
      if (!words.length) return; words[words.length - 1].text = words[words.length - 1].text.trimEnd();
      // English word tokens need a separating space back
      words.forEach((w, i) => { const n = words[i + 1]; if (n && /[A-Za-z0-9']$/.test(w.text) && /^[A-Za-z0-9']/.test(n.text)) w.text += ' '; });
      out.push({ start: words[0].start, end: words[words.length - 1].end, text: words.map((w) => w.text).join('').trim(), words });
    };
    W.forEach((w, i) => {
      cur.push(w); const n = W[i + 1]; if (!n) return;
      const len = tokenize(cur.map((x) => x.text).join('')).length;
      if (n.start - w.end > 0.55 || (/[，。！？,.!?;；]\s*$/.test(w.text) && len >= 4) || (len >= 14 && n.start - w.end > 0.12) || len >= 20) flush();
    }); flush();
  }
  // hallucinated loops: the same line three times in a row
  return out.sort((a, b) => a.start - b.start).filter((l, i, L) => !(i > 1 && L[i - 1].text === l.text && L[i - 2].text === l.text));
}

// ---------------------------------------------------------------- 云端 ASR
const CLOUD = {
  siliconflow: { env: 'SILICONFLOW_API_KEY', base: () => process.env.SILICONFLOW_BASE_URL || 'https://api.siliconflow.cn/v1', model: 'FunAudioLLM/SenseVoiceSmall', words: false },
  openai: { env: 'OPENAI_API_KEY', base: () => process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1', model: 'whisper-1', words: true },
  groq: { env: 'GROQ_API_KEY', base: () => process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo', words: true },
};
async function cloudAsr(name, wav, { lang, prompt }) {
  const P = CLOUD[name], form = new FormData(); form.append('file', new Blob([fs.readFileSync(wav)], { type: 'audio/wav' }), 'audio.wav'); form.append('model', P.model);
  if (P.words) { form.append('response_format', 'verbose_json'); form.append('timestamp_granularities[]', 'word'); form.append('timestamp_granularities[]', 'segment'); if (lang !== 'auto') form.append('language', lang); if (prompt) form.append('prompt', prompt); }
  const r = await fetch(P.base().replace(/\/$/, '') + '/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${process.env[P.env]}` }, body: form, signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
  const j = await r.json();
  if (P.words) {
    const words = (j.words || []).map((w) => ({ text: w.word, start: w.start, end: w.end })), segs = j.segments || [];
    const segments = segs.length ? segs.map((s, i) => ({ start: s.start, end: s.end, text: s.text, words: words.filter((w) => { const m = (w.start + w.end) / 2; return m >= (i ? s.start : -1) && m < (segs[i + 1]?.start ?? Infinity); }) })) : [{ start: words[0]?.start ?? 0, end: words.at(-1)?.end ?? 0, text: j.text, words }];
    return { segments, timing: 'word', model: P.model };
  }
  // text-only engine: lay phrases over the voiced regions of the clip
  const text = (j.text || '').replace(/<\|[^|]*\|>/g, '').replace(/\p{Extended_Pictographic}/gu, '').trim(); if (!text) return { segments: [], timing: 'estimated', model: P.model };
  return { segments: layOut(text.split(/[，。！？,.!?;；\n]+/).map((x) => x.trim()).filter(Boolean), wav), timing: 'estimated', model: P.model };
}
function layOut(parts, wav) {
  const vs = voicedSegments(wav), total = vs.reduce((s, [a, b]) => s + b - a, 0) || 1, at = (u) => { let x = u * total; for (const [a, b] of vs) { if (x <= b - a) return a + x; x -= b - a; } return vs.at(-1)?.[1] ?? u; };
  const n = parts.map((x) => tokenize(x).length), sum = n.reduce((a, b) => a + b, 0); let c = 0;
  return parts.map((text, i) => { const a = at(c / sum); c += n[i]; return { text, start: a, end: Math.max(a + 0.4, at(c / sum) - 0.05) }; });
}
function localAsr(wav, dir, o) {
  const py = findPython(); if (!py?.asr) return null;
  const raw = path.join(dir, '_asr_raw.json'); fs.rmSync(raw, { force: true });
  const go = (device) => spawnSync(py.cmd, [...py.args, path.join(HERE, 'asr_whisper.py'), '--input', wav, '--out', raw, '--lang', o.lang, '--model', o.model, '--device', device, '--prompt', o.prompt], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', ...(o.offline ? { MV_OFFLINE: '1', HF_HUB_OFFLINE: '1' } : {}) }, windowsHide: true });
  let r = go(o.device); if (o.device !== 'cpu' && !fs.existsSync(raw)) { console.log('[asr] 显卡识别异常退出，改用 CPU 重试'); r = go('cpu'); }
  if (r.status !== 0 || !fs.existsSync(raw)) throw new Error(`本地 Whisper 退出码 ${r.status}`);
  const j = JSON.parse(fs.readFileSync(raw, 'utf8')); fs.rmSync(raw, { force: true });
  return { segments: j.segments, timing: 'word', model: `${j.engine} ${j.model}` };
}

// ---------------------------------------------------------------- 自动找歌词：内嵌标签 → LRCLIB。返回 null = 保留识别原文
async function autoLyrics({ a, input, full, dur, heard, start, media, notes, candFile }) {
  let emb = {}; try { emb = readEmbedded(input); } catch (e) { notes.push(`读取内嵌标签失败：${e.message}`); }
  const maybes = [], label = (c) => (c.source === 'embedded' ? `音频内嵌歌词标签（${c.tag}）` : `LRCLIB 公开歌词（《${c.title}》- ${c.artist}`), low = (c) => `识别 ${c.tokens} 字，命中 ${pct(c.hitRate)}`;
  const take = (c) => {
    const L = windowLines(c.r.lines, 0, dur); if (!L.length) return null; const emb = c.source === 'embedded';
    console.log(`      歌词来源：${emb ? `${label(c)}，匹配度 ${pct(c.hitRate)}，已自动对齐到这段音频` : `${label(c)}，匹配度 ${pct(c.hitRate)}，已自动定位对应片段并转简体）`}`); notes.push(...c.r.notes);
    return { lines: L, all: c.r.lines, aligned: { text: emb ? '内嵌歌词' : `LRCLIB #${c.id}`, ...c.r.stats }, source: { type: c.source, ...(emb ? { tag: c.tag } : { id: c.id, title: c.title, artist: c.artist }), hitRate: +c.hitRate.toFixed(3) } };
  };
  if (emb.lyrics) {
    const text = await toSimplified(emb.lyrics.text), lines = parsePlainLyrics(text); console.log(`      发现音频内嵌歌词（标签 ${emb.lyrics.tag}，共 ${lines.length} 句，离线读取）`);
    if (full) {
      const [c] = await rateCandidates(full, [{ source: 'embedded', tag: emb.lyrics.tag, lines }], { dur, heard }), v = verdict(c); if (v === 'adopt') { const r = take(c); if (r) return r; }
      if (v === 'maybe') maybes.push(c); else console.log(`      内嵌歌词和识别结果对不上（${low(c)}），不采用`);
    } else { // 没有语音识别：标签自带时间且没超出文件总长时，可以直接用
      const all = parseLrc(text), L = windowLines(all, start, dur);
      if (L.length && all.at(-1).start <= media.duration) { console.log('      歌词来源：音频内嵌歌词标签（自带时间戳）'); notes.push('没有语音识别结果，时间直接取自内嵌歌词，请核对是否对得上'); return { lines: L, source: { type: 'embedded', tag: emb.lyrics.tag } }; }
      notes.push('发现内嵌歌词，但没有语音识别结果可以对齐时间；装好 faster-whisper 后重跑即可自动使用');
    }
  }
  if (!full) return null;
  const id = songIdentity({ title: a.title, artist: a.artist, embedded: emb, file: input });
  if (a['no-online']) console.log('      已指定 --no-online：不联网查歌词');
  else if (!id) console.log('      没有可靠的歌名，不联网查歌词（加 --title 歌名 [--artist 歌手] 可自动查公开歌词）');
  else {
    console.log(`      查询 LRCLIB 公开歌词：${id.title}${id.artist ? ` / ${id.artist}` : ''}（歌名来自${id.from}；只发送这几个字，不上传音频）`); let seen = 0, best = null, failed = false;
    if (!(await hasConverter())) notes.push('缺少简繁转换组件 opencc-js，繁体歌词不会转简体：请在 Skill 目录重新执行 npm install');
    for (const q of await lrclibQueries(id)) {
      let cands; try { cands = await lrclibSearch(q); } catch (e) { failed = true; notes.push(`公开歌词接口连不上（${e.message}），已跳过，不影响继续制作`); break; }
      seen += cands.length; const [c] = await rateCandidates(full, cands, { dur, heard }), v = verdict(c); console.log(`      · 「${q}」返回 ${cands.length} 份歌词${c ? `，最高匹配度 ${pct(c.hitRate)}（《${c.title}》- ${c.artist}）` : ''}`);
      if (v === 'adopt') { const r = take(c); if (r) return r; } else if (v === 'maybe') maybes.push(c); if (c && c.hitRate > (best?.hitRate ?? -1)) best = c;
    }
    if (!failed && !maybes.length) console.log(best ? `⚠ 公开库未匹配到同版歌曲，已回退本地识别结果，可发正确歌词文本一键对齐（最接近的《${best.title}》- ${best.artist} 匹配度只有 ${pct(best.hitRate)}，低于 ${pct(GATE.maybe)}，已丢弃）` : `⚠ 公开库${seen ? '未匹配到同版歌曲' : '没有收录这首歌'}，已回退本地识别结果，可发正确歌词文本一键对齐`);
  }
  const m = maybes.sort((x, y) => y.hitRate - x.hitRate)[0];
  if (m) {
    fs.writeFileSync(candFile, m.r.lines.map((l) => l.text).join('\n') + '\n', 'utf8');
    console.log(`⚠ 找到一份可能的歌词，但把握不够，没有自动采用：${label(m)}${m.source === 'embedded' ? '' : '）'}，${low(m)}\n${m.r.lines.map((l) => '      | ' + l.text).join('\n')}\n      通读上下文判断：确实是这首歌就运行下面的命令采用它；拿不准就沿用识别结果，交付时把这份候选附给用户 → node "${path.join(HERE, 'align_lyrics.mjs')}" --lyrics "${path.join(path.dirname(candFile), 'lyrics.json')}" --text "${candFile}"`);
  }
  return null;
}

// ---------------------------------------------------------------- main
async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help || !a.input) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 10).join('\n')); process.exit(a.help ? 0 : 2); }
  if (a.text && a.lyrics) throw new Error('--text（纯文本）和 --lyrics（带时间戳）只能给一个');
  if (a['no-online'] && a.engine && !['local', 'none', 'auto'].includes(a.engine)) throw new Error(`--no-online 与云端识别 --engine ${a.engine} 冲突，只能选一个`);
  const ref = a.text ? readPlainLyrics(path.resolve(a.text)) : null;
  const input = path.resolve(a.input), dir = path.resolve(a['out-dir'] || './assets'), media = probeMedia(input);
  if (!media.audio) throw new Error(`这个文件没有音轨：${input}`);
  const start = num(a.start, 0, 'start'); if (start >= media.duration) throw new Error(`--start ${start} 超过了素材总长 ${media.duration}s`);
  const left = media.duration - start, dur = +Math.min(left, num(a.dur, left <= 30 ? left : 15, 'dur')).toFixed(3); if (dur < 1) throw new Error('截取片段不足 1 秒');
  const lang = a.lang || 'zh', o = { lang, model: a.model || 'auto', device: a.device || process.env.MV_ASR_DEVICE || 'auto', prompt: a.prompt || '', offline: !!a['no-online'] }, title = a.title || path.basename(input, path.extname(input));
  fs.mkdirSync(dir, { recursive: true });
  console.log(`[1/3] 提取音频：${path.basename(input)}（${media.video ? `视频 ${media.video.w}×${media.video.h}` : '音频'}，总长 ${media.duration.toFixed(1)}s）→ 截取 ${start}s 起 ${dur}s`);
  const wav = path.join(dir, 'clip_audio.wav'), asrWav = path.join(dir, 'asr_16k.wav'), heard = +Math.min(left, dur + (a.lyrics ? 0 : LISTEN)).toFixed(3);
  const clip = extractClip({ input, start, dur, out: wav });
  writeWav(asrWav, readPcm(input, { start, dur: heard, sr: 16000, ch: 1, af: 'highpass=f=90,lowpass=f=7600,dynaudnorm=f=250:g=15:p=0.9' }), { sr: 16000, ch: 1 });
  console.log(`      响度 ${clip.source.I} → ${clip.result.I} LUFS，真峰值 ${clip.result.TP} dBTP`);

  if (heard > dur) console.log(`      识别时会多听 ${(heard - dur).toFixed(1)}s，用来检查最后一句是否被截断（成片音频仍是 ${dur}s）`);

  let lines = null, full = null, aligned = null, engine = '', timing = 'word', needsFill = false, source = null; const notes = [], candFile = path.join(dir, 'lyrics.candidate.txt'); fs.rmSync(candFile, { force: true });
  if (a.lyrics) {
    console.log(`[2/3] 使用已有歌词文件：${path.basename(a.lyrics)}`); const all = parseLyricsFile(path.resolve(a.lyrics)), off = Number(a['lyrics-offset'] || 0); if (!Number.isFinite(off)) throw new Error('--lyrics-offset 必须是数字');
    lines = windowLines(all.map((l) => ({ ...l, start: l.start + off, end: l.end + off, words: l.words.map((w) => ({ ...w, start: w.start + off, end: w.end + off })) })), start, dur); engine = `file:${path.basename(a.lyrics)}`; timing = 'file';
    if (!lines.length) notes.push(`歌词文件在 ${start}–${(start + dur).toFixed(1)}s 内没有内容。若素材本身就是歌曲中段的剪辑，请用 --lyrics-offset -<片段在整首歌里的起点秒数> 对齐`);
  } else {
    // 隐私：默认只用本机识别；即使系统里有云端密钥，也必须显式写 --engine cloud 或服务名才会上传
    const want = a.engine === 'auto' ? 'local' : a.engine || 'local', keys = Object.keys(CLOUD).filter((k) => process.env[CLOUD[k].env]), order = want === 'cloud' ? keys : want === 'none' ? [] : [want];
    if (want === 'cloud' && !keys.length) notes.push(`没有设置云端密钥：${Object.values(CLOUD).map((c) => c.env).join(' / ')}`);
    for (const e of order) {
      if (e !== 'local' && !CLOUD[e]) throw new Error(`--engine 不支持 ${e}`);
      if (e !== 'local' && !process.env[CLOUD[e].env]) { notes.push(`未设置 ${CLOUD[e].env}`); continue; }
      console.log(`[2/3] 识别歌词：${e === 'local' ? `本机 Whisper（音频不会上传）` : `${e} ${CLOUD[e].model}（音频片段会上传到该服务）`}`);
      try {
        const r = e === 'local' ? localAsr(asrWav, dir, o) : await cloudAsr(e, asrWav, o);
        if (!r) { notes.push('本机没有可用的语音识别。安装：pip install faster-whisper   （国内：pip install -i https://mirrors.aliyun.com/pypi/simple faster-whisper）'); continue; }
        const all = toLines(r.segments, o.prompt), L = windowLines(all, 0, dur).filter((l) => l.words.length); if (!L.length) { notes.push(`${e} 没有识别到人声`); continue; }
        lines = L; full = all; engine = `${e === 'local' ? 'local' : e}:${r.model}`; timing = r.timing; break;
      } catch (err) { notes.push(`${e} 识别失败：${err.message}`); }
    }
  }
  const hasRef = !!ref;
  if (!ref && !a.lyrics) {
    const found = await autoLyrics({ a, input, full, dur, heard, start, media, notes, candFile });
    if (found) { lines = found.lines; aligned = found.aligned ?? null; source = found.source; if (found.all) full.aligned = found.all; else { engine = 'embedded'; timing = 'file'; } }
  }
  if (ref && full) try {
    const r = alignLyrics(full, ref, { dur, heard }), L = windowLines(r.lines, 0, dur); if (!L.length) throw new Error('对齐后没有落在片段内的歌词');
    aligned = { text: path.basename(a.text), ...r.stats }; source = { type: 'text', name: path.basename(a.text) }; notes.push(...r.notes); lines = L; full.aligned = r.lines;
    console.log(`      已按 ${path.basename(a.text)} 强制对齐：${L.length} 句 ${r.stats.total} 字，原字命中 ${r.stats.exact}，同音 / 近音 ${r.stats.similar}，其余按节奏推算`);
  } catch (e) { notes.push(`--text 对齐失败，保留原始识别结果：${e.message}`); }
  else if (ref) { // 没有识别结果：只能按音量估算
    lines = windowLines(layOut(ref, asrWav).map((s) => ({ ...s, words: spread(s.text, s.start, s.end) })), 0, dur); engine ||= 'text'; timing = 'estimated'; notes.push('没有语音识别结果，歌词时间是按音量估算的，请逐句核对');
  }
  if (!lines?.length) {
    needsFill = !0; engine ||= 'template'; timing = 'estimated'; const seg = voicedSegments(asrWav);
    lines = (seg.length ? seg : [[0, dur]]).map(([s, e], i) => ({ start: s, end: e, text: `【待填第${i + 1}句】`, words: spread(`【待填第${i + 1}句】`, s, e) }));
  }
  const beats = detectBeats(wav), json = { version: 1, title, engine, timing, needsFill, clip: { source: path.basename(input), start, dur, available: +left.toFixed(3) }, source: source || { type: a.lyrics ? 'file' : needsFill ? 'template' : ref ? 'text' : 'asr' }, ...(aligned ? { aligned } : {}), beats, lines };
  const alerts = needsFill || a.lyrics ? [] : reviewAlerts(full, lines, dur); if (alerts.length) json.review = alerts;
  if (full) fs.writeFileSync(path.join(dir, 'lyrics.raw.json'), JSON.stringify({ version: 1, note: '原始识别结果备份（含多听的几秒）；align_lyrics.mjs 会从这里重新对齐', title, engine, timing, heard, clip: json.clip, lines: full.map((l) => ({ ...l })) }, null, 1), 'utf8');
  else fs.rmSync(path.join(dir, 'lyrics.raw.json'), { force: true });
  const hint = full && cutoffHint(full.aligned || full, dur, { heard, max: +left.toFixed(1) }), chk = checkLines(lines, dur); if (!needsFill) notes.push(...chk.errors, ...chk.warnings);
  fs.writeFileSync(path.join(dir, 'lyrics.json'), JSON.stringify(json, null, 1), 'utf8'); fs.writeFileSync(path.join(dir, 'lyrics.lrc'), toLrc(lines, title), 'utf8');

  console.log(`[3/3] 歌词结果（${engine}，时间相对片段开头，时间轴精度：${{ word: '逐字', file: '来自歌词文件', estimated: '估算' }[timing]}）\n`);
  console.log(' #   开始       结束       歌词\n' + '─'.repeat(60)); lines.forEach((l, i) => console.log(`${String(i + 1).padStart(2)}   ${stamp(l.start)}   ${stamp(l.end)}   ${l.text}${l.sub ? `  /  ${l.sub}` : ''}`)); console.log('─'.repeat(60));
  notes.forEach((n) => console.log('⚠ ' + n)); if (hint) console.log('⚠ ' + hint);
  if (alerts.length) console.log(`\n${'!'.repeat(60)}\n‼ 歌词很可能有漏听 / 错位，不能直接当成可靠歌词：\n${alerts.map((x) => '   · ' + x).join('\n')}\n   处理：先换 --model large-v3-turbo 重新识别；仍有问题，再向用户要这一段的正确歌词，按行存成 txt 用 --text 对齐\n${'!'.repeat(60)}\n`);
  if (needsFill) console.log('⚠ 这是按音量切出的空白模板：请把 lyrics.json 里每行的 text 改成真实歌词（时间轴会自动沿用）。');
  else if (source?.type === 'lrclib' || source?.type === 'embedded') console.log('歌词可靠，可以直接继续制作；交付成片时附上歌词表（不同版本可能有个别字不同）。');
  else if (!a.lyrics && !hasRef) console.log(`这是识别原文，请通读检查同音字 / 漏字，语句通顺就继续。错得多：把正确歌词按行存成 txt，运行 node "${path.join(HERE, 'align_lyrics.mjs')}" --lyrics "${path.join(dir, 'lyrics.json')}" --text 歌词.txt（不用重新识别）；只错一两个字：直接改 lyrics.json 对应行的 text，words 不用动。`);
  console.log(`输出：${dir}\n  clip_audio.wav · asr_16k.wav · lyrics.lrc · lyrics.json${full ? ' · lyrics.raw.json' : ''}（鼓点 ${beats.length} 个）`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main().catch((e) => { console.error('✗ ' + e.message); process.exit(1); });
