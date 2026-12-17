export const platformEnum = ["douyin", "xiaohongshu", "bilibili", "wechat_channels", "kuaishou", "weibo", "xianyu"];
export const kindEnum = ["collect", "publish", "comment", "reply", "message"];
const string = { type: "string" };
const platform = { type: "string", enum: platformEnum };
const kind = { type: "string", enum: kindEnum };
const status = { type: "string", enum: ["success", "failure"] };
export const taskProperties = {
  platform,
  kind,
  accountId: { type: "string", description: "已完成 Cookie 与扫码双重验证的账号 ID。" },
  searchTerm: { type: "string", description: "采集任务的搜索词。" },
  searchTime: { type: "string", enum: ["all", "day", "week", "month", "half_year", "year"], description: "采集搜索时间范围。" },
  targetCount: { type: "integer", minimum: 1, maximum: 1000000, description: "采集目标总条数。" },
  title: string,
  text: { type: "string", description: "发布正文、评论、回复或消息内容。" },
  images: { type: "array", items: string },
  video: string,
  cover: string,
  tags: { type: "array", items: string },
  topics: { type: "array", items: string },
  mentions: { type: "array", items: string },
  poi: string,
  category: string,
  visibility: { type: "string", enum: ["public", "friends", "fans", "private"] },
  schedule: { type: "string", description: "计划发布时间，ISO 8601。" },
  target: { type: "string", description: "目标帖子链接或内容 ID。" },
  commentId: { type: "string", description: "回复任务的目标评论 ID。" },
  rootCommentId: { type: "string", description: "根评论 ID（平台支持时使用）。" },
  recipientId: string,
  conversationId: string,
  itemId: string,
  price: { type: "number", minimum: 0 },
  shipping: string,
  postage: { type: "number", minimum: 0 },
  originalPrice: { type: "number", minimum: 0 },
  executionInterval: { type: "string", description: "再次执行的最短间隔，如 30s、1.5m、1h；空值为单次执行。" },
};

const taskConditions = kindEnum.map(taskKind => {
  const requiredByKind = {
    collect: ["searchTerm", "searchTime", "targetCount"],
    publish: [],
    comment: ["target", "text"],
    reply: ["target", "text", "commentId"],
    message: ["text"],
  }[taskKind];
  const then = { required: requiredByKind };
  if (taskKind === "publish") then.anyOf = ["title", "text", "video", "images"].map(field => ({ required: [field] }));
  if (taskKind === "message") then.oneOf = [{ required: ["recipientId"], not:{required:["conversationId"]} }, { required: ["conversationId"],not:{required:["recipientId"]} }];
  return { if: { properties: { kind: { const: taskKind } }, required: ["kind"] }, then };
});

export const mcpTools = [
  { name: "list_platforms", description: "列出平台和本机 Catbus 命令目录中的五类任务能力。目录注册不代表真实账号调用已验证。", inputSchema: { type: "object", properties: {} } },
  { name: "list_accounts", description: "列出账号元数据及 Cookie/扫码验证状态，不返回 Cookie 或令牌。", inputSchema: { type: "object", properties: { platform, status: string } } },
  { name: "get_account", description: "按账号 ID 查看单个账号元数据，不返回凭证内容。", inputSchema: { type: "object", properties: { accountId: string }, required: ["accountId"] } },
  { name: "list_tasks", description: "按平台、任务类型和账号筛选已保存任务。", inputSchema: { type: "object", properties: { platform, kind, accountId: string, limit: { type: "integer", minimum: 1, maximum: 500 } } } },
  { name: "list_operation_logs", description: "查询本机操作日志，不返回登录凭证。", inputSchema: { type: "object", properties: { platform, accountId: string, status, limit: { type: "integer", minimum: 1, maximum: 1000 } } } },
  { name: "create_task", description: "按统一五类任务契约校验并保存任务；此调用不会执行平台操作。账号必须完成 Cookie 与扫码双重验证。", inputSchema: { type: "object", properties: taskProperties, required: ["platform", "kind", "accountId"], additionalProperties: false, allOf: taskConditions } },
  { name: "preview_task", description: "校验五类任务参数与账号元数据，不执行平台动作。", inputSchema: { type:"object",properties:taskProperties,required:["platform","kind","accountId"],additionalProperties:false,allOf:taskConditions } },
  { name: "get_task", description: "查看任务状态、错误和执行摘要。", inputSchema:{type:"object",properties:{taskId:string},required:["taskId"]} },
  { name: "get_task_results", description: "分页读取任务完整执行结果。", inputSchema:{type:"object",properties:{taskId:string,offset:{type:"integer",minimum:0},limit:{type:"integer",minimum:1,maximum:1000}},required:["taskId"]} },
  { name: "get_verification", description: "查看七个平台五类任务的真实执行证据与可用性。",inputSchema:{type:"object",properties:{}} },
  { name:"list_comments",description:"读取本机评论收件箱。",inputSchema:{type:"object",properties:{}} },
  { name:"collect_comments",description:"用双重认证账号读取目标帖子的评论，最多 100 条；这是平台读取操作。",inputSchema:{type:"object",properties:{accountId:string,target:string,limit:{type:"integer",minimum:1,maximum:100}},required:["accountId","target"],additionalProperties:false} },
  { name: "execute_task", description: "执行已保存任务。必须明确传 confirmed=true；服务端会再次校验账号状态。此操作可能向平台发送内容。", inputSchema: { type: "object", properties: { taskId: string, confirmed: { type: "boolean", description: "明确确认执行此任务。" } }, required: ["taskId", "confirmed"], additionalProperties: false } },
];
