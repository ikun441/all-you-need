import test from 'node:test';
import assert from 'node:assert/strict';
import { mcpTools, taskProperties } from './mcp-contract.mjs';
import { normalizeTask, taskKinds } from './task-contract.mjs';

test('stdio 与 HTTP MCP 使用同一个工具契约对象', () => {
  assert.deepEqual(mcpTools.map(tool => tool.name), [
    'list_platforms', 'list_accounts', 'get_account', 'list_tasks',
    'list_operation_logs', 'create_task', 'preview_task', 'get_task', 'get_task_results', 'get_verification', 'list_comments', 'collect_comments', 'execute_task',
  ]);
  assert.equal(mcpTools.find(tool => tool.name === 'list_accounts').inputSchema.properties.status.type, 'string');
  assert.equal(mcpTools.find(tool => tool.name === 'list_operation_logs').inputSchema.properties.limit.maximum, 1000);
  assert.deepEqual(mcpTools.find(tool => tool.name === 'create_task').inputSchema.properties, taskProperties);
});

test('MCP schema surfaces required parameters for all five task types', () => {
  const schema = mcpTools.find(tool => tool.name === 'create_task').inputSchema;
  assert.equal(schema.allOf.length, 5);
  const requiredFor = kind => schema.allOf.find(rule => rule.if.properties.kind.const === kind).then;
  assert.deepEqual(requiredFor('collect').required, ['searchTerm', 'searchTime', 'targetCount']);
  assert.ok(requiredFor('publish').anyOf.some(rule => rule.required.includes('images')));
  assert.deepEqual(requiredFor('comment').required, ['target', 'text']);
  assert.deepEqual(requiredFor('reply').required, ['target', 'text', 'commentId']);
  assert.deepEqual(requiredFor('message').required, ['text']);
  assert.equal(requiredFor('message').oneOf.length, 2);
});

test('runtime task contract rejects incomplete payload for each task type', () => {
  const emptyPayload = { platform: 'douyin', accountId: 'acct', payload: {} };
  for (const kind of taskKinds) assert.throws(() => normalizeTask({ ...emptyPayload, kind }, ['douyin']));
});
