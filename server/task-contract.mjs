export const taskKinds = ['collect', 'publish', 'comment', 'reply', 'message'];
const fields = {
  collect: ['searchTerm', 'searchTime', 'targetCount'],
  publish: ['title', 'text', 'images', 'video', 'cover', 'tags', 'topics', 'mentions', 'poi', 'category', 'visibility', 'schedule', 'price', 'shipping', 'postage', 'originalPrice'],
  comment: ['target', 'text'], reply: ['target', 'text', 'commentId', 'rootCommentId'],
  message: ['text', 'recipientId', 'conversationId', 'itemId'],
};
export function contractError(message, code = 'INVALID_TASK') { return Object.assign(new Error(message), { code, statusCode: 400 }); }
export function parseInterval(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!['string', 'number'].includes(typeof value)) throw contractError('执行间隔格式无效', 'INVALID_INTERVAL');
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)(s|m|h)?$/i);
  const duration = match ? Number(match[1]) * ({ s: 1000, m: 60_000, h: 3_600_000 }[match[2]?.toLowerCase()] || 1000) : NaN;
  if (!Number.isFinite(duration) || duration < 1000 || duration > 30 * 24 * 3600_000) throw contractError('再次执行的最短间隔需在 1 秒至 30 天之间', 'INVALID_INTERVAL');
  return duration;
}
function required(payload, key, name) { if (!payload[key]) throw contractError('请填写' + name); }
export function normalizeTask(input, platformIds) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw contractError('任务必须是 JSON 对象');
  const { platform, kind, accountId, payload = {}, executionInterval } = input;
  if (!platformIds.includes(platform)) throw contractError('目标平台无效', 'INVALID_PLATFORM');
  if (!taskKinds.includes(kind)) throw contractError('任务类型无效', 'INVALID_TASK_KIND');
  if (typeof accountId !== 'string' || !accountId.trim()) throw contractError('请选择完成 Cookie 与扫码双重验证的账号', 'ACCOUNT_REQUIRED');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw contractError('payload 必须是 JSON 对象');
  const clean = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!fields[kind].includes(key)) throw contractError('此任务类型不接受字段：' + key, 'UNKNOWN_FIELD');
    if (['images', 'tags', 'topics', 'mentions'].includes(key)) {
      if (!Array.isArray(value) || value.length > 100 || value.some(v => typeof v !== 'string' || !v.trim() || v.length > 8192)) throw contractError(key + ' 必须为非空字符串数组（最多 100 项）');
      clean[key] = value.map(v => v.trim());
    } else if (['targetCount', 'price', 'postage', 'originalPrice'].includes(key)) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw contractError(key + ' 必须是非负数');
      clean[key] = value;
    } else {
      if (typeof value !== 'string' || value.length > (key === 'text' ? 100_000 : 8192) || value.includes('\0')) throw contractError(key + ' 必须是有效字符串');
      if (value.trim()) clean[key] = value.trim();
    }
  }
  if (kind === 'collect') {
    required(clean, 'searchTerm', '搜索词'); required(clean, 'searchTime', '搜索时间');
    if (!['all', 'day', 'week', 'month', 'half_year', 'year'].includes(clean.searchTime)) throw contractError('搜索时间无效');
    if (!Number.isInteger(clean.targetCount) || clean.targetCount < 1 || clean.targetCount > 1_000_000) throw contractError('目标总条数需为 1 至 1,000,000 的整数');
  }
  if (kind === 'publish') {
    if (![clean.title, clean.text, clean.video, ...(clean.images || [])].some(Boolean)) throw contractError('请填写发布内容');
    if (clean.video && clean.images?.length) throw contractError('视频和图片请二选一');
    if (clean.text?.startsWith('@')) throw contractError('Catbus 会把以 @ 开头的正文解释为文件路径，请在正文前添加普通文字');
    if (clean.schedule && !Number.isFinite(Date.parse(clean.schedule))) throw contractError('计划发布时间必须是有效 ISO 8601 时间');
  }
  if (kind === 'comment' || kind === 'reply') { required(clean, 'target', '帖子目标'); required(clean, 'text', '评论内容'); }
  if (kind === 'reply') required(clean, 'commentId', '目标评论 ID');
  if (kind === 'message') {
    required(clean, 'text', '消息内容');
    if (Boolean(clean.recipientId) === Boolean(clean.conversationId)) throw contractError('收件人 ID 与会话 ID 必须且只能填写一个');
    if (clean.itemId && (!clean.recipientId || platform !== 'xianyu')) throw contractError('商品 ID 仅用于闲鱼联系指定商品的收件人');
  }
  for (const key of ['searchTerm', 'target', 'text']) if (['collect', 'comment', 'reply', 'message'].includes(kind) && clean[key]?.startsWith('-')) throw contractError(key + ' 不能以选项前缀 - 开头');
  parseInterval(executionInterval);
  return { platform, kind, accountId: accountId.trim(), payload: clean, executionInterval: executionInterval == null || executionInterval === '' ? null : String(executionInterval) };
}
export function commandOptions(help, option) {
  const line = help.split('\n').find(value => value.trimStart().startsWith(option + ' '));
  const values = line?.match(/<([^>]+)>/)?.[1]?.split('|');
  return values && values.length > 1 ? values : null;
}
export function supportsOption(help, flag) { return help.split('\n').some(line => line.trimStart().startsWith(flag + ' ') || line.trim() === flag); }
export function planTask(task, help) {
  const p = task.payload; const args = [];
  const add = (flag, value) => {
    if (!supportsOption(help, flag)) throw contractError('此平台命令不支持 ' + flag, 'FIELD_UNAVAILABLE');
    const values = commandOptions(help, flag);
    if (values && !values.includes(String(value))) throw contractError(flag + ' 允许值：' + values.join('、'), 'FIELD_UNAVAILABLE');
    args.push(flag, String(value));
  };
  if (task.kind === 'collect') {
    if (p.searchTime !== 'all' && !commandOptions(help, '--time')?.includes(p.searchTime)) throw contractError('此平台不支持所选搜索时间：' + p.searchTime, 'TIME_RANGE_UNAVAILABLE');
    args.push(p.searchTerm); add('--limit', p.targetCount);
    if (supportsOption(help, '--time')) add('--time', p.searchTime);
    return { resource: 'item', action: 'search', args };
  }
  if (task.kind === 'publish') {
    const singles = { title: '--title', text: '--text', video: '--video', cover: '--cover', category: '--category', visibility: '--visibility', schedule: '--schedule', poi: '--poi', price: '--price', shipping: '--shipping', postage: '--postage', originalPrice: '--original-price' };
    for (const [field, flag] of Object.entries(singles)) if (p[field] !== undefined) add(flag, p[field]);
    for (const [field, flag] of Object.entries({ images: '--image', tags: '--tag', topics: '--topic', mentions: '--mention' })) for (const value of p[field] || []) add(flag, value);
    return { resource: 'item', action: 'publish', args };
  }
  if (task.kind === 'comment' || task.kind === 'reply') {
    args.push(p.target, p.text);
    if (task.kind === 'reply') add('--reply-to', p.commentId);
    if (p.rootCommentId) add('--root', p.rootCommentId);
    return { resource: 'comment', action: 'add', args };
  }
  args.push(p.text);
  if (p.recipientId) add('--to', p.recipientId);
  if (p.conversationId) add('--conversation', p.conversationId);
  if (p.itemId) add('--item', p.itemId);
  return { resource: 'msg', action: 'send', args };
}
