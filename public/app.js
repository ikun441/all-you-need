const platformNames = { douyin: "抖音", xiaohongshu: "小红书", bilibili: "哔哩哔哩", wechat_channels: "视频号", kuaishou: "快手", weibo: "微博", xianyu: "闲鱼" };
const platformLoginUrls = { douyin: "https://www.douyin.com/", xiaohongshu: "https://www.xiaohongshu.com/", bilibili: "https://passport.bilibili.com/login", wechat_channels: "https://channels.weixin.qq.com/", kuaishou: "https://www.kuaishou.com/", weibo: "https://weibo.com/", xianyu: "https://www.goofish.com/" };
const kindNames = { collect: "采集预览", publish: "发布内容", comment: "发表评论", reply: "回复评论", message: "发送会话消息" };
const capabilityNames = { collect_posts: "collect_posts", read_comments: "read_comments", publish_post: "publish_post", post_comment: "post_comment", reply_comment: "reply_comment", send_message: "send_message" };
const capabilityLabels = { supported: "上游支持", partial: "部分支持", reference_only: "参考", planned: "规划中", research_required: "待核验", unsupported: "无" };
const stateClass = { supported: "supported", partial: "partial", reference_only: "reference", planned: "planned", research_required: "research", unsupported: "unsupported" };
let platformData = [];
let commentsData = [];
let activeCommentFilter = "all";
let selectedCommentId = "";
let accountData = [];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, function (char) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]; });
}

async function getJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("请求失败：" + response.status);
  return response.json();
}

function badge(capability) {
  const state = capability?.state ?? "unsupported";
  return '<span class="cap-badge ' + (stateClass[state] || "unsupported") + '" title="' + escapeHtml(capability?.note || "") + '">' + capabilityLabels[state] + "</span>";
}

function platformMark(platform) {
  return '<span class="platform-mark" style="--platform-color:' + escapeHtml(platform.color) + '">' + escapeHtml(platform.shortName) + "</span>";
}

function renderPlatforms() {
  const overview = document.getElementById("overview-platform-rows");
  const matrix = document.getElementById("capability-rows");
  const select = document.getElementById("task-platform");
  overview.innerHTML = platformData.map(function (p) {
    return '<tr><td><div class="platform-cell">' + platformMark(p) + '<b>' + escapeHtml(p.name) + "</b></div></td><td>" + badge(p.capabilities.collect_posts) + "</td><td>" + badge(p.capabilities.publish_post) + "</td><td>" + badge(p.capabilities.post_comment) + '</td><td><span class="connection-label">上游待接入</span></td></tr>';
  }).join("");
  matrix.innerHTML = platformData.map(function (p) {
    return '<tr><td><div class="platform-cell">' + platformMark(p) + '<div><b>' + escapeHtml(p.name) + '</b><small>' + escapeHtml(p.connector) + "</small></div></div></td><td>" + badge(p.capabilities.collect_posts) + "</td><td>" + badge(p.capabilities.read_comments) + "</td><td>" + badge(p.capabilities.publish_post) + "</td><td>" + badge(p.capabilities.post_comment) + "</td><td>" + badge(p.capabilities.reply_comment) + "</td><td>" + badge(p.capabilities.send_message) + "</td><td><span class=\"source-note\">" + escapeHtml(p.connector) + "</span></td></tr>";
  }).join("");
  select.innerHTML = platformData.map(function (p) { return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + "</option>"; }).join("");
  document.getElementById("account-platform").innerHTML = select.innerHTML;
  document.getElementById("account-filter").innerHTML = '<option value="all">全部平台</option>' + select.innerHTML;
  document.getElementById("log-platform").innerHTML = '<option value="all">全部平台</option>' + select.innerHTML;
  updateAccountFields();
  document.getElementById("metric-platforms").textContent = String(platformData.length);
}

function taskCard(task) {
  const label = platformNames[task.platform] || task.platform;
  const account = accountData.find(function (item) { return item.id === task.accountId; });
  const accountLabel = task.accountId ? (account?.label || "已删除的账号") : "未指定账号";
  const summary = task.text || task.title || task.target || "未填写内容";
  const time = new Date(task.createdAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  return '<article class="task-item"><div class="task-item-top"><span class="task-platform-label">' + escapeHtml(label) + " · " + escapeHtml(kindNames[task.kind] || task.kind) + '</span><span class="status-draft">DRY-RUN</span></div><p>' + escapeHtml(summary) + '</p><small>' + escapeHtml(time) + " · " + escapeHtml(accountLabel) + " · " + escapeHtml(task.note) + "</small></article>";
}

async function renderTasks() {
  const data = await getJson("/api/v1/tasks");
  const tasks = data.tasks || [];
  const markup = tasks.length ? tasks.map(taskCard).join("") : '<div class="empty-state">还没有任务草稿<br /><small>创建一条 dry-run 任务试试</small></div>';
  document.getElementById("recent-tasks").innerHTML = markup;
  document.getElementById("all-tasks").innerHTML = tasks.length ? tasks.map(taskCard).join("") : '<div class="empty-state">暂无任务</div>';
  document.getElementById("metric-tasks").textContent = String(tasks.length);
}

function renderComments(comments) {
  commentsData = comments || [];
  const labelBySentiment = { "咨询": "consult", "正向": "positive", "待跟进": "follow" };
  const visibleComments = commentsData.filter(function (comment) {
    if (activeCommentFilter === "follow") return comment.sentiment === "待跟进";
    if (activeCommentFilter === "positive") return comment.sentiment === "正向";
    return true;
  });
  document.getElementById("comment-preview").innerHTML = commentsData.slice(0, 3).map(function (comment) {
    return '<article class="comment-line"><span class="comment-platform-dot ' + escapeHtml(comment.platform) + '"></span><div><p>' + escapeHtml(comment.text) + '</p><small>' + escapeHtml(platformNames[comment.platform] || comment.platform) + " · " + escapeHtml(comment.time) + " · " + escapeHtml(comment.sentiment) + "</small></div></article>";
  }).join("");
  document.getElementById("comment-rows").innerHTML = visibleComments.map(function (comment) {
    const type = labelBySentiment[comment.sentiment] || "consult";
    const platform = platformData.find(function (item) { return item.id === comment.platform; });
    const mark = platform ? platformMark(platform) : "";
    return '<tr tabindex="0" aria-label="查看' + escapeHtml(comment.author) + '的评论详情" data-comment-row="' + escapeHtml(comment.id || "") + '" class="' + (comment.id === selectedCommentId ? "selected" : "") + '"><td><div class="comment-author"><b>' + escapeHtml(comment.author) + '</b><small>' + mark + escapeHtml(platformNames[comment.platform] || comment.platform) + '</small></div></td><td class="comment-text-cell">' + escapeHtml(comment.text) + '</td><td><span class="sentiment ' + type + '">' + escapeHtml(comment.sentiment) + '</span></td><td>' + escapeHtml(comment.time) + '</td><td><button class="row-action" title="创建回复草稿" data-reply-platform="' + escapeHtml(comment.platform) + '" data-post-id="' + escapeHtml(comment.postId || "") + '" data-comment-id="' + escapeHtml(comment.id || "") + '">起草回复</button></td></tr>';
  }).join("");
  document.getElementById("comment-count").textContent = visibleComments.length + " / " + commentsData.length + " 条示例记录";
  const selectedComment = visibleComments.find(function (comment) { return comment.id === selectedCommentId; }) || visibleComments[0];
  selectedCommentId = selectedComment?.id || "";
  document.querySelectorAll("[data-comment-row]").forEach(function (row) {
    row.classList.toggle("selected", row.dataset.commentRow === selectedCommentId);
    row.addEventListener("click", function (event) {
      if (event.target.closest("[data-reply-platform]")) return;
      selectedCommentId = row.dataset.commentRow;
      renderComments(commentsData);
    });
    row.addEventListener("keydown", function (event) {
      if (event.target !== row || !["Enter", " "].includes(event.key)) return;
      event.preventDefault();
      selectedCommentId = row.dataset.commentRow;
      renderComments(commentsData);
      document.querySelector('[data-comment-row="' + selectedCommentId + '"]')?.focus();
    });
  });
  renderCommentDetail(selectedComment);
  document.querySelectorAll("#comment-rows [data-reply-platform]").forEach(function (button) {
    button.addEventListener("click", function () {
      setView("tasks");
      const form = document.getElementById("task-form");
      form.elements.kind.value = "reply";
      document.getElementById("task-platform").value = button.dataset.replyPlatform;
      updateTaskAccounts();
      form.elements.target.value = button.dataset.postId || "";
      form.elements.commentId.value = button.dataset.commentId || "";
      updateTaskFields();
      form.elements.text.focus();
    });
  });
}

function renderCommentDetail(comment) {
  const detail = document.getElementById("comment-detail");
  if (!comment) {
    detail.innerHTML = '<p class="detail-empty">当前筛选下没有评论记录。</p>';
    return;
  }
  const platform = platformData.find(function (item) { return item.id === comment.platform; });
  const mark = platform ? platformMark(platform) : "";
  const type = comment.sentiment === "待跟进" ? "follow" : comment.sentiment === "正向" ? "positive" : "";
  detail.innerHTML = '<div class="detail-author">' + mark + '<div><b>' + escapeHtml(comment.author) + '</b><small>' + escapeHtml(platformNames[comment.platform] || comment.platform) + ' · ' + escapeHtml(comment.time) + '</small></div></div><div class="detail-field"><small>评论内容</small><p>' + escapeHtml(comment.text) + '</p></div><div class="detail-field"><small>情绪标签</small><span class="sentiment ' + type + '">' + escapeHtml(comment.sentiment) + '</span></div><div class="detail-field"><small>关联内容 ID</small><p>' + escapeHtml(comment.postId || "未提供") + '</p></div><button class="row-action" data-reply-platform="' + escapeHtml(comment.platform) + '" data-post-id="' + escapeHtml(comment.postId || "") + '" data-comment-id="' + escapeHtml(comment.id || "") + '">起草回复</button>';
  const button = detail.querySelector("[data-reply-platform]");
  button.addEventListener("click", function () {
    setView("tasks");
    const form = document.getElementById("task-form");
    form.elements.kind.value = "reply";
    document.getElementById("task-platform").value = button.dataset.replyPlatform;
    updateTaskAccounts();
    form.elements.target.value = button.dataset.postId || "";
    form.elements.commentId.value = button.dataset.commentId || "";
    updateTaskFields();
    form.elements.text.focus();
  });
}

function renderSources(sources) {
  const labels = { mit_first: "MIT 优先", optional_sidecar: "可选 sidecar", reference_only: "仅作参考", excluded: "排除" };
  const classes = { mit_first: "source-mit", optional_sidecar: "source-optional", reference_only: "source-reference", excluded: "source-excluded" };
  document.getElementById("source-cards").innerHTML = sources.map(function (source) {
    const repoUrl = "https://github.com/" + source.repo;
    const commitUrl = repoUrl + "/commit/" + source.commit;
    return '<article class="source-card"><div class="source-card-top"><div><h3>' + escapeHtml(source.name) + '</h3><small>' + escapeHtml(source.repo) + '</small></div><span class="source-disposition ' + (classes[source.disposition] || "source-reference") + '">' + (labels[source.disposition] || "参考") + '</span></div><div class="source-meta"><span class="license-pill">' + escapeHtml(source.license) + '</span><span>' + escapeHtml(source.platforms.join(" · ")) + '</span></div><p>' + escapeHtml(source.summary) + '</p>' + (source.caveat ? '<small class="source-caveat">' + escapeHtml(source.caveat) + '</small>' : '') + '<small class="source-version">版本基线：<a href="' + escapeHtml(commitUrl) + '" target="_blank" rel="noreferrer">' + escapeHtml(source.commit.slice(0, 7)) + '</a> · ' + escapeHtml(source.commitDate) + '</small><a href="' + escapeHtml(repoUrl) + '" target="_blank" rel="noreferrer">查看上游 <span>↗</span></a></article>';
  }).join("");
}

function setView(view, updateHash) {
  const titles = { overview: "工作台", accounts: "账号管理", platforms: "平台连接", tasks: "任务与分发", comments: "评论收件箱", logs: "操作日志", mcp: "Agent / MCP" };
  if (!titles[view]) view = "overview";
  if (updateHash !== false && window.location.hash !== "#" + view) window.history.replaceState(null, "", "#" + view);
  document.querySelectorAll(".view").forEach(function (section) { section.classList.toggle("active", section.id === "view-" + view); });
  document.querySelectorAll("[data-view]").forEach(function (button) { button.classList.toggle("active", button.dataset.view === view); if (button.dataset.view === view) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current"); });
  document.getElementById("breadcrumb").textContent = titles[view] || "总览";
  if (view === "tasks") renderTasks();
  if (view === "accounts") renderAccounts();
  if (view === "logs") renderLogs();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-view]").forEach(function (button) { button.addEventListener("click", function () { setView(button.dataset.view); }); });
document.querySelectorAll("[data-go]").forEach(function (button) { button.addEventListener("click", function () { setView(button.dataset.go); }); });
window.addEventListener("hashchange", function () { setView(window.location.hash.slice(1), false); });
setView(window.location.hash.slice(1) || "overview", false);
const today = new Date();
document.getElementById("today-date").textContent = today.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" });

document.querySelectorAll("[data-comment-filter]").forEach(function (button) {
  button.addEventListener("click", function () {
    activeCommentFilter = button.dataset.commentFilter;
    document.querySelectorAll("[data-comment-filter]").forEach(function (candidate) { candidate.classList.toggle("active", candidate === button); candidate.setAttribute("aria-pressed", String(candidate === button)); });
    renderComments(commentsData);
  });
});

function updateTaskFields() {
  const form = document.getElementById("task-form");
  const kind = form.elements.kind.value;
  const needsTarget = ["comment", "reply", "message"].includes(kind);
  const commentIdField = document.getElementById("comment-id-field");
  form.elements.target.required = needsTarget;
  commentIdField.hidden = kind !== "reply";
  form.elements.commentId.required = kind === "reply";
}

document.getElementById("task-kind").addEventListener("change", updateTaskFields);
updateTaskFields();

document.getElementById("task-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const message = document.getElementById("task-message");
  const payload = Object.fromEntries(form.entries());
  if (!payload.accountId) delete payload.accountId;
  try {
    const response = await fetch("/api/v1/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "无法保存任务");
    message.textContent = "已保存 dry-run 草稿，没有调用平台接口。";
    message.className = "form-message success";
    formElement.reset();
    updateTaskAccounts();
    updateTaskFields();
    await renderTasks();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "保存失败";
    message.className = "form-message error";
  }
});

document.getElementById("refresh-tasks").addEventListener("click", renderTasks);
document.getElementById("task-platform").addEventListener("change", updateTaskAccounts);
document.getElementById("new-account").addEventListener("click", function () { document.querySelector('#account-form input[name="label"]').focus(); document.getElementById("account-form-panel").scrollIntoView({ behavior: "smooth", block: "start" }); });
document.getElementById("refresh-accounts").addEventListener("click", renderAccounts);
document.getElementById("account-filter").addEventListener("change", renderAccountList);
document.getElementById("account-platform").addEventListener("change", updateAccountFields);
document.getElementById("account-session-type").addEventListener("change", updateAccountFields);
document.getElementById("account-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.getElementById("account-message");
  const button = form.querySelector('button[type="submit"]');
  const payload = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  message.textContent = "正在加密保存…";
  message.className = "form-message";
  try {
    const response = await fetch("/api/v1/accounts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "无法保存账号");
    form.elements.session.value = "";
    form.elements.label.value = "";
    form.elements.note.value = "";
    message.textContent = "登录态已加密保存，尚未验证有效性。";
    await renderAccounts();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "无法保存账号";
    message.className = "form-message error";
  } finally { button.disabled = false; }
});

function updateAccountFields() {
  const platform = document.getElementById("account-platform").value || "douyin";
  const link = document.getElementById("platform-login");
  link.href = platformLoginUrls[platform];
  link.innerHTML = "打开" + escapeHtml(platformNames[platform] || platform) + '登录页 <span aria-hidden="true">↗</span>';
  const type = document.getElementById("account-session-type").value;
  document.getElementById("session-label").textContent = type === "storage_state" ? "storageState JSON" : "Cookie 内容";
  document.getElementById("account-session").placeholder = type === "storage_state" ? '{"cookies":[…],"origins":[…]}' : "name=value; another_name=another_value";
  document.getElementById("session-help").textContent = type === "storage_state" ? "粘贴只包含选定平台域名的 storageState JSON。保存后不会回显会话原文。" : "只粘贴选定平台自己的 Cookie，请勿填写账号密码。保存后页面不会回显会话原文。";
}

async function renderAccounts() {
  try {
    const data = await getJson("/api/v1/accounts");
    accountData = data.accounts || [];
    renderAccountList();
    updateTaskAccounts();
    updateLogAccounts();
    if (document.getElementById("view-logs").classList.contains("active")) renderLogs();
  } catch (error) {
    document.getElementById("accounts-count").textContent = "无法读取账号列表";
    showToast(error.message || "无法读取账号");
  }
}

function updateTaskAccounts() {
  const select = document.getElementById("task-account");
  const current = select.value;
  const platform = document.getElementById("task-platform").value;
  select.innerHTML = '<option value="">不指定账号</option>' + accountData.filter(function (account) { return account.platform === platform; }).map(function (account) { return '<option value="' + escapeHtml(account.id) + '">' + escapeHtml(account.label) + '（未验证）</option>'; }).join("");
  if (Array.from(select.options).some(function (option) { return option.value === current; })) select.value = current;
}

function updateLogAccounts() {
  const select = document.getElementById("log-account");
  const current = select.value;
  select.innerHTML = '<option value="all">全部账号</option>' + accountData.map(function (account) { return '<option value="' + escapeHtml(account.id) + '">' + escapeHtml(platformNames[account.platform] + " · " + account.label) + '</option>'; }).join("");
  if (Array.from(select.options).some(function (option) { return option.value === current; })) select.value = current;
}

async function renderLogs() {
  try {
    const params = new URLSearchParams({ limit: "100" });
    for (const name of ["platform", "status", "account"]) {
      const value = document.getElementById("log-" + name).value;
      if (value !== "all") params.set(name === "account" ? "accountId" : name, value);
    }
    const data = await getJson("/api/v1/logs?" + params);
    const logs = data.logs || [];
    const actions = { "account.create": "新增账号", "account.delete": "删除账号", "task.create": "创建任务", "mcp.task.create": "MCP 创建任务" };
    document.getElementById("logs-count").textContent = "最近 " + logs.length + " 条记录（最多 100 条）";
    document.getElementById("log-rows").innerHTML = logs.length ? logs.map(function (log) {
      const account = accountData.find(function (item) { return item.id === log.accountId; });
      const accountName = account?.label || (log.accountId ? "已删除的账号" : "未指定账号");
      const time = new Date(log.createdAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
      return '<tr><td class="log-time">' + escapeHtml(time) + '</td><td>' + escapeHtml(actions[log.action] || log.action) + '</td><td class="log-context"><b>' + escapeHtml(platformNames[log.platform] || "工作区") + '</b><small>' + escapeHtml(accountName) + '</small></td><td><span class="sentiment ' + (log.status === "success" ? "positive" : "failed") + '">' + (log.status === "success" ? "成功" : "失败") + '</span></td><td>' + escapeHtml(log.summary) + '</td></tr>';
    }).join("") : '<tr><td colspan="5"><div class="empty-state">暂无操作记录<small>创建账号或保存任务后会在这里显示。</small></div></td></tr>';
  } catch (error) { showToast(error.message || "无法读取日志"); }
}

document.getElementById("refresh-logs").addEventListener("click", renderLogs);
["log-platform", "log-status", "log-account"].forEach(function (id) { document.getElementById(id).addEventListener("change", renderLogs); });

function renderAccountList() {
  const filter = document.getElementById("account-filter").value;
  const accounts = accountData.filter(function (account) { return filter === "all" || account.platform === filter; });
  document.getElementById("accounts-count").textContent = accountData.length + " 个已保存账号 · " + accounts.length + " 个显示中";
  document.getElementById("accounts-list").innerHTML = accounts.length ? accounts.map(function (account) {
    const platform = platformData.find(function (item) { return item.id === account.platform; });
    const date = new Date(account.updatedAt || account.createdAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    return '<article class="account-card"><div class="account-card-head">' + (platform ? platformMark(platform) : "") + '<div><h3>' + escapeHtml(account.label) + '</h3><span>' + escapeHtml(platformNames[account.platform] || account.platform) + '</span></div><span class="status-draft">未验证</span></div>' + (account.note ? '<p>' + escapeHtml(account.note) + '</p>' : '') + '<div class="account-meta"><span>' + (account.sessionType === "storage_state" ? "storageState" : "Cookie") + ' · 已加密</span><span>' + escapeHtml(date) + '</span></div><div class="account-actions"><a href="' + escapeHtml(platformLoginUrls[account.platform]) + '" target="_blank" rel="noreferrer noopener">平台登录页 ↗</a><button class="text-button delete-account" data-delete-account="' + escapeHtml(account.id) + '">删除账号</button></div><div class="delete-confirm" data-delete-confirm="' + escapeHtml(account.id) + '" hidden><span>删除账号及保存的登录态？</span><button class="row-action" data-confirm-delete="' + escapeHtml(account.id) + '">确认删除</button><button class="text-button" data-cancel-delete="' + escapeHtml(account.id) + '">取消</button></div></article>';
  }).join("") : '<div class="empty-state account-empty"><span class="account-empty-icon" aria-hidden="true">＋</span>尚未保存账号<small>添加平台账号后，登录态会加密保存在本机。</small></div>';
  document.querySelectorAll("[data-delete-account]").forEach(function (button) { button.addEventListener("click", function () { document.querySelector('[data-delete-confirm="' + button.dataset.deleteAccount + '"]').hidden = false; }); });
  document.querySelectorAll("[data-cancel-delete]").forEach(function (button) { button.addEventListener("click", function () { document.querySelector('[data-delete-confirm="' + button.dataset.cancelDelete + '"]').hidden = true; }); });
  document.querySelectorAll("[data-confirm-delete]").forEach(function (button) {
    button.addEventListener("click", async function () {
      button.disabled = true;
      try {
        const response = await fetch("/api/v1/accounts/" + encodeURIComponent(button.dataset.confirmDelete), { method: "DELETE" });
        if (!response.ok) throw new Error("无法删除账号");
        await renderAccounts();
        showToast("账号与登录态已删除");
      } catch (error) { showToast(error.message); button.disabled = false; }
    });
  });
}
document.getElementById("refresh-comments").addEventListener("click", function () { getJson("/api/v1/comments").then(function (data) { renderComments(data.comments); }).catch(function (error) { showToast(error.message); }); });
document.getElementById("copy-config").addEventListener("click", async function () {
  const text = document.getElementById("mcp-config").textContent;
  try { await navigator.clipboard.writeText(text); showToast("MCP 配置已复制"); } catch { showToast("请手动复制配置"); }
});
function showToast(text) {
  const toast = document.getElementById("toast");
  toast.textContent = text;
  toast.classList.add("show");
  setTimeout(function () { toast.classList.remove("show"); }, 2200);
}

Promise.all([getJson("/api/v1/platforms"), getJson("/api/v1/comments"), getJson("/api/v1/overview"), getJson("/api/v1/sources")]).then(function (values) {
  platformData = values[0].platforms;
  renderPlatforms();
  renderComments(values[1].comments);
  document.getElementById("metric-accounts").textContent = String(values[2].connectedAccounts);
  document.getElementById("metric-sources").textContent = String(values[3].sources.length);
  renderSources(values[3].sources);
  renderAccounts();
  renderTasks();
}).catch(function (error) { showToast(error.message || "无法连接到本地服务"); });
