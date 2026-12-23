#!/usr/bin/env node
// new_project.mjs — 用模板新建项目：node new_project.mjs --slug wanfeng --title 晚风 [--format 4:3|16:9|9:16] [--dir 工作目录]
//   Skill 换了位置或升级后，重新生成旧项目的引擎入口：node new_project.mjs --relink 项目目录
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), argv = process.argv.slice(2), get = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const die = (m, code = 2) => { console.error('✗ ' + m); process.exit(code); }, q = (s) => JSON.stringify(s);

async function writeEngine(dir) {
  let names; try { names = Object.keys(await import('../engine/index.js')).sort(); } catch (e) { die(`引擎加载失败（${e.code || e.message}）。请先在 ${SKILL} 里执行 npm install`, 1); }
  fs.writeFileSync(path.join(dir, 'engine.js'), `// 由 new_project.mjs 生成：项目 → pixel-mv-studio 引擎。优先用环境变量 PIXEL_MV_SKILL 指定的 Skill 目录，否则用创建时的安装位置
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const INSTALLED = ${q(SKILL)}, has = (d) => d && fs.existsSync(path.join(d, 'engine', 'index.js')), env = process.env.PIXEL_MV_SKILL;
if (env && !has(env)) console.log(\`⚠ PIXEL_MV_SKILL=\${env} 里没有 engine/index.js，改用 \${INSTALLED}\`);
const dir = [env, INSTALLED].find(has);
if (!dir) {
  console.error(\`✗ 找不到 pixel-mv-studio 引擎：\${INSTALLED}
  Skill 可能被移动、改名或删除。任选一种修复：
  1. 设置环境变量 PIXEL_MV_SKILL=<含 SKILL.md 的 pixel-mv-studio 文件夹>
     PowerShell：$env:PIXEL_MV_SKILL="D:\\\\skills\\\\pixel-mv-studio"    macOS / Linux：export PIXEL_MV_SKILL=/path/pixel-mv-studio
  2. 重新绑定本项目：node "<Skill 目录>/scripts/new_project.mjs" --relink "\${import.meta.dirname ?? '.'}"\`);
  process.exit(1);
}
export const {
  ${names.join(', ').replace(/(.{100,130}?, )/g, '$1\n  ')}
} = await import(pathToFileURL(path.join(dir, 'engine', 'index.js')).href);
`);
}

const relink = get('relink');
if (relink) { const d = path.resolve(relink); if (!fs.existsSync(path.join(d, 'song.js'))) die(`不是 pixel-mv 项目目录：${d}`, 1); await writeEngine(d); console.log(`✓ 已重新绑定 ${path.join(d, 'engine.js')} → ${SKILL}`); process.exit(0); }

const slug = get('slug'), title = get('title', slug), format = get('format', '4:3');
if (!slug || !/^[a-z0-9][a-z0-9-]*$/i.test(slug)) die('请提供 --slug（只能用英文 / 数字 / 短横线），例如：--slug wanfeng --title 晚风');
if (!['4:3', '16:9', '9:16'].includes(format)) die('--format 可选 4:3 / 16:9 / 9:16');
const dir = path.resolve(get('dir', '.'), `pixel-mv-${slug}`);
if (['song.js', 'scenes.js'].some((f) => fs.existsSync(path.join(dir, f)))) die(`项目已存在，不会覆盖：${dir}`, 1);
fs.mkdirSync(dir, { recursive: true }); await writeEngine(dir);
for (const f of ['package.json', 'world.js', 'scenes.js', 'render.mjs']) fs.copyFileSync(path.join(SKILL, 'template', f), path.join(dir, f));
const song = fs.readFileSync(path.join(SKILL, 'template', 'song.js'), 'utf8');
fs.writeFileSync(path.join(dir, 'song.js'), song.replace(/TITLE = '[^']*'/, () => `TITLE = ${q(title)}`).replace(/SLUG = '[^']*'/, () => `SLUG = ${q(slug)}`).replace(/FORMAT = '[^']*'/, () => `FORMAT = ${q(format)}`).replace(/CREDIT = '[^']*'/, () => `CREDIT = ${q('♪ ' + title)}`));
console.log(`✓ 已创建 ${dir}
下一步：
  node "${path.join(SKILL, 'scripts', 'extract_lyrics.mjs')}" --input <视频或音频> --start 0 --dur 15 --title ${q(title)} --out-dir "${path.join(dir, 'assets')}"
     知道歌手就加 --artist <歌手>（自动查公开歌词，只发歌名不传音频；不想联网加 --no-online）；有正确歌词文本（每行一句）就加 --text <歌词.txt>
  改写 song.js（配色/关键词）与 scenes.js（镜头表）
  node "${path.join(dir, 'render.mjs')}" lint
  node "${path.join(dir, 'render.mjs')}" keyframes`);
