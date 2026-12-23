// lyrics.mjs — 歌词解析与统一数据结构（LRC / 增强 LRC / YRC / SRT / lyrics.json）
//   行结构：{ start, end, text, words:[{ text, start, end }], sub? }   时间单位 = 秒
import fs from 'node:fs';
import path from 'node:path';
import { alignTokens, timeTokens } from './align.mjs';

const CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const r3 = (v) => +v.toFixed(3);
const CREDIT = /^\s*(作?词|作?曲|编曲|制作人?|监制|混音|母带|录音|和声|吉他|贝斯|鼓|出品|发行|企划|统筹|演唱|原唱|歌手|OP|SP|Lyrics?|Composer|Arranger|Producer)[^:：]{0,12}[:：]/i;

// 中文逐字、英文逐词；空格并入前一个 token
export function tokenize(text) {
  const out = [];
  for (const m of text.matchAll(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af][^\S\n]*|[^\s\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+[^\S\n]*/g)) out.push(m[0]);
  return out;
}
const weight = (tok) => (CJK.test(tok) ? 1 : Math.max(0.6, tok.trim().length * 0.32));
// spread tokens over [a, b] proportionally to their sung weight
export function spread(text, a, b) {
  const toks = tokenize(text), sum = toks.reduce((s, x) => s + weight(x), 0) || 1; let c = a;
  return toks.map((text) => { const s = c; c += ((b - a) * weight(text)) / sum; return { text, start: r3(s), end: r3(c) }; });
}
// ASR 词 → 逐字（多字词按时长均分）
export const splitWords = (words) => words.flatMap((w) => { const x = spread(w.text, w.start, w.end); if (/\s$/.test(w.text) && x.length && !/\s$/.test(x[x.length - 1].text)) x[x.length - 1].text += ' '; return x; });

const clock = (m, s) => +m * 60 + +s.replace(':', '.');
function closeLines(L) { // give end times to formats that only store starts
  L.sort((a, b) => a.start - b.start);
  L.forEach((l, i) => {
    if (l.end != null) return;
    const next = L[i + 1]?.start ?? Infinity, natural = l.start + Math.max(1.2, tokenize(l.text).reduce((s, x) => s + weight(x), 0) * 0.42);
    l.end = r3(Math.min(next - 0.04, natural)); if (!l.words) l.words = spread(l.text, l.start, l.end);
  });
  return L.filter((l) => l.text && !CREDIT.test(l.text) && l.end > l.start);
}
export function parseLrc(txt) {
  const out = [], off = (+(txt.match(/^\[offset:\s*(-?\d+)\]/im)?.[1] || 0)) / 1000;
  for (const raw of txt.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)]; if (!stamps.length) continue;
    const body = raw.replace(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g, ''), text = body.replace(/<[\d:.]+>/g, '').trim();
    const ws = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)].map((m) => ({ start: clock(m[1], m[2]) - off, text: m[3] })).filter((w) => w.text);
    for (const m of stamps) {
      const l = { start: r3(Math.max(0, clock(m[1], m[2]) - off)), text };
      if (ws.length > 1 && stamps.length === 1) { l.words = splitWords(ws.map((w, i) => ({ text: w.text, start: w.start, end: ws[i + 1]?.start ?? w.start + 0.4 }))); l.end = l.words[l.words.length - 1].end; }
      out.push(l);
    }
  }
  // bilingual LRC: same timestamp twice → second one becomes the translation
  const L = []; for (const l of out.sort((a, b) => a.start - b.start)) { const p = L[L.length - 1]; if (p && Math.abs(p.start - l.start) < 0.02 && l.text) { if (p.text) p.sub = l.text; else L[L.length - 1] = l; } else L.push(l); }
  // blank timed lines mark the end of the previous one
  L.forEach((l, i) => { if (!l.text && L[i - 1] && L[i - 1].end == null) { const p = L[i - 1], n = p.start + Math.max(1.2, tokenize(p.text).length * 0.6); p.end = r3(Math.min(l.start, n)); p.words = spread(p.text, p.start, p.end); } });
  return closeLines(L);
}
export function parseYrc(txt) {
  const out = [];
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.match(/^\[(\d+),(\d+)\](.*)$/); if (!m) continue;
    const words = [...m[3].matchAll(/\((\d+),(\d+),\d+\)(.*?)(?=\(\d+,\d+,\d+\)|$)/g)].filter((w) => w[3]).map((w) => ({ text: w[3], start: +w[1] / 1000, end: (+w[1] + +w[2]) / 1000 }));
    if (words.length) out.push({ start: words[0].start, end: words[words.length - 1].end, words, text: words.map((w) => w.text).join('').trim() });
  }
  return closeLines(out);
}
export function parseSrt(txt) {
  const T = (s) => { const m = s.match(/(?:(\d+):)?(\d+):(\d+)[,.](\d+)/); return (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}`; };
  return closeLines(txt.replace(/\r/g, '').split(/\n\s*\n/).flatMap((b) => {
    const m = b.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/); if (!m) return [];
    const [text, sub] = m[3].trim().split('\n').map((s) => s.replace(/<[^>]+>/g, '').trim()), start = T(m[1]), end = T(m[2]);
    return [{ start, end, text, ...(sub ? { sub } : {}), words: spread(text, start, end) }];
  }));
}
export function decodeText(buf) { // UTF-8 / UTF-8 BOM / UTF-16 / GB18030（老歌词文件常见）
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('gb18030').decode(buf); }
}
export function parseLyricsFile(file) {
  const txt = decodeText(fs.readFileSync(file)).replace(/^\uFEFF/, ''), ext = path.extname(file).toLowerCase();
  if (ext === '.json') return parseJson(JSON.parse(txt)).lines;
  if (ext === '.srt' || /-->/.test(txt)) return parseSrt(txt);
  if (ext === '.yrc' || /^\[\d+,\d+\]\(\d+,\d+,\d+\)/m.test(txt)) return parseYrc(txt);
  return parseLrc(txt);
}
// 旧的逐字时间 + 新文字 → 新的逐字时间。改动不大时保留首尾与没改的字，只在改动处局部插值；改动很大才整行重排
export function retime(words, text, start, end) {
  const toks = tokenize(text), n = words?.length || 0; if (!n || !toks.length) return spread(text, start, end);
  const a = words[0].start, b = words[n - 1].end;
  if (n === toks.length) return words.map((w, i) => ({ ...w, text: toks[i] }));
  const map = alignTokens(words.map((w) => w.text), toks);
  if (Math.abs(n - toks.length) > 2 && map.filter((x) => x.score > 0).length < toks.length * 0.5) return spread(text, a, b);
  const T = timeTokens(words, map, toks.map(() => 0), { t0: a, t1: b }); T[0].start = a; T[T.length - 1].end = b;
  for (const w of T) { w.start = Math.min(w.start, b); w.end = Math.min(w.end, b); }
  if (T.some((w) => w.end - w.start < 0.02)) return spread(text, a, b);
  return toks.map((text, i) => ({ text, start: r3(T[i].start), end: r3(T[i].end) }));
}
// 人工校对只需改 lyrics.json 每行的 text：若与 words 不一致，这里自动重排；words 超出本行起止时间则作废重排
function parseJson(j) {
  const warnings = [], lines = (Array.isArray(j) ? j : j.lines).map((l, i) => {
    let words = l.words; const text = String(l.text ?? ''), joined = (words || []).map((w) => w.text).join('').replace(/\s+/g, '');
    if (words?.length && words.some((w, k) => !(w.start >= l.start - 0.05 && w.end <= l.end + 0.05 && w.end >= w.start - 1e-3 && (!k || w.start >= words[k - 1].start - 0.01)))) { warnings.push(`第 ${i + 1} 句「${text}」的 words 超出本句起止时间或倒序，已作废并按 ${l.start}–${l.end}s 重排`); words = null; }
    if (!words?.length) words = spread(text, l.start, l.end); else if (joined !== text.replace(/\s+/g, '')) words = retime(words, text, l.start, l.end);
    return { ...l, text, words };
  });
  lines.warnings = warnings; return { ...j, lines };
}
export const readLyricsJson = (file) => parseJson(JSON.parse(decodeText(fs.readFileSync(file)).replace(/^\uFEFF/, '')));
// 防呆检查 → { errors, warnings }：起止颠倒、倒序、重叠、超高速、未填写
export function checkLines(lines, dur = Infinity) {
  const errors = [], warnings = [];
  lines.forEach((l, i) => {
    const p = lines[i - 1], id = `第 ${i + 1} 句「${l.text}」`, sung = (l.words || []).filter((w) => w.end > w.start && w.text.trim()), span = sung.length ? sung[sung.length - 1].end - sung[0].start : 0;
    if (!(l.end > l.start)) errors.push(`${id}结束时间 ${l.end} 不晚于开始时间 ${l.start}`);
    if (/待填|请填入/.test(l.text)) errors.push(`${id}还是未填写的模板`);
    if (p && l.start < p.start) errors.push(`${id}开始于 ${l.start}s，比上一句还早（时间倒序）`);
    else if (p && l.start < p.end - 0.02) warnings.push(`${id}与上一句重叠 ${(p.end - l.start).toFixed(2)}s`);
    if (l.start >= dur) warnings.push(`${id}在片尾 ${dur}s 之后，不会显示`);
    if (sung.length >= 4 && sung.length / span > 9) warnings.push(`${id}每秒 ${(sung.length / span).toFixed(1)} 字，唱不了这么快，请检查时间或断句`);
  });
  return { errors, warnings };
}

// ---------------------------------------------------------------- 正确歌词文本 → 强制对齐
// 每行一句；自动忽略空行、[00:12.3] 时间标记、[副歌] 段落标记、作词作曲信息
export function parsePlainLyrics(text) {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).map((s) => s.replace(/\[\d+:\d+(?:[.:]\d+)?\]|<\d+:\d+(?:\.\d+)?>/g, '').replace(/\s+/g, ' ').trim())
    .filter((s) => s && !CREDIT.test(s) && !/^[[【(（][^\]】)）]{0,16}[\]】)）]$/.test(s) && !/^\[(ti|ar|al|by|offset|re|ve):/i.test(s) && /[\p{L}\p{N}]/u.test(s));
}
export const readPlainLyrics = (file) => { const L = parsePlainLyrics(decodeText(fs.readFileSync(file))); if (!L.length) throw new Error(`歌词文本是空的：${file}`); return L; };
// 标点不单独占时间：并入相邻的字
const lyricTokens = (text) => { const out = []; let lead = ''; for (const t of tokenize(text)) { if (/[\p{L}\p{N}]/u.test(t)) { out.push(lead + t); lead = ''; } else if (out.length) out[out.length - 1] += t; else lead += t; } return out; };
// asrLines：识别出的行（含 words）；ref：正确的分行文本 → { lines, stats, notes }
export function alignLyrics(asrLines, ref, { dur = Infinity, heard = dur } = {}) {
  const A = asrLines.flatMap((l) => l.words || spread(l.text, l.start, l.end)).filter((w) => w.text.trim()).sort((a, b) => a.start - b.start), B = ref.flatMap((text, line) => lyricTokens(text).map((t) => ({ text: t, line })));
  if (!A.length) throw new Error('识别结果里没有可用的逐字时间');
  const window = B.length > A.length * 1.5 + 6, map = alignTokens(A.map((w) => w.text), B.map((b) => b.text), { window }), notes = [];
  // 给了整首歌的歌词：只留下片段里真正唱到的那几句
  let keep = ref.map((_, i) => i);
  if (window) {
    const hit = keep.map((i) => { const x = map.filter((_, j) => B[j].line === i); return x.filter((q) => q.score > 0).length / x.length; }), on = keep.filter((i) => hit[i] >= 0.34);
    if (!on.length) throw new Error('给的歌词和这段音频对不上，请检查歌词文本或 --start / --dur');
    keep = keep.slice(on[0], on[on.length - 1] + 1); notes.push(`给了 ${ref.length} 句歌词，这段音频对应其中第 ${keep[0] + 1}–${keep[keep.length - 1] + 1} 句`);
  }
  const idx = B.map((_, j) => j).filter((j) => keep.includes(B[j].line)), T = timeTokens(A, idx.map((j) => map[j]), idx.map((j) => B[j].line), { t0: 0, t1: heard }), weak = [];
  let lines = keep.map((i) => {
    const w = idx.flatMap((j, k) => (B[j].line === i ? [{ text: B[j].text, start: r3(T[k].start), end: r3(T[k].end), score: map[j].score }] : [])), ok = w.filter((x) => x.score > 0).length;
    if (ok < w.length * 0.4) weak.push(ref[i]);
    return { start: w[0].start, end: w[w.length - 1].end, text: ref[i], words: w.map(({ score, ...x }) => x) };
  });
  const late = lines.filter((l) => l.start >= heard - 0.05); if (late.length) { notes.push(`片段里没有听到：${late.map((l) => l.text).join(' / ')}`); lines = lines.filter((l) => !late.includes(l)); }
  if (weak.length) notes.push(`这几句和识别结果差别较大，时间是推算的，请重点复听：${weak.join(' / ')}`);
  const used = idx.map((j) => map[j]);
  return { lines, notes, stats: { total: used.length, exact: used.filter((x) => x.score === 3).length, similar: used.filter((x) => x.score > 0 && x.score < 3).length } };
}
// 最后一句跨过片尾 → 提示语（没有则返回 null）
export function cutoffHint(lines, dur, { heard = Infinity, max = Infinity } = {}) {
  const l = lines.find((x) => x.start < dur - 0.3 && x.end > dur + 0.12); if (!l) return null;
  const more = l.end >= heard - 0.1, to = Math.min(max, Math.ceil((l.end + 0.15) * 10 - 1e-6) / 10);
  return `最后一句「${l.text}」${more ? '至少' : ''}唱到 ${l.end.toFixed(1)}s，当前截取 ${dur}s 会截断，建议改为 --dur ${+to.toFixed(1)}`;
}
export function windowLines(lines, start, dur) { // cut a window of a full song and shift to clip time
  return lines.filter((l) => l.start < start + dur - 0.3 && l.end > start + 0.3).map((l) => {
    const cl = (v) => r3(Math.min(dur, Math.max(0, v - start)));
    const words = l.words.map((w) => ({ text: w.text, start: cl(w.start), end: cl(w.end) }));
    return { start: cl(l.start), end: cl(l.end), text: l.text, ...(l.sub ? { sub: l.sub } : {}), words };
  });
}
export const stamp = (t) => { const c = Math.round(t * 100); return `${String(Math.floor(c / 6000)).padStart(2, '0')}:${String(Math.floor((c % 6000) / 100)).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
export const toLrc = (lines, title = '') => (title ? `[ti:${title}]\n` : '') + lines.map((l) => `[${stamp(l.start)}]${l.text}`).join('\n') + '\n';

// keywords: { '晚风':'#7cf7ff', … } 或 [{ match, color }]
export function keywordColors(words, keywords = {}) {
  const rules = Array.isArray(keywords) ? keywords : Object.entries(keywords).map(([match, color]) => ({ match, color }));
  const full = words.map((c) => c.text).join('').toLowerCase(), cc = new Array(full.length).fill(null);
  for (const { match, color } of rules) for (let i = full.indexOf(match.toLowerCase()); match && i >= 0; i = full.indexOf(match.toLowerCase(), i + match.length)) cc.fill(color, i, i + match.length);
  let cur = 0; return words.map((w) => { const c = cc.slice(cur, cur + w.text.length).find(Boolean) || null; cur += w.text.length; return c; });
}
// 读取歌词供 HUD 使用。lyrics.json（extract_lyrics 产物）已是片段时间；若传整首歌的 .lrc/.yrc/.srt，用 start/dur 截取
export function loadLyrics(file, { start = 0, dur = Infinity, keywords = {} } = {}) {
  let L = parseLyricsFile(file); const warnings = L.warnings || [];
  if (start || Number.isFinite(dur)) L = windowLines(L, start, Number.isFinite(dur) ? dur : 1e6);
  const chk = checkLines(L, dur); warnings.push(...chk.errors, ...chk.warnings); warnings.forEach((w) => console.log('⚠ 歌词表：' + w));
  return Object.assign(prepLines(L, keywords), { errors: chk.errors, warnings });
}
export const prepLines = (lines, keywords = {}) => lines.map((l) => { const words = l.words?.length ? l.words : spread(l.text, l.start, l.end); return { ...l, words, colors: keywordColors(words, keywords) }; });
