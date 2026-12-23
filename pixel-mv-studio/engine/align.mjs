// align.mjs — 正确歌词 × 识别结果 的强制对齐（字形 / 拼音相似度的编辑距离，纯本地计算）
//   alignTokens：给每个正确的字找到「它对应识别结果里的第几个字」
//   timeTokens ：把对应关系换算成每个字的起止时间；没对上的字在左右锚点之间插值
import { pinyinOf } from './pinyin.js';

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const INIT = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(.*)$/;
const NEAR = { zh: 'z', ch: 'c', sh: 's', l: 'n', r: 'n', f: 'h' };                      // 唱歌时最容易混淆的声母
const near = (i) => NEAR[i] || i || '', nasal = (f) => f.replace(/ng$/, 'n');
function lev(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
// 3 = 同字，2.4 = 同音，0.5–1.6 = 近音，-0.6 = 不像
export function similarity(a, b) {
  a = norm(a); b = norm(b); if (!a || !b) return -0.6; if (a === b) return 3;
  const pa = pinyinOf(a), pb = pinyinOf(b);
  if (pa && pb) {
    if (pa === pb) return 2.4;
    const [, i1, f1] = pa.match(INIT), [, i2, f2] = pb.match(INIT), sameF = nasal(f1) === nasal(f2);
    return sameF && near(i1) === near(i2) ? 1.6 : sameF ? 0.7 : near(i1) === near(i2) ? 0.5 : -0.6;
  }
  const x = pa || a, y = pb || b, r = 1 - lev(x, y) / Math.max(x.length, y.length);
  return r >= 0.5 ? (pa || pb ? 0.7 : 2.4 * r) : -0.6;
}
// A = 识别出的字，B = 正确的字 → 每个 B 对应的 A 下标与相似度。
// 识别结果首尾多出来的内容不扣分；window = true 时正确歌词首尾也可以多出来（用户给了整首歌的歌词）
export function alignTokens(A, B, { window = false } = {}) {
  const n = A.length, m = B.length, SA = -0.7, SB = -0.9, D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), from = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (!i && !j) continue;
    let best = -Infinity, f = 0;
    if (i && j) { best = D[i - 1][j - 1] + similarity(A[i - 1], B[j - 1]); f = 1; }
    if (i) { const v = D[i - 1][j] + (j === 0 || j === m ? 0 : SA); if (v > best) { best = v; f = 2; } }
    if (j) { const v = D[i][j - 1] + (window && (i === 0 || i === n) ? 0 : SB); if (v > best) { best = v; f = 3; } }
    D[i][j] = best; from[i][j] = f;
  }
  const map = B.map(() => ({ a: -1, score: 0 }));
  for (let i = n, j = m; i || j;) { const f = from[i][j]; if (f === 1) { map[j - 1] = { a: i - 1, score: similarity(A[i - 1], B[j - 1]) }; i--; j--; } else if (f === 2) i--; else j--; }
  return map;
}
// A:[{start,end}]，map 来自 alignTokens，line[j] = 第 j 个字属于第几行 → [{ start, end }]，保证不倒序、不重叠
export function timeTokens(A, map, line, { t0 = 0, t1 = Infinity } = {}) {
  const n = map.length, out = map.map((x) => (x.a >= 0 ? { start: A[x.a].start, end: Math.max(A[x.a].start, A[x.a].end) } : null));
  const durs = A.map((w) => w.end - w.start).filter((d) => d > 0.03).sort((a, b) => a - b), rate = Math.min(0.4, Math.max(0.12, durs[durs.length >> 1] || 0.25));
  // 识别结果里多出来的字：并给旁边那个「没认准」的字（例如把 emo 听成了两个汉字）
  for (let j = 0; j + 1 < n; j++) {
    const p = map[j], q = map[j + 1]; if (p.a < 0 || q.a < 0 || q.a - p.a < 2) continue;
    if (p.score < 2 && A[p.a + 1].start - out[j].end < 0.35) out[j].end = Math.max(out[j].end, A[q.a - 1].end);
    else if (q.score < 2 && out[j + 1].start - A[q.a - 1].end < 0.35) out[j + 1].start = Math.min(out[j + 1].start, A[p.a + 1].start);
  }
  const fill = (a, b, s, e) => { for (let k = a; k < b; k++) out[k] = { start: s + ((e - s) * (k - a)) / (b - a), end: s + ((e - s) * (k - a + 1)) / (b - a) }; };
  for (let q = 0; q < n;) {
    if (out[q]) { q++; continue; }
    let e = q; while (e < n && !out[e]) e++;
    const c = e - q, P = out[q - 1], N = out[e], want = c * rate;
    if (!P && !N) fill(q, e, t0, Number.isFinite(t1) ? t1 : t0 + want);
    else if (!N) fill(q, e, P.end, P.end + want);
    else if (!P) { if (N.start - t0 >= c * 0.1) fill(q, e, Math.max(t0, N.start - want), N.start); else fill(q, e + 1, t0, N.end); }
    else {
      const room = N.start - P.end, own = line[q] === line[q - 1];
      if (room >= c * 0.1) { const w = Math.min(room, want); if (line[e - 1] === line[e] && !own) fill(q, e, N.start - w, N.start); else fill(q, e, P.end, P.end + w); }
      else if (own) fill(q - 1, e, P.start, Math.max(P.end, N.start)); else fill(q, e + 1, Math.min(P.end, N.start), N.end);
    }
    q = e;
  }
  let t = t0; for (const w of out) { w.start = Math.max(t, w.start); w.end = Math.max(w.start, w.end); t = w.end; }
  return out;
}
