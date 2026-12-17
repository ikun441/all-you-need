import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const source = join(root, 'work', 'upstreams', 'pyxianyu');
const tools = join(root, '.local-tools');
const venv = join(tools, 'pyxianyu-venv');
const python = join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const revision = '6d666037df8d007443c0d8a83df0b928b57d9a0b';

function command(bin, args, { cwd = root, capture = false } = {}) {
  return new Promise((resolveCommand, reject) => {
    const child = spawn(bin, args, { cwd, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit', windowsHide: true });
    let output = '';
    if (capture) child.stdout.on('data', chunk => { output += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolveCommand(output.trim()) : reject(new Error(bin + ' exited ' + code)));
  });
}

await mkdir(join(root, 'work', 'upstreams'), { recursive: true });
await mkdir(tools, { recursive: true });
try { await access(join(source, '.git')); }
catch { await command('git', ['clone', '--filter=blob:none', 'https://github.com/DoLovya/pyxianyu.git', source]); }
const actual = await command('git', ['rev-parse', 'HEAD'], { cwd: source, capture: true });
if (actual !== revision) {
  const dirty = await command('git', ['status', '--porcelain'], { cwd: source, capture: true });
  if (dirty) throw new Error('pyxianyu source has local modifications; refusing checkout');
  await command('git', ['fetch', 'origin', revision], { cwd: source });
  await command('git', ['checkout', '--detach', revision], { cwd: source });
}
const license = await readFile(join(source, 'LICENSE'), 'utf8');
if (!/MIT License/.test(license)) throw new Error('Unexpected pyxianyu license');
try { await access(python); }
catch { await command(process.env.UV_BIN || 'uv', ['venv', '--python', '3.13', venv]); }
await command(process.env.UV_BIN || 'uv', ['pip', 'install', '--python', python, source]);
const version = await command(python, ['-c', 'from importlib.metadata import version; print(version("pyxianyu"))'], { capture: true });
await copyFile(join(source, 'LICENSE'), join(tools, 'PYXIANYU-LICENSE'));
await writeFile(join(tools, 'pyxianyu.json'), JSON.stringify({ repository: 'DoLovya/pyxianyu', revision, version, license: 'MIT', python: '3.13' }, null, 2));
console.log('Installed pyxianyu ' + version + ' at ' + revision);
