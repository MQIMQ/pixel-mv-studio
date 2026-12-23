// timeline.js — 声明式镜头表 → buildState / raster / keyframes，场景代码无需碰缓冲区或转场细节
//
//   shot = { id, start, end, label, draw:(p, S) => {…},           // 必填：把场景画进原生像素层
//            cam:(S) => camOn(S.F, 180, S.F.feet, 1.2),           // 可选：摄影机，默认整幅 1.0×
//            trans:'slash'|'sweep'|'whip'|'whipV'|'iris',          // 可选：进入本镜头的转场（默认硬切）
//            skin:'classic'|'rain'|'crimson'|'neon', hudLeft:'★ LV 1', hudRight:'STAGE 1',
//            hud:(p, S) => {…},                                    // 可选：固定屏幕像素层（血条 / 道具图标），不随摄影机缩放
//            overlay:(S) => ({ bubbles:[…], signs:[…], itemGet:{…}, titles:[…], hudLeft, hudRight }) }   // 可选
//   S 内可用：t 全片秒 · lt 镜头内秒 · u 镜头进度 0–1 · F/W/H 画幅 · beats · pulse（当前鼓点强度 0–1）
import { clamp, pulse, getFormat } from './core.js';
import { TRANSITIONS } from './camera.js';
import { SKINS } from './hud.js';

export const SHOT_FIELDS = ['id', 'start', 'end', 'label', 'draw', 'cam', 'trans', 'skin', 'hudLeft', 'hudRight', 'hud', 'overlay'];
export const OVERLAY_FIELDS = ['bubbles', 'signs', 'itemGet', 'titles', 'hudLeft', 'hudRight', 'skin', 'cam', 'topHud', 'dialog', 'credit', 'vignette', 'progress'];

export function createTimeline({ shots, dur, format = '4:3', hudLeft, hudRight = '', skin = 'classic', credit = '', beats = [], transDur = 0.34 }) {
  const F = getFormat(format), idx = (t) => { let i = shots.findIndex((s) => t < s.end - 1e-6); return i < 0 ? shots.length - 1 : i; };
  const stateOf = (i, t) => {
    const s = shots[i], lt = t - s.start;
    const S = { t, lt, u: clamp(lt / (s.end - s.start)), i, shot: s, F, W: F.W, H: F.H, beats, pulse: pulse(t, beats, 7), progress: t / dur, hudLeft: s.hudLeft ?? hudLeft, hudRight: s.hudRight ?? hudRight, skin: s.skin || skin, credit };
    if (s.cam) S.cam = s.cam(S);
    return S;
  };
  const buildState = (t) => {
    const full = (j) => { const S = stateOf(j, t); return shots[j].overlay ? Object.assign(S, shots[j].overlay(S)) : S; }, i = idx(t), S = full(i), s = shots[i];
    if (s.trans && i > 0 && S.lt < transDur) S.transition = { kind: s.trans, k: (S.lt + 1 / 48) / transDur, from: full(i - 1) };
    return S;
  };
  const raster = (p, S) => S.shot.draw(p, S);
  // 默认关键帧 = 每个镜头 60% 处，外加第 0 帧
  const keyframes = [{ id: 'KF00', t: 0, label: `第 0 帧 · ${shots[0].label}` }, ...shots.map((s, i) => ({ id: `KF${String(i + 1).padStart(2, '0')}`, t: +(s.start + (s.end - s.start) * 0.6).toFixed(2), label: s.label }))];
  const { errors, warnings } = lintShots(shots, dur, { skin });
  // warnings 含全部问题（兼容旧项目的 render.mjs）；errors 是其中必须修好才能渲染的部分
  return { buildState, raster, keyframes, shots, dur, transDur, format, errors, warnings: [...errors, ...warnings] };
}
// 每个镜头避开转场区间后的「稳态中点」；有转场的镜头另给转场中点
export const steadyMid = (s, transDur = 0.34, i = 1) => { const a = s.start + (s.trans && i > 0 ? transDur : 0); return a < s.end ? (a + s.end) / 2 : (s.start + s.end) / 2; };
export const transMid = (s, transDur = 0.34) => s.start + Math.min(transDur, s.end - s.start) / 2;

// 镜头表静态检查 → { errors, warnings }。errors：转场 / 皮肤写错、id 重复、时间无效、缺 draw；warnings：节奏与连续性
export function lintShots(shots, dur, { skin = 'classic' } = {}) {
  const errors = [], w = [], need = Math.ceil(dur / 2.5), seen = new Set(), list = (o) => Object.keys(o).join(' / ');
  if (!SKINS[skin]) errors.push(`默认 skin 不支持 '${skin}'，可选：${list(SKINS)}`);
  if (Math.abs(shots[0].start) > 1e-6) w.push('第一个镜头必须从 0 秒开始');
  shots.forEach((s, i) => {
    const id = s.id || `第 ${i + 1} 个镜头`;
    if (!s.id) w.push(`${id} 缺少 id`); else if (seen.has(s.id)) errors.push(`${id} 的 id 重复`); seen.add(s.id);
    if (typeof s.draw !== 'function') errors.push(`${id} 缺少 draw(p, S)`);
    for (const k of ['cam', 'overlay', 'hud']) if (s[k] != null && typeof s[k] !== 'function') errors.push(`${id} 的 ${k} 必须是函数`);
    if (s.trans != null && !Object.hasOwn(TRANSITIONS, s.trans)) errors.push(`${id} 的转场 trans 不支持 '${s.trans}'，可选：${list(TRANSITIONS)}（不写 = 硬切）`);
    if (s.skin != null && !Object.hasOwn(SKINS, s.skin)) errors.push(`${id} 的 skin 不支持 '${s.skin}'，可选：${list(SKINS)}`);
    for (const k of Object.keys(s)) if (!SHOT_FIELDS.includes(k)) w.push(`${id} 有未知字段 '${k}'，不会生效；可用：${SHOT_FIELDS.join(' / ')}`);
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end <= s.start) { errors.push(`${id} 的时间无效：${s.start} → ${s.end}`); return; }
    if (s.end - s.start > 2.5 + 1e-6) w.push(`${id} 时长 ${(s.end - s.start).toFixed(2)}s 超过 2.5s，请拆分或换机位`);
    if (i && Math.abs(s.start - shots[i - 1].end) > 1e-3) w.push(`${shots[i - 1].id} → ${id} 时间轴不连续（${shots[i - 1].end} ≠ ${s.start}）`);
  });
  if (Math.abs(shots[shots.length - 1].end - dur) > 0.05) w.push(`镜头表结束于 ${shots[shots.length - 1].end}s，但片长是 ${dur}s`);
  if (shots.length < need) w.push(`只有 ${shots.length} 个镜头，${dur}s 至少需要 ${need} 个`);
  return { errors, warnings: w };
}
