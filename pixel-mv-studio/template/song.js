// song.js — 这首歌的全部「数据」：片名、画幅、配色、关键词、歌词
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLyrics, prepLines } from './engine.js';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const TITLE = '示例歌曲';
export const SLUG = 'demo';                    // 输出文件名：output/<SLUG>_pixel_mv.mp4
export const FORMAT = '4:3';                   // '4:3' | '16:9' | '9:16'
export const FPS = 24;
export const HUD_LEFT = '★ PIXEL MV';
export const CREDIT = '♪ 示例歌曲';            // 没有歌词的间奏时，歌词框里显示的文字

// 主角配色：preset 三选一，palette 可逐项覆盖，如 { top:'#3a7bd5', hair:'#222034' }
export const BOY = { preset: 'sunset', palette: {} };
export const GIRL = { preset: 'sunset', palette: {} };

// 关键词高亮（从歌词里挑 3–6 个情绪词）
export const KEYWORDS = { 晚风: '#7cf7ff', 灯火: '#ffd257', 星星: '#ffe680', 下雨: '#8ec8ff', 你: '#ff8cb4' };

// 素材由 extract_lyrics.mjs 生成在 assets/；还没有素材时使用内置示例歌词
const LYR = path.join(ROOT, 'assets', 'lyrics.json'), WAV = path.join(ROOT, 'assets', 'clip_audio.wav');
const meta = fs.existsSync(LYR) ? JSON.parse(fs.readFileSync(LYR, 'utf8')) : null;
export const DUR = meta ? meta.clip.dur : 15;
export const BEATS = meta?.beats || Array.from({ length: 30 }, (_, i) => i * 0.5);
export const AUDIO = fs.existsSync(WAV) ? WAV : null;
export const LINES = meta ? loadLyrics(LYR, { keywords: KEYWORDS }) : prepLines([
  { start: 0.4, end: 3.2, text: '晚风把心事吹成灯火' },
  { start: 3.8, end: 6.6, text: '你在天台数着星星' },
  { start: 7.2, end: 10.2, text: '就算城市忽然下雨' },
  { start: 10.8, end: 14.2, text: '我也会撑伞走向你' },
], KEYWORDS);
