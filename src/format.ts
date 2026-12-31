import { extractMentionedTimes, formatElapsed, formatLocalTime, tzDisplayName } from './time.js'
import type { ResetEvent } from './types.js'

export interface BroadcastFormatOptions {
  hasCard?: boolean
  timezone?: string
}

export function formatBroadcastText(
  event: ResetEvent,
  zhText = '',
  opts: BroadcastFormatOptions = {},
): string {
  const tz = opts.timezone || 'Asia/Shanghai'
  const tzLabel = tzDisplayName(tz)
  const hasCard = opts.hasCard === true
  const lines = [`【${event.providerLabel} 额度重置｜${event.kindLabel}】`]
  const localPub = formatLocalTime(event.atMs, tz, true)
  const rawHint = event.rawTimeLabel ? ` ← 原 ${event.rawTimeLabel}` : ''
  lines.push(`发布时间：${localPub}（${tzLabel}${rawHint}）`)

  const mentioned = extractMentionedTimes(event.text, event.atMs, tz)
  if (mentioned.length) {
    lines.push(`换算时间：${mentioned.map((x) => `${x.local}（原文 ${x.raw}）`).join('；')}`)
  }
  if (event.window && Number.isFinite(event.window.startMs) && Number.isFinite(event.window.endMs)) {
    const s = formatLocalTime(event.window.startMs, tz, true)
    const e = formatLocalTime(event.window.endMs, tz, true)
    const lbl = event.window.label ? ` ← 原文 ${event.window.label}` : ''
    lines.push(`预计窗口：${s} ～ ${e}（${tzLabel}${lbl}）`)
  }

  if (!hasCard) {
    if (event.text) {
      const prefix = event.replyTo ? `原文（回复 @${event.replyTo}）：` : '原文：'
      lines.push(prefix + event.text.replace(/\s*\n+\s*/g, ' '))
    }
    if (zhText) {
      lines.push(`译文：${zhText.replace(/\s*\n+\s*/g, ' ')}`)
    }
  }
  lines.push(`来源：${event.url}`)
  return lines.join('\n')
}

export function formatSummaryText(
  codexEvents: ResetEvent[],
  geminiEvents: ResetEvent[],
  opts: { now?: number; timezone?: string; codex?: boolean; gemini?: boolean } = {},
): string {
  const now = opts.now ?? Date.now()
  const tz = opts.timezone || 'Asia/Shanghai'
  const tzLabel = tzDisplayName(tz)
  const lines = [`【AI 额度重置速览（${tzLabel}）】`]

  if (opts.codex !== false) {
    const latestConfirmed = codexEvents.find((e) => e.kind === 'confirmed' && !e.isBanked)
    const latestForecast = codexEvents.find(
      (e) => e.kind === 'suspected' && (!latestConfirmed || e.atMs >= latestConfirmed.atMs),
    )
    lines.push('• Codex（OpenAI）')
    if (latestConfirmed) {
      const m = extractMentionedTimes(latestConfirmed.text, latestConfirmed.atMs, tz)[0]
      const extra = m ? `，${m.local}` : ''
      lines.push(
        `  - 最近确认：${formatLocalTime(latestConfirmed.atMs, tz, false)}（${formatElapsed(latestConfirmed.atMs, now)}${extra}）`,
      )
      if (!latestForecast) lines.push(`  - 来源：${latestConfirmed.url}`)
    } else {
      lines.push('  - 最近确认：暂未拉取到记录')
    }
    if (latestForecast) {
      const win =
        latestForecast.window && Number.isFinite(latestForecast.window.endMs)
          ? `，窗口截止 ${formatLocalTime(latestForecast.window.endMs, tz, false)}`
          : ''
      const snippet = latestForecast.text.replace(/\s+/g, ' ').slice(0, 64)
      lines.push(
        `  - 最新动态（${latestForecast.kindLabel}）：${formatLocalTime(latestForecast.atMs, tz, false)} — "${snippet}"${win}`,
      )
      lines.push(`  - 来源：${latestForecast.url}`)
    }
  }

  if (opts.gemini !== false) {
    const latestGemini = geminiEvents[0]
    lines.push('• Gemini / Antigravity（Google）')
    if (latestGemini) {
      lines.push(
        `  - 最近重置：${formatLocalTime(latestGemini.atMs, tz, false)}（${formatElapsed(latestGemini.atMs, now)}）`,
      )
      lines.push(`  - 来源：${latestGemini.url}`)
    } else {
      lines.push('  - 最近重置：暂未拉取到记录')
    }
  }

  return lines.join('\n')
}
