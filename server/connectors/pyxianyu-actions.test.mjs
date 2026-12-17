import test from 'node:test';
import assert from 'node:assert/strict';
import { planXianyuMessageFallback } from './task-router.mjs';
import { executePyxianyuTask, planPyxianyuTask } from './pyxianyu-actions.mjs';

const message = (overrides = {}) => ({
  platform: 'xianyu', kind: 'message',
  payload: { recipientId: '123456', itemId: '987654', text: '你好，想咨询一下商品。', ...overrides },
});

test('pyxianyu only plans an item-specific xianyu conversation message', () => {
  assert.deepEqual(planPyxianyuTask(message()), {
    provider: 'pyxianyu', resource: 'msg', action: 'send', args: ['123456', '987654'],
  });
  assert.throws(() => planPyxianyuTask({ ...message(), platform: 'weibo' }), { code: 'CAPABILITY_UNAVAILABLE' });
  assert.throws(() => planPyxianyuTask(message({ recipientId: 'abc' })), { code: 'INVALID_TARGET' });
  assert.throws(() => planPyxianyuTask(message({ itemId: '' })), { code: 'FIELD_UNAVAILABLE' });
  assert.throws(() => planPyxianyuTask(message({ conversationId: 'c1' })), { code: 'FIELD_UNAVAILABLE' });
  assert.throws(() => planPyxianyuTask(message({ text: '  ' })), { code: 'INVALID_MESSAGE' });
});

test('Catbus remains primary; pyxianyu is selected only for the explicit missing item field', () => {
  const task = message();
  assert.equal(planXianyuMessageFallback(task, { code: 'FIELD_UNAVAILABLE' }, true).provider, 'pyxianyu');
  assert.equal(planXianyuMessageFallback(task, { code: 'FIELD_UNAVAILABLE' }, false), null);
  assert.equal(planXianyuMessageFallback(task, { code: 'INVALID_TARGET' }, true), null);
  assert.equal(planXianyuMessageFallback({ ...task, payload: { recipientId: '123456', text: 'hi' } }, { code: 'FIELD_UNAVAILABLE' }, true), null);
});

test('pyxianyu receives only an identity-matched Catbus session through stdin', async () => {
  let called = false;
  let supplied;
  const result = await executePyxianyuTask(message(), {
    accountAlias: 'verified-xianyu', expectedUserId: '123456',
    runtimeStatus: () => ({ available: true }),
    sessionReader: async (platform, alias, expected) => {
      assert.equal(platform, 'xianyu');
      assert.equal(alias, 'verified-xianyu');
      assert.equal(expected, '123456');
      return { userId: '123456', cookies: [
        { name: 'unb', value: '123456' },
        { name: '_m_h5_tk', value: 'token-secret' },
        { name: 'cookie2', value: 'cookie-secret' },
      ] };
    },
    run: async (_python, args, options) => {
      called = true;
      supplied = JSON.parse(options.input);
      assert.equal(args.at(-1).endsWith('pyxianyu_sidecar.py'), true);
      assert.equal(options.timeout, 90_000);
      return { data: { identityVerified: true, sent: true, messageId: 'm-123' } };
    },
  });
  assert.equal(called, true);
  assert.equal(supplied.userId, '123456');
  assert.equal(supplied.recipientId, '123456');
  assert.equal(supplied.itemId, '987654');
  assert.equal(supplied.cookies._m_h5_tk, 'token-secret');
  assert.equal(result.data.messageId, 'm-123');
  assert.doesNotMatch(JSON.stringify(result), /token-secret|cookie-secret/);
});

test('pyxianyu refuses mismatched or incomplete account sessions before starting a process', async () => {
  let calls = 0;
  const common = {
    accountAlias: 'verified-xianyu', expectedUserId: '123456',
    runtimeStatus: () => ({ available: true }),
    run: async () => { calls++; return { data: { identityVerified: true, sent: true, messageId: 'm1' } }; },
  };
  await assert.rejects(executePyxianyuTask(message(), {
    ...common, sessionReader: async () => ({ userId: 'other', cookies: [{ name: 'unb', value: 'other' }, { name: '_m_h5_tk', value: 'token' }] }),
  }), { code: 'PROVIDER_IDENTITY_MISMATCH' });
  await assert.rejects(executePyxianyuTask(message(), {
    ...common, sessionReader: async () => ({ userId: '123456', cookies: [{ name: 'unb', value: '123456' }] }),
  }), { code: 'PROVIDER_SESSION_INCOMPLETE' });
  assert.equal(calls, 0);
});

test('pyxianyu requires a confirmed send receipt', async () => {
  await assert.rejects(executePyxianyuTask(message(), {
    accountAlias: 'verified-xianyu', expectedUserId: '123456',
    runtimeStatus: () => ({ available: true }),
    sessionReader: async () => ({ userId: '123456', cookies: [{ name: 'unb', value: '123456' }, { name: '_m_h5_tk', value: 'token' }] }),
    run: async () => ({ data: { identityVerified: true, sent: true } }),
  }), { code: 'PYXIANYU_ACTION_UNCONFIRMED' });
});
