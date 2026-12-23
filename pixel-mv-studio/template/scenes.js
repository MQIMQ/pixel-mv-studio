// scenes.js — 镜头表。每个镜头 = 场景 + 人物 + 机位；转场、HUD、歌词、进度由引擎自动处理
import { createTimeline, camOn, camPath, lerp, C, SKIES, fillDitherSky, drawBokeh, drawStringLights, pixelBoy, pixelGirl, dogSprite, catSprite, npcSprite, heartSprite, starSprite, drawBench, macroHand, macroPhone, macroLuckyStar, drawPetals } from './engine.js';
import { DUR, FORMAT, BEATS, HUD_LEFT, CREDIT, TITLE, BOY, GIRL } from './song.js';
import { seaside, rooftop, rainStreet, rainFront, neonSign } from './world.js';

const boy = (S, o) => pixelBoy({ ...BOY, t: S.t, ...o }), girl = (S, o) => pixelGirl({ ...GIRL, t: S.t, ...o });
const hop = (S) => -Math.round(S.pulse * 3);                                            // 跟鼓点轻跳
const Y = (S) => S.F.feet;                                                              // 脚底基准线
const BASE = 15;                                                                        // 下面的 start 是按总长多少秒写的；与实际片长 DUR 不同时自动等比缩放
const at = (list) => list.map((s, i) => ({ ...s, start: s.start * (DUR / BASE), end: (list[i + 1]?.start ?? BASE) * (DUR / BASE) }));

export const SHOTS = at([
  { id: 'S01', start: 0, label: '海边并肩散步 · 侧向跟拍', hudRight: 'STAGE 1 海边',
    cam: (S) => camOn(S.F, S.W * 0.5, Y(S), 1.12),
    draw: (p, S) => {
      const camX = S.lt * 26; seaside(p, S, { camX });
      p.sprite(boy(S, { pose: 'walk', expr: 'smile' }), S.W * 0.5 - 24, Y(S)); p.sprite(girl(S, { pose: 'walk', expr: 'happy' }), S.W * 0.5 + 20, Y(S));
      p.sprite(dogSprite({ pose: 'walk', t: S.t }), S.W * 0.5 + 62, Y(S) + 2);
    } },
  { id: 'S02', start: 2.1, label: '递奶茶 · 双人近景', hudRight: 'STAGE 1 海边',
    cam: (S) => camPath([[0, camOn(S.F, S.W * 0.5, Y(S), 1.3, 14)], [2, camOn(S.F, S.W * 0.5, Y(S), 1.42, 18)]], S.lt),
    draw: (p, S) => {
      seaside(p, S, { wheel: false });
      p.sprite(boy(S, { pose: 'holdItem', item: 'milkTea', dir: 'right', expr: 'shy' }), S.W * 0.5 - 24, Y(S)); p.sprite(girl(S, { dir: 'left', expr: 'cheer' }), S.W * 0.5 + 24, Y(S) + hop(S));
    },
    overlay: (S) => ({ bubbles: S.u > 0.2 ? [{ x: S.W * 0.5 - 24, y: Y(S) - 60, text: '给你 ♥' }] : [] }) },
  { id: 'S03', start: 4.1, label: '夏夜屋顶 · 长椅数星星', trans: 'slash', hudRight: 'STAGE 2 屋顶',
    cam: (S) => camOn(S.F, S.W * 0.5, Y(S), lerp(1.24, 1.0, S.u)),
    draw: (p, S) => {
      rooftop(p, S); const x = S.W * 0.5, y = Y(S);
      drawBench(p, x, y, 92, 'back'); p.sprite(boy(S, { pose: 'sit', dir: 'right', expr: 'calm' }), x - 22, y); p.sprite(girl(S, { pose: 'sit', dir: 'front', expr: 'smile' }), x + 20, y); drawBench(p, x, y, 92, 'front');
      p.sprite(catSprite({ t: S.t, dir: 'left' }), x + 74, y + 2);
    } },
  { id: 'S04', start: 6.1, label: '手心的星星 · 微距特写', hudRight: '★ 获得 星星 ×1',
    draw: (p, S) => {
      const { W, F, t } = S, cx = W * 0.52, cy = F.dialog.y * 0.55; fillDitherSky(p.fb, SKIES.rooftopNight); drawBokeh(p.fb, 16, { t, y1: F.dialog.y });
      drawStringLights(p, -6, F.pillY + 26, W + 6, F.pillY + 26, { t, sag: 16, bulbs: 14 });
      macroHand(p, cx - 6, cy + 34, { who: 'girl', ...GIRL, angle: -0.35, th: 34 }); macroHand(p, cx + 14, cy + 38, { who: 'boy', ...BOY, angle: Math.PI + 0.35, th: 36 });
      macroLuckyStar(p, cx + 4, cy - 4 + Math.sin(t * 3) * 3, 22 + S.pulse * 3);
    },
    overlay: (S) => ({ itemGet: { text: '获得道具：一颗星星', icon: '★' } }) },
  { id: 'S05', start: 7.4, label: '雨夜街角 · 独自等待', trans: 'whip', skin: 'rain', hudRight: 'STAGE 3 雨夜',
    cam: (S) => camOn(S.F, S.W * 0.42, Y(S), lerp(1.05, 1.22, S.u)),
    draw: (p, S) => { rainStreet(p, S); p.sprite(npcSprite(4, { pose: 'walk', dir: 'left', item: 'umbrella', t: S.t }), S.W * 0.86 - S.lt * 16, S.F.floor + 14); p.sprite(girl(S, { dir: 'right', expr: 'sad' }), S.W * 0.42, Y(S)); rainFront(p, S); },
    overlay: (S) => ({ signs: [neonSign(S)], bubbles: S.u > 0.3 ? [{ x: S.W * 0.42, y: Y(S) - 58, text: '…', style: 'thought' }] : [] }) },
  { id: 'S06', start: 9.2, label: '手机亮起 · 屏幕特写', skin: 'rain', hudRight: '新消息 1',
    draw: (p, S) => {
      const { W, F, t } = S; fillDitherSky(p.fb, SKIES.rainyNight); drawBokeh(p.fb, 14, { t, cols: ['#ff4fd0', '#4ff2ff', '#ffd27a'], y1: F.dialog.y });
      const cy = F.dialog.y * 0.56; macroHand(p, W * 0.5 + 40, cy + 34, { who: 'girl', ...GIRL, angle: Math.PI + 0.25, th: 34 });
      macroPhone(p, W * 0.5, cy, 84, 132, (q, w, h) => { q.rect(0, 0, w, 14, C('#ff6596')); q.sprite(boy(S, { expr: 'happy', pose: 'wave' }), w / 2 - 2, 82); q.rect(6, 88, w - 12, 20, C('#ffffff')); });
      p.sprite(heartSprite(), W * 0.5 + 26, cy - 40 - ((t * 14) % 16));
    },
    overlay: (S) => ({ signs: [{ x: S.W * 0.5, y: S.F.dialog.y * 0.56 + 40, text: '我到楼下了', size: 9, color: '#d92862', stroke: false }] }) },
  { id: 'S07', start: 10.7, label: '撑伞奔来 · 同一把伞', skin: 'rain', trans: 'sweep', hudRight: 'STAGE 3 雨夜',
    cam: (S) => camOn(S.F, S.W * 0.45, Y(S), 1.32, 10),
    draw: (p, S) => { rainStreet(p, S); const x = S.W * 0.45, k = Math.min(1, S.u * 2.2); p.sprite(girl(S, { dir: 'left', expr: k < 1 ? 'surprised' : 'tearySmile' }), x + 22, Y(S)); p.sprite(boy(S, { pose: k < 1 ? 'walk' : 'front', dir: 'right', item: 'umbrella', expr: 'smile' }), lerp(x - 90, x - 10, k), Y(S)); rainFront(p, S); },
    overlay: (S) => ({ signs: [neonSign(S)] }) },
  { id: 'S08', start: 12.7, label: '天晴的海边 · 拉远收束', trans: 'iris', hudRight: 'STAGE CLEAR ♥',
    cam: (S) => camOn(S.F, S.W * 0.5, Y(S), lerp(1.35, 1.0, Math.min(1, S.u * 1.3))),
    draw: (p, S) => {
      seaside(p, S); const x = S.W * 0.5, y = Y(S); p.sprite(boy(S, { pose: 'cheerArms', expr: 'cheer' }), x - 22, y + hop(S)); p.sprite(girl(S, { pose: 'wave', expr: 'happy' }), x + 22, y);
      p.sprite(dogSprite({ t: S.t, dir: 'left' }), x + 66, y + 2); p.sprite(heartSprite(), x, y - 66 - Math.round(Math.sin(S.t * 5) * 2)); p.sprite(starSprite(), x - 56, y - 74 + Math.round(Math.sin(S.t * 4) * 3)); drawPetals(p, S.t, 18, { H: S.F.dialog.y });
    } },
]);

export const timelineFor = (format) => createTimeline({ shots: SHOTS, dur: DUR, format, beats: BEATS, hudLeft: HUD_LEFT, hudRight: TITLE, credit: CREDIT });
export const { buildState, raster, keyframes, warnings } = timelineFor(FORMAT);
// 封面用 3:4 画幅重画 t 时刻的画面：换了结尾镜头后，请检查人物仍在 S.W * 0.5 附近（分镜板最后一格有预览）
export const COVER = { t: DUR * 0.95, title: TITLE, subtitle: '' };
