// python.mjs — 找到装有 Whisper 的 Python：MV_PYTHON → <skill>/.venv → python / python3 / py -3
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), win = process.platform === 'win32';
let cached;
export function findPython() {
  if (cached !== undefined) return cached;
  const venv = path.join(HERE, '..', '.venv', win ? 'Scripts/python.exe' : 'bin/python'), list = [process.env.MV_PYTHON && [process.env.MV_PYTHON, []], fs.existsSync(venv) && [venv, []], ...(win ? [['python', []], ['py', ['-3']], ['python3', []]] : [['python3', []], ['python', []]])].filter(Boolean);
  const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 30000, windowsHide: true }); let first = null;
  for (const [cmd, args] of list) {
    const v = run(cmd, [...args, '-c', 'import sys;print(sys.version.split()[0])']); if (v.status !== 0 || !/^3\./.test(v.stdout.trim())) continue;
    const c = run(cmd, [...args, path.join(HERE, 'asr_whisper.py'), '--check']), hit = { cmd, args, version: v.stdout.trim(), asr: c.status === 0 ? c.stdout.trim() : null };
    if (hit.asr) return (cached = hit); first ||= hit;
  }
  return (cached = first);
}
