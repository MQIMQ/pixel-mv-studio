#!/usr/bin/env node
// smoke_test.mjs — 端到端自检：引擎单元检查 → 角色 / 场景设定图 → 真实建项目跑 lint / phases / keyframes / full。  node smoke_test.mjs [--out 目录]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as E from '../engine/index.js';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { timelineFor, keyframes, warnings, COVER } from '../template/scenes.js';
import { indoor, cloudSea, seaside, rooftop } from '../template/world.js';
import { LINES, BEATS } from '../template/song.js';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), i = process.argv.indexOf('--out'), OUT = path.resolve(i > 0 ? process.argv[i + 1] : path.join(SKILL, '_smoke')); fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const step = async (name, fn) => { const t = Date.now(); try { const r = await fn(); console.log(`PASS  ${name}  (${((Date.now() - t) / 1000).toFixed(1)}s)${r ? '  ' + r : ''}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.stack}`); } };
const assert = (c, m) => { if (!c) throw new Error(m); }, throws = (fn, re) => { try { fn(); } catch (e) { return re.test(e.message); } return false; };
const node = (args, opt = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, ...opt });

// ------------------------------------------------------------------ 设定图
await step('角色设定图（含新道具 / 动作 / 贴纸）', async () => {
  const W = 560, H = 580, fb = new E.FB(W, H), p = new E.Painter(fb), txt = []; E.fillDitherSky(fb, E.SKIES.plazaDusk); let y = 78;
  for (const preset of Object.keys(E.PALETTES)) {
    txt.push([8, y - 66, `preset: ${preset}`]); let x = 32;
    for (const f of [E.pixelBoy, E.pixelGirl]) for (const o of [{ pose: 'front' }, { pose: 'right', expr: 'calm' }, { pose: 'left', expr: 'happy' }, { pose: 'back' }, { pose: 'walk', walk: 1 }]) { p.sprite(f({ preset, ...o }), x, y); x += 54; } y += 76;
  }
  const row = [['cheerArms', { expr: 'cheer', pose: 'cheerArms' }], ['wave', { pose: 'wave', expr: 'happy' }], ['milkTea', { pose: 'holdItem', item: 'milkTea' }], ['umbrella', { item: 'umbrella', expr: 'sad' }], ['guitar', { item: 'guitar', expr: 'happy' }], ['sit', { pose: 'sit', dir: 'right' }], ['shy', { pose: 'sit', dir: 'front', expr: 'shy' }], ['teary', { expr: 'teary' }], ['tearySmile', { expr: 'tearySmile', item: 'star' }], ['surprised', { expr: 'surprised', item: 'phone' }]];
  row.forEach(([n, o], k) => { const x = 32 + k * 54; p.sprite(E.pixelBoy(o), x, y + 14); p.sprite(E.pixelGirl(o), x, y + 86); txt.push([x - 18, y + 92, n]); }); y += 176;
  // v1.1 新增
  const custom = E.Spr.fromRows(['.aa.aa.', 'abaaaba', 'aaaaaaa', '.aaaaa.', '..aaa..', '...a...'], { a: '#4ff2ff', b: '#ffffff' });
  const boy = E.pixelBoy, girl = E.pixelGirl, neu = [['gift', boy({ item: 'gift', expr: 'shy' })], ['bouquet', girl({ item: 'bouquet', expr: 'happy' })], ['mic', girl({ item: 'mic', dir: 'front', expr: 'cheer' })], ['sword', boy({ item: 'sword' })], ['slash', boy({ pose: 'slash', item: 'sword', expr: 'cheer' })], ['run', boy({ pose: 'run', walk: 0 })], ['run', girl({ pose: 'run', walk: 2, expr: 'happy' })], ['Spr 道具', girl({ item: custom })]];
  neu.forEach((q, k) => { const x = 28 + k * 56 + (k > 4 ? 14 : 0); p.sprite(q[1], x, y); txt.push([x - 18, y + 7, q[0]]); });
  p.sprite(boy({ pose: 'holdHands', dir: 'right', expr: 'smile' }), 492, y); p.sprite(girl({ pose: 'holdHands', dir: 'left', expr: 'shy' }), 536, y); txt.push([494, y + 7, 'holdHands']); y += 40;
  [E.dogSprite(), E.dogSprite({ pose: 'walk' }), E.catSprite(), E.catSprite({ pose: 'walk' }), E.pixelMini('boy'), E.pixelMini('girl', { pose: 'wave' }), E.heartSprite(), E.starSprite(), E.noteSprite(), E.sweatSprite(), E.exclaimSprite(), E.sparkleSprite()].forEach((s, k) => p.sprite(s, 24 + k * 27, y + 24 - (k > 5 ? 10 : 0)));
  for (let k = 0; k < 4; k++) p.sprite(E.npcSprite(k), 370 + k * 50, y + 40);
  const s = 3, c = createCanvas(W * s, H * s), big = new Uint8ClampedArray(W * H * s * s * 4), g = c.getContext('2d'); E.upscaleN(fb, big, s, 0); g.putImageData(new ImageData(big, W * s, H * s), 0, 0); await E.registerFonts(); g.font = `bold 20px ${E.FONT.zh}`; g.fillStyle = '#fff6d8'; g.strokeStyle = '#180c2c'; g.lineWidth = 5; for (const [x, yy, t] of txt) { g.strokeText(t, x * s, yy * s + 12); g.fillText(t, x * s, yy * s + 12); }
  fs.writeFileSync(path.join(OUT, 'cast_preview.png'), await c.encode('png')); return path.join(OUT, 'cast_preview.png');
});
await step('场景积木 + p.text + clipRect + hud 固定层', async () => {
  const walk = (S, o) => ({ t: S.t, ...o }), sh = (id, label, draw, more = {}) => ({ id, label, draw, ...more }), Y = (S) => S.F.feet;
  const list = [
    sh('R1', '客厅 indoor', (p, S) => { indoor(p, S); p.sprite(E.pixelGirl(walk(S, { item: 'bouquet', expr: 'happy' })), S.W / 2 - 24, Y(S)); p.sprite(E.pixelBoy(walk(S, { dir: 'left', item: 'gift', expr: 'shy' })), S.W / 2 + 26, Y(S)); }),
    sh('R2', '工作室 studio', (p, S) => { indoor(p, S, { style: 'studio' }); p.sprite(E.pixelBoy(walk(S, { dir: 'front', item: 'mic', expr: 'cheer' })), S.W / 2, Y(S)); }),
    sh('R3', '客厅白天', (p, S) => { indoor(p, S, { night: false }); p.sprite(E.catSprite({ t: S.t }), S.W / 2, Y(S)); }),
    sh('R4', '云海 cloudSea', (p, S) => { cloudSea(p, S); p.sprite(E.pixelBoy(walk(S, { pose: 'holdHands' })), S.W / 2 - 22, Y(S)); p.sprite(E.pixelGirl(walk(S, { pose: 'holdHands', dir: 'left', expr: 'happy' })), S.W / 2 + 22, Y(S)); }),
    sh('R5', 'p.text 拱门随镜头放大', (p, S) => { seaside(p, S, { wheel: false }); const x = S.W / 2, y = S.F.floor; for (const q of [x - 74, x + 66]) p.rect(q, y - 84, 8, 88, '#7a3a68'); p.rect(x - 80, y - 98, 160, 24, '#2a1545'); p.outline(x - 80, y - 98, 160, 24, '#ffd257'); p.text('星光夜市', x, y - 86, { size: 16, color: '#ffe97a', stroke: '#a0305c' }); p.sprite(E.pixelGirl(walk(S, { pose: 'back' })), x, Y(S)); }, { cam: (S) => E.camOn(S.F, S.W / 2, Y(S), 1.3) }),
    sh('R6', 'hud 固定层（不随 1.4× 镜头变形）', (p, S) => { rooftop(p, S); p.sprite(E.pixelBoy(walk(S, { pose: 'slash', item: 'sword' })), S.W / 2 - 20, Y(S)); }, { cam: (S) => E.camOn(S.F, S.W / 2, Y(S), 1.4), hud: (p, S) => { p.rect(8, 26, 84, 9, '#14081c'); p.rect(9, 27, 82, 7, '#5a2038'); p.rect(9, 27, 60, 7, '#ff4d6d'); p.text('HP', 98, 30.5, { size: 9, align: 'left', stroke: '#14081c' }); p.sprite(E.heartSprite(), S.W - 16, 34); } }),
  ].map((s, k) => ({ ...s, start: k, end: k + 1 }));
  const T = E.createTimeline({ shots: list, dur: 6 }), r = await E.lintTimeline({ timeline: T }); assert(!r.errors.length && !r.warnings.length, [...r.errors, ...r.warnings].join('；'));
  return E.renderKeyframeBoard({ title: '场景积木 / 文字 / 固定 HUD', keyframes: T.keyframes.slice(1), buildState: T.buildState, raster: T.raster, out: path.join(OUT, 'scene_preview.png') });
});

// ------------------------------------------------------------------ 引擎单元检查
await step('颜色参数：字符串与 Uint32 等价，写错立即报错', () => {
  const draw = (k) => { const fb = new E.FB(120, 90), p = new E.Painter(fb), c = (h) => (k ? E.C(h) : h); fb.clear(c('#102030')); p.rect(2, 2, 20, 9, c('#ff0000')); p.line(0, 0, 40, 60, c('#00ff00')); p.ell(60, 30, 9, 6, c('#0000ff')); p.poly([[70, 5], [90, 5], [80, 25]], c('#ffff00')); p.px(100, 10, c('#ffffff')); p.outline(95, 20, 12, 9, c('#ff00ff')); E.glow(fb, 30, 60, 14, c('#ffcc88')); E.glowW(p, 60, 60, 14, c('#88ccff')); E.drawCloud(p, 90, 60, 14, 6, c('#ffffff'), c('#8899aa'), c('#ffeedd')); E.drawFluffyCloud(p, 30, 75, 0.4, c('#ffffff'), c('#8899aa'), c('#ffeedd')); E.drawBrickWall(p, 0, 80, 60, 10, c('#aa4433'), c('#993322'), c('#ddaa88')); E.reflectSprite(p, E.heartSprite(), 80, 70, { tint: c('#1c3060') }); return Buffer.from(fb.u32.buffer).toString('base64'); };
  assert(draw(true) === draw(false), '两种写法结果不一致'); assert(throws(() => E.C('red'), /#rrggbb/), "C('red') 应报错"); assert(throws(() => new E.Painter(new E.FB(4, 4)).rect(0, 0, 2, 2, undefined), /颜色/), 'undefined 应报错');
});
await step('clipRect / drawStars 边界 / macroHand 配色', () => {
  const fb = new E.FB(200, 200), p = new E.Painter(fb), W = E.C('#ffffff'), box = (test) => { let n = 0; for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) if (fb.get(x, y) && !test(x, y)) n++; return n; };
  p.save(); p.transform([2, 0, 0, 2, 10, 10]); p.clipRect(5, 5, 20, 10, (q) => q.rect(-50, -50, 300, 300, W)); p.restore(); assert(box((x, y) => x >= 20 && x < 60 && y >= 20 && y < 40) === 0 && fb.get(59, 39) === W, 'clipRect 缩放后越界'); assert(p.clip === null, 'clip 未恢复');
  fb.u32.fill(0); p.save(); p.transform([2, 0, 0, 2, 0, 0]); let inner = 0; E.macroPhone(p, 50, 50, 40, 60, (q, w, h) => { q.rect(0, 0, w, h, '#00ff00'); }); p.restore(); for (const c of fb.u32) if (c === E.C('#00ff00')) inner++; assert(inner === 32 * 44 * 4, `macroPhone 放大 2× 后屏幕应铺满：${inner}`);
  fb.u32.fill(0); E.drawStars(p, 1, 200, 0, 200, { x0: 60, x1: 120 }); assert(box((x) => x >= 58 && x <= 121) === 0, 'drawStars 越界');
  fb.u32.fill(0); E.macroHand(p, 120, 100, { who: 'boy', preset: 'campus', outfit: 'hoodie', palette: { skin: '#8a5a3c', top: '#12ab34' } }); const has = (h) => fb.u32.includes(E.C(h)); assert(has('#8a5a3c') && has('#12ab34'), 'macroHand 应使用自定义 skin 与 outfit');
});
await step('转场门控：HUD 皮肤 / 顶栏 / 固定层过半才切换，横幅与标题不抢跑', async () => {
  const log = [], mk = (extra) => E.createTimeline({ dur: 2, transDur: 0.4, shots: [{ id: 'A', start: 0, end: 1, label: 'a', skin: 'rain', hudRight: 'AAA', draw: (p, S) => p.rect(0, 0, S.W, S.H, '#224466'), hud: () => log.push('A') }, { id: 'B', start: 1, end: 2, label: 'b', trans: 'slash', skin: 'crimson', hudRight: 'BBB', draw: (p, S) => p.rect(0, 0, S.W, S.H, '#664422'), hud: () => log.push('B'), overlay: () => extra }] });
  const st = await E.createStage({ scale: 2 }), shot = (T, t) => Buffer.from(E.renderFrame(st, T.buildState(t), T.raster, []).getContext('2d').getImageData(0, 0, st.OW, st.OH).data), plain = mk({}), rich = mk({ itemGet: { text: '道具' }, titles: [{ text: '标题' }] });
  shot(plain, 1.1); shot(plain, 1.3); assert(log.join('') === 'AB', `hud 层顺序 ${log}`);
  const dlg = (b) => { const D = st.F.dialog, o = ((D.y + 8) * 2 * st.OW + (D.x + 1) * 2) * 4; return b.subarray(o, o + 3).toString('hex'); }, old = dlg(shot(plain, 0.5)), neu = dlg(shot(plain, 1.7)); shot(plain, 1.7);
  const early = dlg(shot(plain, 1.1)), late = dlg(shot(plain, 1.3)); assert(E.SKINS.rain && early === old && late === neu, `皮肤抢跑 ${old} ${early} ${late} ${neu}`);
  for (const t of [1.05, 1.2]) assert(shot(plain, t).equals(shot(rich, t)), `${t}s 横幅 / 标题抢跑`); assert(!shot(plain, 1.6).equals(shot(rich, 1.6)), '转场结束后横幅应出现');
});
await step('镜头表静态检查', async () => {
  assert(!warnings.length, warnings.join('；')); const d = (p, S) => p.rect(0, 0, S.W, S.H - 60, '#334455'), ok = { label: 'x', draw: d };
  const T = E.createTimeline({ dur: 4, shots: [{ id: 'A', start: 0, end: 2, ...ok }, { id: 'A', start: 2, end: 3, trans: 'dissolve', ...ok }, { id: 'C', start: 3, end: 4, skin: 'gold', trasn: 'slash', ...ok }] }), r = await E.lintTimeline({ timeline: T }), e = r.errors.join('\n'), w = r.warnings.join('\n');
  assert(/dissolve/.test(e) && /gold/.test(e) && /重复/.test(e), '应拦截非法 trans / skin / 重复 id'); assert(/trasn/.test(w) && /没有画满/.test(w) && /y=210/.test(w) && /第 0 帧/.test(w), '应提示未知字段 / 背景未画满 / 空镜：' + w); return `${keyframes.length} 个关键帧`;
});
await step('FFmpeg 来源：不扫描邻居项目，不执行当前目录里的同名程序', () => {
  const tmp = fs.mkdtempSync(path.join(OUT, 'nb-')), exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg', f = path.join(tmp, 'pixel-mv-neighbor', 'tools', exe), cwd = process.cwd(), old = process.env.MV_SCAN_SIBLINGS;
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); fs.writeFileSync(path.join(tmp, exe), 'x'); process.chdir(tmp);
  try { delete process.env.MV_SCAN_SIBLINGS; const a = E.ffmpegCandidates(); process.env.MV_SCAN_SIBLINGS = '1'; const b = E.ffmpegCandidates(); assert(!a.some((x) => x.startsWith(tmp)) && a.every((x) => path.isAbsolute(x) || x === process.env.MV_FFMPEG), a.join(' ')); assert(b.includes(f), '显式开启后应能找到'); return a.map((x) => E.ffmpegSource(x)).join(' → '); }
  finally { process.chdir(cwd); if (old == null) delete process.env.MV_SCAN_SIBLINGS; else process.env.MV_SCAN_SIBLINGS = old; fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ 歌词
await step('歌词解析 LRC / YRC / SRT / 改字', () => {
  const L = E.parseLrc('[ti:x]\n[00:01.00]晚风 hello world\n[00:03.50]第二行'), Y = E.parseYrc('[1000,2000](1000,500,0)晚(1500,500,0)风(2000,1000,0)吹'), S = E.parseSrt('1\n00:00:01,000 --> 00:00:03,000\n晚风\nwind\n');
  assert(L.length === 2 && L[0].words.length === 4 && L[0].start === 1, 'LRC'); assert(Y[0].text === '晚风吹' && Y[0].words[1].start === 1.5, 'YRC'); assert(S[0].text === '晚风' && S[0].sub === 'wind', 'SRT');
  const f = path.join(OUT, '_edit.json'), load = (l) => { fs.writeFileSync(f, JSON.stringify({ lines: l })); const r = E.loadLyrics(f); fs.rmSync(f); return r; };
  assert(load([{ ...Y[0], text: '海风吹' }])[0].words[1].start === 1.5, '等长改字应沿用原逐字时间');
  const W = [...'今晚风吹过'].map((text, k) => ({ text, start: k, end: k + 1 })), a = load([{ start: 0, end: 5, text: '今晚的风吹过', words: W }])[0].words; assert(a.length === 6 && a[0].start === 0 && a[5].end === 5 && a[3].start >= 2 && a[4].start === 3, '多一个字应局部插值：' + JSON.stringify(a));
  const b = load([{ start: 0, end: 2, text: '甲乙', words: [{ text: '甲', start: 5, end: 6 }, { text: '乙', start: 6, end: 7 }] }, { start: 1.5, end: 1.9, text: '唱得太快了吧' }, { start: 1, end: 3, text: '倒序' }]); assert(b[0].words[1].end === 2, 'words 越界应重排'); assert(/作废/.test(b.warnings.join()) && /重叠/.test(b.warnings.join()) && /每秒/.test(b.warnings.join()) && /倒序/.test(b.errors.join()), b.warnings.join('；'));
});
await step('正确歌词强制对齐', () => {
  const asr = (s, t0, d) => { const words = [...s].map((text, k) => ({ text, start: +(t0 + k * d).toFixed(3), end: +(t0 + (k + 1) * d).toFixed(3) })); return { start: words[0].start, end: words.at(-1).end, text: s, words }; };
  const A = [asr('万风把心是吹成', 0, 0.2), asr('灯火你在天太数着星', 1.4, 0.2), asr('星就算城市', 3.6, 0.2)], ref = ['晚风把心事吹成灯火', '你在天台数着星星', '就算城市'];
  const r = E.alignLyrics(A, ref, { dur: 5 }), near = (x, y) => Math.abs(x - y) < 0.05; assert(r.lines.length === 3 && r.lines.every((l, k) => l.text === ref[k]), '分行'); assert(near(r.lines[1].start, 1.8) && near(r.lines[2].start, 3.8), JSON.stringify(r.lines.map((l) => l.start))); assert(r.lines.every((l, k) => !k || l.start >= r.lines[k - 1].end), '重叠');
  const song = ['第一段随便唱点什么吧', '再来一句没有出现的词', ...ref, '后面还有好多好多歌词', '一直唱到最后一句话', '真的真的结束了哦'], w = E.alignLyrics(A, song, { dur: 5 }); assert(w.lines.map((l) => l.text).join() === ref.join(), '整首歌词应只取片段内的句子：' + w.lines.map((l) => l.text)); assert(/3–5/.test(w.notes.join()), w.notes.join());
  assert(/--dur 16\.2/.test(E.cutoffHint([{ start: 13, end: 16.02, text: 'x' }], 15)), '截断提示'); assert(E.cutoffHint([{ start: 13, end: 14.9, text: 'x' }], 15) === null, '未截断不应提示'); return `命中 ${r.stats.exact}+${r.stats.similar}/${r.stats.total}`;
});

await step('自动找歌词（离线检查）：转简体 / 防同名错歌 / 漏听警告 / 歌名判断 / 内嵌标签', async () => {
  assert(await E.toSimplified('妳說愛過這條長街') === '你说爱过这条长街', await E.toSimplified('妳說愛過這條長街')); assert(await E.toSimplified('夢の街') === '夢の街', '含假名的日文不应转换');
  const words = [...'晚风把心事吹成灯火你在天台数着星星'].map((text, k) => ({ text, start: k * 0.5, end: k * 0.5 + 0.5 })), asr = [{ start: 0, end: 8.5, text: '', words }], rate = async (lines) => E.verdict((await E.rateCandidates(asr, [{ lines }], { dur: 15 }))[0]);
  assert(await rate(['晚风把心事吹成灯火', '你在天台数着星星']) === 'adopt', '同一首歌应采用'); assert(await rate(['列车穿过隧道和旧站', '没有人记得昨日票根']) === 'reject', '同名错歌应丢弃');
  assert(/漏听/.test(E.reviewAlerts([{ words: words.slice(0, 4) }], [], 15).join()) && /拉长/.test(E.reviewAlerts(null, [{ text: 'x', start: 0, end: 9 }], 15).join()), '漏听 / 拉长警告');
  assert(!E.isRealTitle('VID_20260101_120000') && E.isRealTitle('晚风') && E.songIdentity({ file: '歌手 - 晚风.mp3' }).title === '晚风' && !E.songIdentity({ file: '我的视频.mp4' }), '歌名判断');
  const wav = path.join(OUT, '_tag.wav'), m4a = path.join(OUT, '_tag.m4a'); E.writeWav(wav, new Float32Array(48000 * 2)); const r = spawnSync(E.findFfmpeg(), ['-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-metadata', 'title=晚风', '-metadata', 'lyrics=晚风把心事吹成灯火\n你在天台数着星星', m4a], { encoding: 'utf8', windowsHide: true }), e = r.status === 0 && E.readEmbedded(m4a); fs.rmSync(wav, { force: true }); fs.rmSync(m4a, { force: true });
  assert(e && e.title === '晚风' && E.parsePlainLyrics(e.lyrics.text).length === 2, '内嵌歌词读取失败 ' + r.stderr);
});

// ------------------------------------------------------------------ 出图与成片
for (const format of ['16:9', '9:16']) await step(`关键帧板 ${format}`, async () => { const T = timelineFor(format), r = await E.lintTimeline({ timeline: T, format, lines: LINES }); assert(!r.errors.length && !r.warnings.length, [...r.errors, ...r.warnings].join('；')); return E.renderKeyframeBoard({ title: `pixel-mv-studio 自检 ${format}`, format, keyframes: keyframes.filter((_, k) => [1, 2, 3, 4, 7].includes(k)), buildState: T.buildState, raster: T.raster, lines: LINES, cover: { ...COVER, buildStateFor: timelineFor }, out: path.join(OUT, `keyframe_board_${format.replace(':', 'x')}.png`) }); });

const proj = path.join(OUT, 'pixel-mv-smoke'), clip = path.join(proj, 'assets', 'clip_audio.wav'), run = (...a) => node([path.join(proj, 'render.mjs'), ...a]), show = (r) => (r.stdout + r.stderr).trim();
await step('新建项目 + 音频提取 / 响度标准化', () => {
  fs.rmSync(proj, { recursive: true, force: true }); const r = node([path.join(SKILL, 'scripts', 'new_project.mjs'), '--slug', 'smoke', '--title', '晚风', '--dir', OUT]); assert(r.status === 0 && /--title "晚风"/.test(r.stdout), show(r)); assert(/PIXEL_MV_SKILL/.test(fs.readFileSync(path.join(proj, 'engine.js'), 'utf8')), 'engine.js 应支持 PIXEL_MV_SKILL');
  const sr = 48000, n = sr * 16, x = new Float32Array(n * 2), notes = [261.6, 329.6, 392, 523.3], wav = path.join(OUT, 'synth.wav');
  for (let k = 0; k < n; k++) { const t = k / sr, b = t % 0.5, v = 0.12 * Math.sin(2 * Math.PI * notes[Math.floor(t * 2) % 4] * t) * Math.exp(-b * 3) + 0.3 * Math.sin(2 * Math.PI * 60 * b) * Math.exp(-b * 18); x[2 * k] = x[2 * k + 1] = v; }
  E.writeWav(wav, x); const a = E.extractClip({ input: wav, start: 0.5, dur: 15, out: clip }), m = E.probeMedia(clip), beats = E.detectBeats(clip); fs.rmSync(wav); assert(Math.abs(m.duration - 15) < 0.02, `片段时长 ${m.duration}`); assert(a.result.TP <= -0.9, `真峰值 ${a.result.TP}`); assert(beats.length >= 20, '鼓点检测失败');
  fs.writeFileSync(path.join(proj, 'assets', 'lyrics.json'), JSON.stringify({ title: '晚风', clip: { start: 0, dur: 15 }, beats, lines: LINES.map(({ colors, ...l }) => l) })); return `${a.source.I} → ${a.result.I} LUFS，峰值 ${a.result.TP} dBTP`;
});
await step('render.mjs lint 通过；非法 trans 被 lint / keyframes 拦截（非 0 退出）', () => {
  const ok = run('lint'); assert(ok.status === 0 && /检查通过/.test(ok.stdout) && !ok.stderr, show(ok)); const f = path.join(proj, 'scenes.js'), src = fs.readFileSync(f, 'utf8');
  try { fs.writeFileSync(f, src.replace("trans: 'whip'", "trans: 'dissolve'")); for (const c of ['lint', 'keyframes', 'full']) { const r = run(c); assert(r.status !== 0 && /'dissolve'/.test(r.stderr), `${c}: ${r.status} ${show(r)}`); } assert(!fs.existsSync(path.join(proj, 'qa')) && !fs.existsSync(path.join(proj, 'output')), '出错时不应产出文件'); } finally { fs.writeFileSync(f, src); }
});
await step('align_lyrics.mjs 事后对齐 + 同步 lrc', () => {
  const d = path.join(OUT, '_align'); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'lyrics.json'), t = path.join(d, 'ref.txt'); fs.writeFileSync(f, JSON.stringify({ title: 't', clip: { dur: 15 }, lines: [{ start: 1, end: 3, text: '万风把心事' }, { start: 3, end: 5, text: '吹成灯火' }] })); fs.writeFileSync(t, '晚风把心事吹成灯火\n');
  const r = node([path.join(SKILL, 'scripts', 'align_lyrics.mjs'), '--lyrics', f, '--text', t]), j = JSON.parse(fs.readFileSync(f, 'utf8')), lrc = fs.readFileSync(path.join(d, 'lyrics.lrc'), 'utf8'), raw = fs.existsSync(path.join(d, 'lyrics.raw.json')); fs.rmSync(d, { recursive: true }); assert(r.status === 0 && j.lines.length === 1 && j.lines[0].end === 5 && lrc.includes('[00:01.00]晚风把心事吹成灯火') && raw, show(r));
});
const grab = (from, to) => fs.copyFileSync(path.join(proj, from), path.join(OUT, to));
await step('render.mjs phases（多相位 + 转场中点）', () => { const r = run('phases'); assert(r.status === 0, show(r)); grab('qa/qa_phases.png', 'qa_phases.png'); return path.join(OUT, 'qa_phases.png'); });
await step('render.mjs keyframes（末格 3:4 封面预览）', () => { const r = run('keyframes'); assert(r.status === 0, show(r)); grab('qa/keyframe_board.png', 'keyframe_board.png'); return path.join(OUT, 'keyframe_board.png'); });
await step('render.mjs cover', () => { const r = run('cover'); assert(r.status === 0, show(r)); grab('output/smoke_cover_3x4.png', 'cover_3x4.png'); });
for (const [args, name] of [[['full'], 'smoke_pixel_mv.mp4'], [['full', '--preset', 'share'], 'smoke_pixel_mv_share.mp4']]) await step(`render.mjs ${args.join(' ')}`, () => {
  const r = run(...args); assert(r.status === 0 && /QC 通过/.test(r.stdout), show(r)); grab(`output/${name}`, name); grab('qa/contact_sheet.png', 'contact_sheet.png'); const pr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,pix_fmt,nb_frames', '-of', 'csv=p=0', path.join(OUT, name)], { encoding: 'utf8' });
  return `${r.stdout.match(/渲染完成.*/)[0]}` + (pr.status === 0 ? `  ffprobe: ${pr.stdout.trim().replace(/\r?\n/g, ' | ')}` : '');
});
fs.rmSync(proj, { recursive: true, force: true }); console.log(`\n${bad ? `结果：${bad} 项 FAIL` : '结果：全部 PASS'}\n输出目录：${OUT}`); process.exit(bad ? 1 : 0);
