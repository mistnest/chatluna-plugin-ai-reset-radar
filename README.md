# chatluna-plugin-ai-reset-radar

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

面向 **ChatLuna v2**（适配 `2.0.0-alpha.0` – `2.0.0-alpha.3+`）的 **AI 额度重置实时雷达插件**，自动监控 **OpenAI Codex** 与 **Google Gemini / Antigravity** 的官方额度重置公告、高置信度预告及实测到账信号，换算为本地时间（默认北京时间 `Asia/Shanghai`），全流程**零模型 Token 消耗**。

## 功能特性

- **证据驱动，拒绝瞎猜**：
  - **Codex（OpenAI）**：并行拉取 `codex-reset.com` 的 `/api/forecast`（官方预警引擎与置信度/预计窗口）、`/api/feed`（LLM+正则分类后的完整推文与 `banked_observations` Pro 实测到账）和 `/api/timeline`，并用 `fxtwitter` 补全长推文原文、互动数据与作者真实头像。
  - **Gemini / Antigravity（Google）**：主源 `antigravityreset.com` + `antigravityreset.org` 自动镜像兜底。
- **自动时间换算**：自动将 UTC 发布时间、正文中的 `by 4pm PST` / `tomorrow by 6pm PST` / `00:00 UTC` 等美西/世界时间，以及官方预计窗口换算为本地时区（默认北京时间）。
- **零截断全文分块翻译**：长推文按段落自动分块（≤700 字/块）免费翻译为中文，不再截断结尾关键公告。
- **多形态优雅推送**：
  - 若已安装可选插件 `chatluna-plugin-puppeteer`，自动渲染带真实头像、蓝标、完整原文+译文与本地时间窗口的 X 风格高清卡片，文字区只发精炼 4 行提要避免重复刷屏；
  - 未安装 Puppeteer 时自动无缝降级为完整纯文本消息。
- **跨平台通用**：基于 Satori 标准接口，支持 OneBot (QQ)、Discord、Telegram 等所有 ChatLuna v2 平台。
- **开箱即用防刷屏**：首次启动自动记录历史水位线，绝不把旧公告刷屏发进群；支持 48 小时新鲜度窗口与持久化去重。
- **内置群指令 + 原生 AI 工具**：
  - 群指令：`reset`（别名：`查reset`、`重置状态`、`重置了吗`、`额度重置`）；
  - ChatLuna v2 原生 AI 工具：`check_ai_reset_status`，群友直接问角色“Codex 今天 reset 了吗”即可实时核查作答。

## 安装

在 ChatLuna v2 插件市场搜索 `ai-reset-radar` 安装，或命令行安装：

```bash
yarn add chatluna-plugin-ai-reset-radar
```

如需高清卡片渲染，可一并安装官方可选渲染插件 `chatluna-plugin-puppeteer`（不安装也可正常以纯文本运行）。

## 配置说明

在 ChatLuna v2 WebUI 插件配置页中按需设置：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabledProviders.codex` | `true` | 开启 OpenAI Codex 额度重置监控 |
| `enabledProviders.gemini` | `true` | 开启 Google Gemini / Antigravity 额度重置监控 |
| `targets` | `[]` | 自动推送目标列表（填 `platform` + `channelId`，留空则仅提供手动查询与 AI 工具） |
| `pollIntervalSeconds` | `60` | 轮询间隔（秒），建议 60 秒贴合上游刷新节拍 |
| `timezone` | `Asia/Shanghai` | 本地展示与换算的 IANA 时区（默认北京时间） |
| `pushSuspected` | `true` | 是否推送高置信度官方预告与候选信号 |
| `pushBanked` | `true` | 是否推送 Codex Pro 监控账号实测到账信号 |
| `translate` | `auto` | 是否启用免费分块中文翻译（`auto` / `off`） |
| `renderCard` | `auto` | 是否在存在 Puppeteer 时附带 X 风格卡片（`auto` / `off`） |
| `freshWindowHours` | `48` | 新事件新鲜度窗口（小时） |
| `registerCommands` | `true` | 注册 `reset` / `查reset` 等群查询指令 |
| `registerTool` | `true` | 向 ChatLuna v2 注册 `check_ai_reset_status` AI 工具 |

## 本地开发与测试

```bash
npm install
npm test
```

## 数据来源与致谢

- OpenAI Codex 信号源：[codex-reset.com](https://codex-reset.com/)
- Google Gemini / Antigravity 信号源：[antigravityreset.com](https://antigravityreset.com/) / [antigravityreset.org](https://antigravityreset.org/)
- 推文全文与头像补全：[FixTweet / FxTwitter API](https://github.com/FixTweet/FxTwitter)

## License

[MIT](./LICENSE)
