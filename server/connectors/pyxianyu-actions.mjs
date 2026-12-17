import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCatbusSession } from './catbus-session.mjs';
import { runJsonProcess } from './process.mjs';

const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const metadataPath = resolve(projectRoot, '.local-tools', 'pyxianyu.json');
const venvRoot = resolve(projectRoot, '.local-tools', 'pyxianyu-venv');
const python = resolve(venvRoot, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const sidecar = resolve(projectRoot, 'server/connectors/pyxianyu_sidecar.py');
const revision = '6d666037df8d007443c0d8a83df0b928b57d9a0b';
let runtimeCache;

function fail(message, code = 'PYXIANYU_PROVIDER_ERROR') { return Object.assign(new Error(message), { code }); }

export function pyxianyuRuntimeStatus() {
  if (runtimeCache && Date.now() - runtimeCache.at < 10_000) return runtimeCache.value;
  let metadata;
  try { metadata = JSON.parse(readFileSync(metadataPath, 'utf8')); } catch { metadata = null; }
  if (!metadata || metadata.revision !== revision || !existsSync(python)) {
    const value = { available: false, version: metadata?.version || null, revision: metadata?.revision || null, binary: python, error: 'pyxianyu 尚未安装；运行 npm run setup:pyxianyu' };
    runtimeCache = { at: Date.now(), value };
    return value;
  }
  const result = spawnSync(python, ['-c', 'import pyxianyu'], { encoding: 'utf8', timeout: 5_000, windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const available = !result.error && result.status === 0;
  const value = { available, version: metadata.version || '1.0.0', revision, binary: python, error: available ? null : 'pyxianyu Python 环境无法导入；运行 npm run setup:pyxianyu' };
  runtimeCache = { at: Date.now(), value };
  return value;
}

export function planPyxianyuTask(task) {
  if (task?.platform !== 'xianyu' || task?.kind !== 'message') throw fail('pyxianyu 仅接入闲鱼会话消息发送', 'CAPABILITY_UNAVAILABLE');
  const payload = task.payload || {};
  if (!payload.recipientId || !payload.itemId || payload.conversationId) throw fail('pyxianyu 消息发送需要同时提供收件人 ID 和商品 ID；不支持仅凭会话 ID 发送', 'FIELD_UNAVAILABLE');
  if (!/^[0-9]{1,32}$/.test(payload.recipientId)) throw fail('闲鱼收件人 ID 必须为数字', 'INVALID_TARGET');
  if (!/^[0-9]{1,32}$/.test(payload.itemId)) throw fail('闲鱼商品 ID 必须为数字', 'INVALID_TARGET');
  if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 100_000) throw fail('请输入有效的闲鱼消息内容', 'INVALID_MESSAGE');
  return { provider: 'pyxianyu', resource: 'msg', action: 'send', args: [payload.recipientId, payload.itemId] };
}

export async function executePyxianyuTask(task, { accountAlias, expectedUserId, run = runJsonProcess, sessionReader = readCatbusSession, runtimeStatus = pyxianyuRuntimeStatus } = {}) {
  const plan = planPyxianyuTask(task);
  const status = runtimeStatus();
  if (!status.available) throw fail(status.error || 'pyxianyu 尚未安装', 'PYXIANYU_REQUIRED');
  if (typeof expectedUserId !== 'string' || !expectedUserId.trim()) throw fail('所选闲鱼账号缺少身份 ID', 'INVALID_PROVIDER_ACCOUNT');
  const session = await sessionReader('xianyu', accountAlias, expectedUserId);
  if (String(session?.userId || '') !== expectedUserId || !Array.isArray(session?.cookies)) throw fail('Catbus 闲鱼会话与所选账号身份不一致', 'PROVIDER_IDENTITY_MISMATCH');
  const cookies = Object.fromEntries(session.cookies.filter(cookie => typeof cookie?.name === 'string' && typeof cookie?.value === 'string').map(cookie => [cookie.name, cookie.value]));
  if (!cookies.unb || cookies.unb !== expectedUserId) throw fail('Catbus 闲鱼 unb 与所选账号 ID 不匹配，已拒绝发送', 'PROVIDER_IDENTITY_MISMATCH');
  if (!cookies._m_h5_tk) throw fail('Catbus 闲鱼主站会话缺少必要认证字段，请重新登录', 'PROVIDER_SESSION_INCOMPLETE');
  const input = JSON.stringify({
    userId: expectedUserId,
    cookies,
    recipientId: plan.args[0],
    itemId: plan.args[1],
    text: task.payload.text,
  });
  const result = await run(python, [sidecar], {
    input, timeout: 90_000, maxBuffer: 512 * 1024,
    env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' },
  });
  if (result?.data?.identityVerified !== true || result?.data?.sent !== true || !result?.data?.messageId) throw fail('pyxianyu 未返回可核验的发送确认；请检查平台会话后再决定是否重试', 'PYXIANYU_ACTION_UNCONFIRMED');
  return { provider: 'pyxianyu', data: { ...result.data, recipientId: plan.args[0], itemId: plan.args[1] } };
}
