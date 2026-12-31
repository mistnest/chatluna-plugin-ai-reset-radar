import Schema from 'schemastery'
import type { RadarConfig } from './types.js'

export const Config: Schema<RadarConfig> = Schema.object({
  enabledProviders: Schema.object({
    codex: Schema.boolean()
      .default(true)
      .description('监控 OpenAI Codex 额度重置（对接 codex-reset.com 官方 forecast/feed/timeline 三接口）'),
    gemini: Schema.boolean()
      .default(true)
      .description('监控 Google Gemini / Antigravity 额度重置（主源 antigravityreset.com + .org 镜像兜底）'),
  }).description('监控数据源'),

  targets: Schema.array(
    Schema.object({
      platform: Schema.string()
        .default('')
        .description('平台名（可选，如 onebot、discord、telegram；留空则匹配第一个在线 bot）'),
      channelId: Schema.string()
        .required()
        .description('目标群号 / 频道 ID（如 QQ 群号 1026457465）'),
      selfId: Schema.string()
        .default('')
        .description('指定发送 Bot 账号 ID（可选，多号部署时填写）'),
    }),
  )
    .role('table')
    .default([])
    .description('自动推送目标群 / 频道列表（留空则仅提供手动查询与 AI 工具）'),

  pollIntervalSeconds: Schema.number()
    .min(30)
    .max(3600)
    .default(60)
    .description('轮询间隔（秒），建议 60 秒以贴合上游缓存节拍'),

  timezone: Schema.string()
    .default('Asia/Shanghai')
    .description('展示与换算使用的 IANA 时区（默认 Asia/Shanghai 即北京时间）'),

  pushSuspected: Schema.boolean()
    .default(true)
    .description('是否推送高置信度官方预告与候选信号（关闭后仅推送官方确认重置）'),

  pushBanked: Schema.boolean()
    .default(true)
    .description('是否推送 Codex Pro 监控账号实测到账事件（banked_observations）'),

  translate: Schema.union([
    Schema.const('auto').description('自动全文分块翻译为中文（免费，零 token）'),
    Schema.const('off').description('关闭翻译，仅保留原文'),
  ])
    .default('auto')
    .description('英文公告翻译模式'),

  renderCard: Schema.union([
    Schema.const('auto').description('若已安装 chatluna-plugin-puppeteer 则附带 X 风格高清卡片，否则自动降级为纯文本'),
    Schema.const('off').description('始终仅发送纯文本消息'),
  ])
    .default('auto')
    .description('卡片渲染模式'),

  freshWindowHours: Schema.number()
    .min(1)
    .max(168)
    .default(48)
    .description('仅推送发布时间在该小时窗口内的新事件，避免历史旧贴误报'),

  registerCommands: Schema.boolean()
    .default(true)
    .description('注册群内查询指令（reset / 查reset / 重置了吗 / 额度重置）'),

  registerTool: Schema.boolean()
    .default(true)
    .description('向 ChatLuna v2 注册原生 AI 工具 check_ai_reset_status，支持自然对话实时查询'),

  stateFile: Schema.string()
    .default('')
    .description('去重水位线状态文件路径（留空默认保存在 data/ai-reset-radar.json）'),
})
