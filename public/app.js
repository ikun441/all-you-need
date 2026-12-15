const platformNames = { douyin: "抖音", xiaohongshu: "小红书", bilibili: "哔哩哔哩", wechat_channels: "视频号", kuaishou: "快手", weibo: "微博", xianyu: "闲鱼" };
const kindNames = { collect: "采集预览", publish: "发布内容", comment: "发表评论", reply: "回复评论", message: "发送会话消息" };
const capabilityNames = { collect_posts: "collect_posts", read_comments: "read_comments", publish_post: "publish_post", post_comment: "post_comment", reply_comment: "reply_comment", send_message: "send_message" };
const capabilityLabels = { supported: "上游支持", partial: "部分支持", reference_only: "参考", planned: "规划中", research_required: "待核验", unsupported: "无" };
const stateClass = { supported: "supported", partial: "partial", reference_only: "reference", planned: "planned", research_required: "research", unsupported: "unsupported" };
let platformData = [];
let commentsData = [];
let activeCommentFilter = "all";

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
  document.getElementById("metric-platforms").textContent = String(platformData.length);
}

function taskCard(task) {
  const label = platformNames[task.platform] || task.platform;
  const summary = task.text || task.title || task.target || "未填写内容";
  const time = new Date(task.createdAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  return '<article class="task-item"><div class="task-item-top"><span class="task-platform-label">' + escapeHtml(label) + " · " + escapeHtml(kindNames[task.kind] || task.kind) + '</span><span class="status-draft">DRY-RUN</span></div><p>' + escapeHtml(summary) + '</p><small>' + escapeHtml(time) + " · " + escapeHtml(task.note) + "</small></article>";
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
    return '<tr><td>' + escapeHtml(platformNames[comment.platform] || comment.platform) + '</td><td>' + escapeHtml(comment.author) + '</td><td class="comment-text-cell">' + escapeHtml(comment.text) + '</td><td><span class="sentiment ' + type + '">' + escapeHtml(comment.sentiment) + '</span></td><td>' + escapeHtml(comment.time) + '</td><td><button class="row-action" title="创建回复草稿" data-reply-platform="' + escapeHtml(comment.platform) + '" data-post-id="' + escapeHtml(comment.postId || "") + '" data-comment-id="' + escapeHtml(comment.id || "") + '">回复草稿</button></td></tr>';
  }).join("");
  document.getElementById("comment-count").textContent = visibleComments.length + " / " + commentsData.length + " 条示例记录";
  document.querySelectorAll("[data-reply-platform]").forEach(function (button) {
    button.addEventListener("click", function () {
      setView("tasks");
      const form = document.getElementById("task-form");
      form.elements.kind.value = "reply";
      document.getElementById("task-platform").value = button.dataset.replyPlatform;
      form.elements.target.value = button.dataset.postId || "";
      form.elements.commentId.value = button.dataset.commentId || "";
      updateTaskFields();
      form.elements.text.focus();
    });
  });
}

function renderSources(sources) {
  const labels = { mit_first: "MIT 优先", optional_sidecar: "可选 sidecar", reference_only: "接口参考", excluded: "排除" };
  const classes = { mit_first: "source-mit", optional_sidecar: "source-optional", reference_only: "source-reference", excluded: "source-excluded" };
  document.getElementById("source-cards").innerHTML = sources.map(function (source) {
    const repoUrl = "https://github.com/" + source.repo;
    const commitUrl = repoUrl + "/commit/" + source.commit;
    return '<article class="source-card"><div class="source-card-top"><div><h3>' + escapeHtml(source.name) + '</h3><small>' + escapeHtml(source.repo) + '</small></div><span class="source-disposition ' + (classes[source.disposition] || "source-reference") + '">' + (labels[source.disposition] || "参考") + '</span></div><div class="source-meta"><span class="license-pill">' + escapeHtml(source.license) + '</span><span>' + escapeHtml(source.platforms.join(" · ")) + '</span></div><p>' + escapeHtml(source.summary) + '</p>' + (source.caveat ? '<small class="source-caveat">' + escapeHtml(source.caveat) + '</small>' : '') + '<small class="source-version">版本基线：<a href="' + escapeHtml(commitUrl) + '" target="_blank" rel="noreferrer">' + escapeHtml(source.commit.slice(0, 7)) + '</a> · ' + escapeHtml(source.commitDate) + '</small><a href="' + escapeHtml(repoUrl) + '" target="_blank" rel="noreferrer">查看上游 <span>↗</span></a></article>';
  }).join("");
}

function setView(view, updateHash) {
  const titles = { overview: "总览", platforms: "平台与能力", tasks: "任务与分发", comments: "评论洞察", mcp: "MCP 接入" };
  if (!titles[view]) view = "overview";
  if (updateHash !== false && window.location.hash !== "#" + view) window.history.replaceState(null, "", "#" + view);
  document.querySelectorAll(".view").forEach(function (section) { section.classList.toggle("active", section.id === "view-" + view); });
  document.querySelectorAll("[data-view]").forEach(function (button) { button.classList.toggle("active", button.dataset.view === view); });
  document.getElementById("breadcrumb").textContent = titles[view] || "总览";
  if (view === "tasks") renderTasks();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-view]").forEach(function (button) { button.addEventListener("click", function () { setView(button.dataset.view); }); });
document.querySelectorAll("[data-go]").forEach(function (button) { button.addEventListener("click", function () { setView(button.dataset.go); }); });
window.addEventListener("hashchange", function () { setView(window.location.hash.slice(1), false); });
setView(window.location.hash.slice(1) || "overview", false);

document.querySelectorAll("[data-comment-filter]").forEach(function (button) {
  button.addEventListener("click", function () {
    activeCommentFilter = button.dataset.commentFilter;
    document.querySelectorAll("[data-comment-filter]").forEach(function (candidate) { candidate.classList.toggle("active", candidate === button); });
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
  try {
    const response = await fetch("/api/v1/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "无法保存任务");
    message.textContent = "已保存 dry-run 草稿，没有调用平台接口。";
    message.className = "form-message success";
    formElement.reset();
    updateTaskFields();
    await renderTasks();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "保存失败";
    message.className = "form-message error";
  }
});

document.getElementById("refresh-tasks").addEventListener("click", renderTasks);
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
  renderTasks();
}).catch(function (error) { showToast(error.message || "无法连接到本地服务"); });
