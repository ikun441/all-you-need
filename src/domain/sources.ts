export type SourceLicense = "MIT" | "Apache-2.0" | "GPL-2.0" | "GPL-3.0 (README claim)" | "Unlicensed";
export type SourceDisposition = "mit_first" | "optional_sidecar" | "reference_only" | "excluded";

export interface SourceProject {
  id: string;
  name: string;
  repo: string;
  commit: string;
  commitDate: string;
  license: SourceLicense;
  disposition: SourceDisposition;
  platforms: string[];
  summary: string;
  caveat?: string;
}

export const sourceProjects: SourceProject[] = [
  {
    id: "catbus", name: "catbus", repo: "cv-cat/catbus", commit: "bb994501c4945376bbcc78cd860e4a24cfcc09e9", commitDate: "2026-12-11", license: "MIT", disposition: "mit_first",
    platforms: ["抖音", "小红书", "哔哩哔哩", "快手", "微博", "闲鱼"],
    summary: "多平台 CLI、Agent 命令和采集/发布能力，适合作为协议与统一数据模型参考。",
    caveat: "README 另有“仅学习研究”声明；MIT 文件与该声明对用途的表述不完全一致，投入商用前应向作者确认。",
  },
  {
    id: "douyin-cli", name: "douyin-cli", repo: "CipherNoct/douyin-cli", commit: "f9b73666ed1b24fcbbf208ed81b24acc3ff47688", commitDate: "2026-11-13", license: "MIT", disposition: "mit_first",
    platforms: ["抖音"], summary: "有评论读取、顶层评论和按评论 ID 回复；通过本地浏览器/Bridge 操作。",
  },
  {
    id: "open-media-crawl", name: "OpenMediaCrawl", repo: "Tommyapi/OpenMediaCrawl", commit: "cd69576e9b5609654bbbeefdae738e0e1f13eff8", commitDate: "2026-11-01", license: "MIT", disposition: "mit_first",
    platforms: ["抖音", "小红书", "哔哩哔哩", "快手", "微博"],
    summary: "采集任务和 Web UI，覆盖内容及评论读取。",
    caveat: "项目包含 catbus 来源代码并提及无许可证的 BilibiliApis 等上游；复用前需审查具体文件来源和依赖。",
  },
  {
    id: "wx-channel", name: "wx_channel", repo: "nobiyou/wx_channel", commit: "e73a23945c4d378d788a155406648ee825767f7b", commitDate: "2026-11-17", license: "MIT", disposition: "mit_first",
    platforms: ["视频号"], summary: "视频号内容、评论列表和分页回复采集；未发现发评论能力。",
  },
  {
    id: "kuaishou-grow-assistant", name: "KwaiGrow-Assistant", repo: "niuhuoshan/KwaiGrow-Assistant", commit: "7a0b2136f341d20d02916fa3bf5d9ce3ac9a5060", commitDate: "2026-03-14", license: "MIT", disposition: "reference_only",
    platforms: ["快手"], summary: "Playwright/Chrome 驱动的顶层评论 PoC。",
    caveat: "规模较小，属于浏览器自动化，不是稳定的逆向 API 或已验证的回复接口。",
  },
  {
    id: "weibo-sdk", name: "weibo SDK", repo: "node-modules/weibo", commit: "6c5c713f4d56107ed6b1a5c3d1d8ec7b2c21a00b", commitDate: "2014-02-08", license: "MIT", disposition: "reference_only",
    platforms: ["微博"], summary: "旧版 SDK 文档包含评论创建和回复方法。",
    caveat: "文档属于 2011–2014 年一代接口，当前开放平台权限和端点未验证。",
  },
  {
    id: "pyxianyu", name: "pyxianyu", repo: "DoLovya/pyxianyu", commit: "6d666037df8d007443c0d8a83df0b928b57d9a0b", commitDate: "2026-08-23", license: "MIT", disposition: "mit_first",
    platforms: ["闲鱼"], summary: "商品与交易会话消息能力；会话消息不是公开帖子评论。",
    caveat: "项目自身说明偏学习和个人自动化用途，真实接入前需评估账号与平台规则。",
  },
  {
    id: "xiaohongshu-mcp", name: "xiaohongshu-mcp", repo: "xpzouying/xiaohongshu-mcp", commit: "9aa836622fd496c74d2fe04c38c0a8be082e59f5", commitDate: "2026-12-12", license: "Apache-2.0", disposition: "optional_sidecar",
    platforms: ["小红书"], summary: "MCP 上游包含发表评论和回复评论工具。",
    caveat: "非 MIT；如纳入需保留 Apache-2.0 许可和 NOTICE 等要求。",
  },
  {
    id: "matrix-media", name: "MatrixMedia", repo: "hanliang97/MatrixMedia", commit: "f2064512415fd7364f82d2945d550a3bf4be8296", commitDate: "2026-12-14", license: "GPL-2.0", disposition: "reference_only",
    platforms: ["抖音", "视频号", "快手"], summary: "多平台评论读取与回复的 GPL 项目，可用于观察能力边界。",
    caveat: "仅作接口与能力参考；不复制源码，也不作为运行依赖。GPL-2.0-only 代码不能直接并入 GPL-3.0-or-later 项目。",
  },
  {
    id: "bilibili-apis", name: "BilibiliApis", repo: "cv-cat/BilibiliApis", commit: "0234d8188b40314d011358d60424bb88fd291a1f", commitDate: "2026-10-07", license: "Unlicensed", disposition: "excluded",
    platforms: ["哔哩哔哩"], summary: "有 B 站接口实现和评论写入能力。",
    caveat: "仓库未声明许可证，不复制或分发其代码；优先采用许可清晰的 catbus 适配器。",
  },
  {
    id: "xianyu-mcp-server", name: "xianyu-mcp-server", repo: "DoLovya/xianyu-mcp-server", commit: "0c5ab05892370ad01947120ed802a6c225c886e5", commitDate: "2026-08-24", license: "GPL-3.0 (README claim)", disposition: "reference_only",
    platforms: ["闲鱼"], summary: "商品和交易会话消息 MCP 工具。",
    caveat: "仅作交易会话接口参考；README 声明 GPL-3.0，但 GitHub license metadata 为 NOASSERTION，需复核；不并入代码。",
  },
];
