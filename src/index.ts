import path from 'node:path'
import Schema from 'schemastery'
import { Config } from './config.js'
import { renderCardWithPuppeteer, type PuppeteerLike } from './card.js'
import { formatBroadcastText, formatSummaryText } from './format.js'
import { enrichEventFromFxTwitter, fetchAllSources } from './sources.js'
import { loadState, saveState } from './state.js'
import { translateFreeZh } from './translate.js'
import type { FetchAllResult, RadarConfig, ResetEvent, TargetChannel } from './types.js'

export { Config } from './config.js'
export * from './types.js'
export { extractMentionedTimes, formatElapsed, formatLocalTime, tzDisplayName } from './time.js'
export { splitTranslateChunks, translateFreeZh } from './translate.js'
export {
  enrichEventFromFxTwitter,
  fetchAllSources,
  fetchAvatarDataUri,
  normalizeCodexEvents,
  parseAntigravityHtml,
} from './sources.js'
export { formatBroadcastText, formatSummaryText } from './format.js'
export { buildCardHtml, renderCardWithPuppeteer } from './card.js'
export { loadState, saveState } from './state.js'

export const name = 'chatluna-ai-reset-radar'
export const inject = {
  required: ['satori'],
  optional: ['koishi', 'puppeteer', 'tools'],
}

interface SatoriBotLike {
  platform?: string
  selfId?: string
  status?: number | string
  isOnline?: boolean
  sendMessage(channelId: string, content: unknown): Promise<unknown>
}

interface ContextLike {
  baseDir?: string
  satori?: { bots?: Iterable<SatoriBotLike> | Record<string, SatoriBotLike> }
  bots?: Iterable<SatoriBotLike> | Record<string, SatoriBotLike>
  puppeteer?: PuppeteerLike
  tools?: {
    define(tool: Record<string, unknown>): (() => void) | void
  }
  logger?(name: string): { info(...a: unknown[]): void; warn(...a: unknown[]): void }
  setTimeout(fn: () => void, ms: number): unknown
  setInterval(fn: () => void, ms: number): unknown
  on(event: string, fn: () => void): unknown
  inject(deps: string[], fn: (subCtx: ContextLike) => void): void
  command?(name: string, desc?: string): {
    alias(...names: string[]): {
      action(fn: (argv: { session?: { channelId?: string; guildId?: string } }) => Promise<string | void>): unknown
    }
  }
}

export interface RadarDeps {
  fetchAll?: (providers: { codex: boolean; gemini: boolean }) => Promise<FetchAllResult>
  enrichEvent?: (ev: ResetEvent) => Promise<ResetEvent>
  translate?: (text: string) => Promise<string>
  renderCard?: (ev: ResetEvent, zh: string) => Promise<Buffer | null>
  now?: () => number
}

function collectBots(ctx: ContextLike): SatoriBotLike[] {
  const source = ctx.satori?.bots ?? ctx.bots
  if (!source) return []
  if (Array.isArray(source)) return source
  if (typeof (source as Iterable<SatoriBotLike>)[Symbol.iterator] === 'function') {
    return [...(source as Iterable<SatoriBotLike>)]
  }
  return Object.values(source as Record<string, SatoriBotLike>)
}

function resolveBot(ctx: ContextLike, target: TargetChannel): SatoriBotLike | undefined {
  const bots = collectBots(ctx).filter((b) => typeof b?.sendMessage === 'function')
  return bots.find((b) => {
    if (target.platform && b.platform && b.platform !== target.platform) return false
    if (target.selfId && b.selfId && String(b.selfId) !== String(target.selfId)) return false
    return true
  })
}

function imageFragment(buf: Buffer): string {
  return `<img src="data:image/jpeg;base64,${buf.toString('base64')}"/>`
}

export function createRadarController(
  ctx: ContextLike,
  rawConfig: Partial<RadarConfig>,
  deps: RadarDeps = {},
) {
  const config: RadarConfig = {
    enabledProviders: {
      codex: rawConfig.enabledProviders?.codex !== false,
      gemini: rawConfig.enabledProviders?.gemini !== false,
    },
    targets: Array.isArray(rawConfig.targets) ? rawConfig.targets.filter((t) => t?.channelId) : [],
    pollIntervalSeconds: Math.max(30, Math.min(3600, Number(rawConfig.pollIntervalSeconds) || 60)),
    timezone: rawConfig.timezone || 'Asia/Shanghai',
    pushSuspected: rawConfig.pushSuspected !== false,
    pushBanked: rawConfig.pushBanked !== false,
    translate: rawConfig.translate === 'off' ? 'off' : 'auto',
    renderCard: rawConfig.renderCard === 'off' ? 'off' : 'auto',
    freshWindowHours: Math.max(1, Math.min(168, Number(rawConfig.freshWindowHours) || 48)),
    registerCommands: rawConfig.registerCommands !== false,
    registerTool: rawConfig.registerTool !== false,
    stateFile: rawConfig.stateFile || '',
  }

  const logger = ctx.logger?.(name) ?? { info: () => {}, warn: () => {} }
  const stateFile =
    config.stateFile || path.join(ctx.baseDir || process.cwd(), 'data', 'ai-reset-radar.json')
  const fetchAll = deps.fetchAll || ((p) => fetchAllSources(p))
  const enrichEvent = deps.enrichEvent || enrichEventFromFxTwitter
  const translate = deps.translate || translateFreeZh
  const nowFn = deps.now || Date.now

  let running = false
  let disposed = false

  function shouldBroadcast(ev: ResetEvent): boolean {
    if (ev.isBanked && !config.pushBanked) return false
    if (ev.kind === 'suspected' && !config.pushSuspected) return false
    return true
  }

  async function renderCardIfEnabled(ev: ResetEvent, zh: string): Promise<Buffer | null> {
    if (config.renderCard !== 'auto') return null
    if (deps.renderCard) return deps.renderCard(ev, zh)
    return renderCardWithPuppeteer(ctx.puppeteer, ev, zh, config.timezone)
  }

  async function pollOnce(): Promise<{ pushed: number; seeded: boolean }> {
    if (running || disposed || !config.targets.length) return { pushed: 0, seeded: false }
    running = true
    try {
      const { codex, gemini } = await fetchAll(config.enabledProviders)
      const all = [...codex, ...gemini].sort((a, b) => a.atMs - b.atMs)
      if (!all.length) return { pushed: 0, seeded: false }

      const existing = loadState(stateFile)
      if (!existing) {
        saveState(stateFile, { seededAt: nowFn(), seen: all.map((e) => e.key) })
        logger.info(
          'AI reset radar seeded with %d existing events (codex=%d, gemini=%d)',
          all.length,
          codex.length,
          gemini.length,
        )
        return { pushed: 0, seeded: true }
      }

      const seenSet = new Set(existing.seen)
      const now = nowFn()
      const freshWindowMs = config.freshWindowHours * 3600 * 1000
      const candidates = all.filter(
        (e) => !seenSet.has(e.key) && now - e.atMs <= freshWindowMs && shouldBroadcast(e),
      )

      const mutedOld = all.filter((e) => !seenSet.has(e.key) && !candidates.includes(e))
      if (mutedOld.length) {
        existing.seen.push(...mutedOld.map((e) => e.key))
        saveState(stateFile, existing)
      }

      let pushed = 0
      for (const rawEv of candidates) {
        if (disposed) break
        const ev = await enrichEvent(rawEv).catch(() => rawEv)
        const zh = config.translate === 'auto' ? await translate(ev.text) : ''
        const cardBuf = await renderCardIfEnabled(ev, zh)
        const text = formatBroadcastText(ev, zh, {
          hasCard: !!cardBuf,
          timezone: config.timezone,
        })

        let deliveredAny = false
        for (const target of config.targets) {
          const bot = resolveBot(ctx, target)
          if (!bot) continue
          try {
            await bot.sendMessage(target.channelId, text)
            if (cardBuf) {
              await bot.sendMessage(target.channelId, imageFragment(cardBuf)).catch(() => {})
            }
            deliveredAny = true
          } catch (err) {
            logger.warn(
              'Reset radar push failed for %s:%s: %s',
              target.platform || '*',
              target.channelId,
              err instanceof Error ? err.message : String(err),
            )
          }
        }

        if (deliveredAny) {
          existing.seen.push(ev.key)
          saveState(stateFile, existing)
          pushed++
          logger.info(
            'Broadcasted reset event %s (%s) to %d target(s) [card=%s]',
            ev.key,
            ev.kindLabel,
            config.targets.length,
            cardBuf ? 'yes' : 'no',
          )
        }
      }
      return { pushed, seeded: false }
    } catch (err) {
      logger.warn('AI reset radar poll failed: %s', err instanceof Error ? err.message : String(err))
      return { pushed: 0, seeded: false }
    } finally {
      running = false
    }
  }

  async function querySummary(): Promise<string> {
    const { codex, gemini } = await fetchAll(config.enabledProviders)
    return formatSummaryText(codex, gemini, {
      now: nowFn(),
      timezone: config.timezone,
      codex: config.enabledProviders.codex,
      gemini: config.enabledProviders.gemini,
    })
  }

  function dispose(): void {
    disposed = true
  }

  return { config, pollOnce, querySummary, dispose }
}

export function apply(ctx: ContextLike, config: RadarConfig): void {
  const controller = createRadarController(ctx, config)
  const cooldowns = new Map<string, number>()

  ctx.on('dispose', () => controller.dispose())

  if (controller.config.targets.length > 0) {
    ctx.setTimeout(() => {
      void controller.pollOnce()
    }, 15_000)
    ctx.setInterval(() => {
      void controller.pollOnce()
    }, controller.config.pollIntervalSeconds * 1000)
  }

  if (controller.config.registerCommands) {
    ctx.inject(['koishi'], (kCtx) => {
      if (typeof kCtx.command !== 'function') return
      kCtx
        .command('reset', '查询 Codex / Gemini (Antigravity) 最新额度重置状态')
        .alias('查reset', '重置状态', '重置了吗', '额度重置')
        .action(async ({ session }) => {
          const scope = String(session?.guildId || session?.channelId || 'global')
          const now = Date.now()
          if ((cooldowns.get(scope) || 0) > now) return
          cooldowns.set(scope, now + 10_000)
          try {
            return await controller.querySummary()
          } catch {
            return '拉取 AI 额度重置数据源超时，请稍后再试。'
          }
        })
    })
  }

  if (controller.config.registerTool) {
    ctx.inject(['tools'], (tCtx) => {
      if (typeof tCtx.tools?.define !== 'function') return
      tCtx.tools.define({
        name: 'check_ai_reset_status',
        description:
          '查询 OpenAI Codex 与 Google Gemini (Antigravity) 最新的官方额度重置公告、高置信度预告、预计时间窗口（已换算为本地时间）及来源链接。',
        args: Schema.object({
          provider: Schema.union(['all', 'codex', 'gemini'])
            .default('all')
            .description('查询范围：all（全部）、codex 或 gemini'),
        }),
        traits: { effect: 'read', parallel: true, authority: 'public' },
        async run(args: { provider?: 'all' | 'codex' | 'gemini' }) {
          const p = args?.provider || 'all'
          const { codex, gemini } = await fetchAllSources({
            codex: p !== 'gemini' && controller.config.enabledProviders.codex,
            gemini: p !== 'codex' && controller.config.enabledProviders.gemini,
          })
          return {
            text: formatSummaryText(codex, gemini, {
              timezone: controller.config.timezone,
              codex: p !== 'gemini' && controller.config.enabledProviders.codex,
              gemini: p !== 'codex' && controller.config.enabledProviders.gemini,
            }),
          }
        },
      })
    })
  }
}
