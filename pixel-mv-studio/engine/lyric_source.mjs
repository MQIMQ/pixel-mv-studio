// lyric_source.mjs — 自动找歌词：内嵌歌词标签（离线） → LRCLIB 公开歌词接口（只发送歌名 / 歌手，绝不上传音频）
//   这里只负责「找文字」和「判断是不是同一首歌」；时间轴一律由本地识别 + alignLyrics 对齐真实音频得到
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import tls from 'node:tls';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './encoder.mjs';
import { alignLyrics, parsePlainLyrics, decodeText } from './lyrics.mjs';

export const USER_AGENT = 'pixel-mv-studio/1.2.0';
export const GATE = { adopt: 0.7, maybe: 0.55, exact: 0.5, minTokens: 10, minTokensPer15s: 10, maxLineSec: 8 };
const API = 'https://lrclib.net/api/search', TIMEOUT = 7000;

// ---------------------------------------------------------------- 简繁转换（opencc-js，离线字典）
const KANA = /[\u3040-\u30ff]/;
let conv; // undefined = 还没加载，null = 没装 opencc-js
async function converters() {
  if (conv !== undefined) return conv;
  try { const m = await import('opencc-js'), O = m.Converter ? m : m.default; conv = { cn: O.Converter({ from: 'tw', to: 'cn' }), tw: O.Converter({ from: 'cn', to: 'tw' }) }; } catch { conv = null; }
  return conv;
}
export const hasConverter = async () => !!(await converters());
// 日文歌词里的汉字不能转简体，含假名时原样返回
export async function toSimplified(s) { const c = await converters(); return !c || KANA.test(s) ? s : c.cn(s).replace(/妳/g, '你'); }
export async function toTraditional(s) { const c = await converters(); return c && !KANA.test(s) ? c.tw(s) : s; }

// ---------------------------------------------------------------- 内嵌标签
function parseFfmeta(txt) { // ffmpeg -f ffmetadata：= ; # \ 和换行用反斜杠转义
  const tags = {}, un = (s) => s.replace(/\\([\s\S])/g, '$1');
  for (const m of txt.replace(/\r\n/g, '\n').matchAll(/^((?:\\[\s\S]|[^\\=\n;#[])(?:\\[\s\S]|[^\\=\n])*)=((?:\\[\s\S]|[^\\\n])*)$/gm)) tags[un(m[1])] ??= un(m[2]);
  return tags;
}
function readTags(file) { // 优先 ffprobe；没有 ffprobe（npm 内置 FFmpeg 不带）就用 ffmpeg 导出元数据
  const ff = findFfmpeg(), probe = path.join(path.dirname(ff), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'), opt = { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26, timeout: 15000 };
  if (path.isAbsolute(ff) && fs.existsSync(probe)) {
    const r = spawnSync(probe, ['-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', file], opt);
    if (r.status === 0) try { const j = JSON.parse(r.stdout); return Object.assign({}, ...(j.streams || []).map((s) => s.tags || {}), j.format?.tags || {}); } catch { /* fall through */ }
  }
  const dump = (args) => { const r = spawnSync(ff, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', file, ...args, '-f', 'ffmetadata', '-'], opt); return r.status === 0 ? parseFfmeta(r.stdout) : {}; };
  return { ...dump(['-map', '0:a:0', '-c', 'copy']), ...dump([]) };
}
// ID3v2 SYLT（带时间的歌词帧）ffprobe 不解析，这里直接读
function readSylt(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const h = Buffer.alloc(10); if (fs.readSync(fd, h, 0, 10, 0) < 10 || h.toString('latin1', 0, 3) !== 'ID3' || h[3] < 3) return null;
    const sync = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3], size = Math.min(sync(h, 6), 1 << 26); let b = Buffer.alloc(size); b = b.subarray(0, fs.readSync(fd, b, 0, size, 10));
    if (h[5] & 0x80 && h[3] === 3) b = Buffer.from(b.toString('latin1').replace(/\xff\x00/g, '\xff'), 'latin1');
    let p = h[5] & 0x40 ? (h[3] === 4 ? sync(b, 0) : b.readUInt32BE(0) + 4) : 0;
    for (; p + 10 <= b.length && b[p];) {
      const id = b.toString('latin1', p, p + 4), n = h[3] === 4 ? sync(b, p + 4) : b.readUInt32BE(p + 4), d = b.subarray(p + 10, p + 10 + n); p += 10 + n;
      if (id !== 'SYLT' || d.length < 8 || d[4] !== 2 || d[5] > 2) continue;         // 只认毫秒时间戳的歌词内容
      const wide = d[0] === 1 || d[0] === 2; let be = d[0] === 2, q = 6;
      const str = () => {
        let e = q; if (wide) while (e + 1 < d.length && (d[e] || d[e + 1])) e += 2; else while (e < d.length && d[e]) e++;
        let x = Buffer.from(d.subarray(q, e)); q = e + (wide ? 2 : 1);
        if (wide) { if (x[0] === 0xff && x[1] === 0xfe) { be = false; x = x.subarray(2); } else if (x[0] === 0xfe && x[1] === 0xff) { be = true; x = x.subarray(2); } if (be) x.swap16(); return x.toString('utf16le'); }
        return d[0] === 3 ? x.toString('utf8') : decodeText(x);
      };
      str(); let out = ''; // descriptor
      while (q < d.length) { const t = str(); if (q + 4 > d.length) break; const ms = d.readUInt32BE(q); q += 4; if (!t.trim() && !/\n/.test(t)) continue; const nl = /^[\r\n]/.test(t) || !out || t.trim().length > 1; out += `${nl ? `\n[${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}]` : ''}${t.replace(/[\r\n]+/g, '')}`; }
      if (out.trim()) return out.trim();
    }
  } catch { /* damaged tag: ignore */ } finally { fs.closeSync(fd); }
  return null;
}
// → { title, artist, lyrics: { text, tag } | null }
export function readEmbedded(file) {
  const tags = readTags(file), low = Object.entries(tags).map(([k, v]) => [k, k.toLowerCase(), String(v)]), one = (k) => low.find((x) => x[1] === k)?.[2].trim() || '';
  const cands = low.filter(([, k]) => /^(lyrics|unsyncedlyrics|unsynced lyrics|syncedlyrics|uslt|sylt|©lyr)([-_:].*)?$/.test(k)).map(([k, , v]) => ({ tag: k, text: v }));
  const sylt = readSylt(file); if (sylt) cands.push({ tag: 'SYLT', text: sylt });
  const good = cands.map((c) => ({ ...c, n: parsePlainLyrics(c.text).length })).filter((c) => c.n >= 2).sort((a, b) => b.n - a.n)[0];
  return { title: one('title'), artist: one('artist') || one('album_artist'), lyrics: good ? { tag: good.tag, text: good.text } : null };
}

// ---------------------------------------------------------------- 歌名是否可靠：不可靠就不联网
const JUNK = /^(?:(?:video|vid|img|image|mov|mvi|dsc|pxl|audio|music|record(?:ing)?|rec|screen(?:shot|[ _-]?recording)?|wx_camera|mmexport|download|untitled|output|input|clip|final|test|temp|tmp|new|track|song|share|douyin|tiktok|capcut|export|视频|音频|录音|录屏|屏幕录制|未命名|新建|素材|成片|下载|抖音|剪映|导出|歌曲|音乐)[\s_\-.()（）]*)+[\da-f\s_\-.()（）:：]*$/i;
export const cleanTitle = (s) => String(s || '').replace(/[《》「」『』"“”]/g, ' ').replace(/[（(【[][^）)】\]]*(?:官方|official|mv|lyrics?|audio|video|live|现场|伴奏|无损|高清|hq|flac|mp3|1k|4k)[^）)】\]]*[）)】\]]/gi, ' ').replace(/\s+/g, ' ').trim();
export function isRealTitle(s, { explicit = false } = {}) {
  const t = cleanTitle(s); if (!/\p{L}|\p{N}/u.test(t) || JUNK.test(t)) return false;
  return explicit || (!/^[\d\s_\-.:]+$/.test(t) && !/^[0-9a-f]{8}[0-9a-f-]*$/i.test(t) && !/\d{6,}/.test(t) && t.length <= 60);
}
// 用户写的 --title → 内嵌标题标签 → 音频文件名（视频文件名常含私人信息，不拿去查询）
export function songIdentity({ title, artist, embedded = {}, file = '' }) {
  if (title) return isRealTitle(title, { explicit: true }) ? { title: cleanTitle(title), artist: cleanTitle(artist), from: '--title' } : null;
  if (!/\.(mp3|m4a|flac|wav|ogg|opus|aac|wma|ape|aiff?)$/i.test(file)) return null;
  if (isRealTitle(embedded.title)) return { title: cleanTitle(embedded.title), artist: cleanTitle(artist || embedded.artist), from: '音频标签' };
  const base = path.basename(file, path.extname(file)); if (!isRealTitle(base)) return null;
  const parts = cleanTitle(base).split(/\s+[-–—]\s+/); // 「歌手 - 歌名」
  return parts.length === 2 ? { title: parts[1], artist: cleanTitle(artist) || parts[0], from: '文件名' } : { title: parts.join(' '), artist: cleanTitle(artist), from: '文件名' };
}

// ---------------------------------------------------------------- LRCLIB
function proxyFor(host) {
  const e = process.env, no = (e.NO_PROXY || e.no_proxy || '').split(',').map((s) => s.trim().replace(/^\*?\./, '')).filter(Boolean); if (no.some((n) => n === '*' || host === n || host.endsWith('.' + n))) return null;
  for (const v of [e.HTTPS_PROXY, e.https_proxy, e.HTTP_PROXY, e.http_proxy, e.ALL_PROXY, e.all_proxy]) { if (!v) continue; try { const u = new URL(/^\w+:\/\//.test(v) ? v : 'http://' + v); if (u.protocol === 'http:') return u; } catch { /* ignore bad value */ } }
  return null;
}
function getJson(url, proxy) { // Node 18+ 都能用的 HTTPS GET；proxy 走 CONNECT 隧道
  const u = new URL(url), headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
  return new Promise((resolve, reject) => {
    const open = new Set(), timer = setTimeout(() => end(new Error(`超过 ${TIMEOUT / 1000} 秒没有响应`)), TIMEOUT); let over = false;
    const end = (err, val) => { if (over) return; over = true; clearTimeout(timer); open.forEach((r) => r.destroy()); err ? reject(err) : resolve(val); };
    const track = (r) => { open.add(r); r.on('error', (e) => end(new Error(e.code || e.message))); return r; };
    const send = (extra = {}) => track(https.get({ host: u.hostname, path: u.pathname + u.search, headers, ...extra }, (res) => {
      const parts = []; res.on('data', (d) => parts.push(d)); res.on('error', (e) => end(e));
      res.on('end', () => { if (res.statusCode !== 200) return end(new Error(`HTTP ${res.statusCode}`)); try { end(null, JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { end(new Error('返回内容不是 JSON')); } });
    }));
    if (!proxy) return void send();
    const auth = proxy.username ? { 'Proxy-Authorization': 'Basic ' + Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64') } : {};
    track(http.request({ host: proxy.hostname.replace(/^\[|\]$/g, ''), port: proxy.port || 80, method: 'CONNECT', path: `${u.hostname}:443`, headers: { Host: `${u.hostname}:443`, ...auth }, agent: false }))
      .on('connect', (res, socket) => { if (res.statusCode !== 200) { socket.destroy(); return end(new Error(`代理返回 ${res.statusCode}`)); } const t = track(tls.connect({ socket, servername: u.hostname })); send({ agent: false, createConnection: () => t }); }).end();
  });
}
let route; // 记住这次运行里能走通的线路，避免每次查询都先撞一遍坏代理
async function search(params) {
  const url = `${API}?${new URLSearchParams(params)}`, proxy = proxyFor('lrclib.net'), ways = route !== undefined ? [route] : proxy ? [proxy, null] : [null], errs = [];
  for (const w of ways) try { const j = await getJson(url, w); route = w; return Array.isArray(j) ? j : []; } catch (e) { errs.push(`${w ? '代理' : '直连'} ${e.message}`); }
  throw new Error(errs.join('；'));
}
// 「歌名 + 歌手」→「繁体歌名 + 歌手」→「仅歌名」
export async function lrclibQueries({ title, artist }) {
  const tw = await toTraditional(title), twA = artist ? await toTraditional(artist) : '', Q = [];
  if (artist) Q.push(`${title} ${artist}`, `${tw} ${twA}`);
  Q.push(title); if (!artist) Q.push(tw);
  return [...new Set(Q)];
}
export async function lrclibSearch(q) {
  const seen = new Set(), out = [];
  for (const r of await search({ q })) {
    if (r.instrumental) continue;
    for (const raw of [r.plainLyrics, r.syncedLyrics]) { // 有些条目两份文字不一样，都拿来比；syncedLyrics 只取文字
      const lines = parsePlainLyrics(await toSimplified(String(raw || ''))), title = await toSimplified(String(r.trackName || '')), key = lines.join('').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(); if (lines.length < 2 || seen.has(key)) continue; seen.add(key);
      out.push({ source: 'lrclib', id: r.id, title, artist: await toSimplified(String(r.artistName || '')), lines: lines.filter((l, i) => !(i < 2 && / [-–—] /.test(l) && l.startsWith(title))) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- 闸门 1：和识别结果比对，防止同名错歌
// hitRate = 命中字数 / 识别字数；purity = 命中字数 / 选中歌词字数（同分时选更干净的）
export async function rateCandidates(asrLines, cands, { dur, heard = dur } = {}) {
  const asr = []; for (const l of asrLines) { const words = []; for (const w of l.words) words.push({ ...w, text: await toSimplified(w.text) }); asr.push({ ...l, words }); }
  const tokens = asr.flatMap((l) => l.words).filter((w) => w.text.trim()).length, out = [];
  for (const c of cands) try { const r = alignLyrics(asr, c.lines, { dur, heard }), hits = r.stats.exact + r.stats.similar; out.push({ ...c, r, tokens, hitRate: hits / tokens, exactRate: r.stats.exact / tokens, purity: hits / r.stats.total }); } catch { out.push({ ...c, r: null, tokens, hitRate: 0, exactRate: 0, purity: 0 }); }
  return out.sort((a, b) => b.hitRate - a.hitRate || b.purity - a.purity);
}
// 识别字数太少、或多半只是「音近」时，别的歌也可能碰巧过 70%，这两种情况只当候选，不自动采用
export const verdict = (c) => (!c?.r || c.hitRate < GATE.maybe ? 'reject' : c.hitRate < GATE.adopt || c.tokens < GATE.minTokens || c.exactRate < GATE.exact ? 'maybe' : 'adopt');
export const pct = (v) => `${Math.floor(v * 100 + 1e-9)}%`;

// ---------------------------------------------------------------- 闸门 2：识别漏听 / 单句被拉得过长
export function reviewAlerts(asrLines, lines, dur) {
  const out = [], n = asrLines ? asrLines.flatMap((l) => l.words).filter((w) => w.text.trim() && w.start < dur).length : null, need = Math.min(30, Math.ceil((dur / 15) * GATE.minTokensPer15s));
  if (n !== null && n < need) out.push(`${dur} 秒音频只识别出 ${n} 个字，很可能漏听了人声`);
  for (const l of lines) if (l.end - l.start > GATE.maxLineSec) out.push(`「${l.text}」被拉长到 ${(l.end - l.start).toFixed(1)} 秒（${l.start.toFixed(1)}–${l.end.toFixed(1)}s），中间可能漏了歌词`);
  return out;
}
