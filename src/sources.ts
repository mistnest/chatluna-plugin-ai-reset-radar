import type { FetchAllResult, FetchDeps, ResetEvent, ResetStats, ResetWindow } from './types.js'

export const CODEX_TIMELINE_URL = 'https://codex-reset.com/api/timeline'
export const CODEX_FEED_URL = 'https://codex-reset.com/api/feed'
export const CODEX_FORECAST_URL = 'https://codex-reset.com/api/forecast'
export const ANTIGRAVITY_URL = 'https://antigravityreset.com/'
export const ANTIGRAVITY_MIRROR_URL = 'https://antigravityreset.org/'

interface CodexMeta {
  confirmed?: boolean
  preview?: boolean
  explicitClaim?: boolean
  lane?: string
  tweetKind?: string
  signalType?: string
  score?: number
  isBanked?: boolean
}

type UnknownRecord = Record<string, unknown>

function isRecord(v: unknown): v is UnknownRecord {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function decodeHtml(str: string): string {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
}

function pickLongerText(a: unknown, b: unknown): string {
  const sa = String(a || '').trim()
  const sb = String(b || '').trim()
  return sb.length > sa.length ? sb : sa
}

function parseWindow(win: unknown): ResetWindow | null {
  if (!isRecord(win) || typeof win.start_at !== 'string' || typeof win.end_at !== 'string') return null
  const startMs = Date.parse(win.start_at)
  const endMs = Date.parse(win.end_at)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null
  return { label: String(win.label || ''), startMs, endMs }
}

function resolveCodexStatus(meta: CodexMeta): { kind: 'confirmed' | 'suspected'; kindLabel: string } {
  if (meta.isBanked) return { kind: 'confirmed', kindLabel: '实测到账' }
  const confirmed = meta.confirmed === true || meta.explicitClaim === true || meta.lane === 'reset_announcement'
  if (confirmed) return { kind: 'confirmed', kindLabel: '官方确认' }
  const highForecast =
    meta.signalType === 'dated_commitment' ||
    (typeof meta.score === 'number' && Number.isFinite(meta.score) && meta.score >= 80) ||
    meta.tweetKind === 'signal'
  if (highForecast) {
    const suffix =
      typeof meta.score === 'number' && Number.isFinite(meta.score)
        ? `（置信度 ${Math.round(meta.score)}%）`
        : ''
    return { kind: 'suspected', kindLabel: '官方预告' + suffix }
  }
  return { kind: 'suspected', kindLabel: '疑似信号' }
}

// Evidence-led aggregation backed directly by codex-reset.com's production
// classifier (`feed.tweets`) and alert engine (`forecast` + `timeline`).
export function normalizeCodexEvents(
  timelineData: unknown,
  feedData: unknown,
  forecastData: unknown = null,
): ResetEvent[] {
  const byId = new Map<string, ResetEvent & { _meta: CodexMeta }>()
  const fullTweetsById = new Map<string, UnknownRecord>()

  const feedTweets = isRecord(feedData) && Array.isArray(feedData.tweets) ? feedData.tweets : []
  for (const tw of feedTweets) {
    if (!isRecord(tw)) continue
    const id = String(tw.id || '').trim()
    if (id) fullTweetsById.set(id, tw)
  }

  function upsert(id: string, patch: Partial<ResetEvent> & { _meta?: CodexMeta }): void {
    const prev = byId.get(id)
    if (!prev) {
      byId.set(id, {
        id,
        key: `codex:${id}`,
        provider: 'codex',
        providerLabel: 'Codex',
        kind: 'suspected',
        kindLabel: '疑似信号',
        authorName: 'Tibo',
        handle: 'thsottiaux',
        verified: true,
        replyTo: '',
        atMs: Number.NaN,
        window: null,
        text: '',
        url: `https://x.com/thsottiaux/status/${id}`,
        stats: null,
        ...patch,
        _meta: { ...(patch._meta || {}) },
      })
      return
    }
    if (typeof patch.atMs === 'number' && Number.isFinite(patch.atMs) && (!Number.isFinite(prev.atMs) || patch.atMs < prev.atMs)) {
      prev.atMs = patch.atMs
    }
    if (patch.text) prev.text = pickLongerText(prev.text, patch.text)
    if (patch.url && !prev.url) prev.url = patch.url
    if (patch.replyTo && !prev.replyTo) prev.replyTo = patch.replyTo
    if (patch.window && !prev.window) prev.window = patch.window
    if (patch.stats && !prev.stats) prev.stats = patch.stats
    if (patch._meta) prev._meta = { ...prev._meta, ...patch._meta }
  }

  // 1. Timeline events (confirmed/window/state; summary is truncated ~180 chars)
  // Skip unverified live thread-reply chatter unless corroborated by forecast/observation
  const tlEvents = isRecord(timelineData) && Array.isArray(timelineData.events) ? timelineData.events : []
  for (const ev of tlEvents) {
    if (!isRecord(ev)) continue
    const id = String(ev.id || '').trim()
    if (!id || (ev.type !== 'reset' && ev.group !== 'reset')) continue
    if (
      ev.confirmed === false &&
      ev.source === 'live' &&
      ev.is_reply === true &&
      ev.announcement_state === 'none' &&
      ev.observation_result !== 'reset_observed'
    ) {
      continue
    }
    const atMs = Date.parse(String(ev.announced_at || ev.date || ''))
    if (!Number.isFinite(atMs)) continue
    upsert(id, {
      atMs,
      replyTo: ev.is_reply && ev.replying_to ? String(ev.replying_to) : '',
      window: parseWindow(ev.official_window),
      text: String(ev.summary || '').trim(),
      url: String(ev.url || `https://x.com/thsottiaux/status/${id}`),
      _meta: {
        confirmed:
          ev.confirmed === true ||
          (ev.confirmed !== false &&
            ev.preview !== true &&
            ev.announcement_state !== 'hinted' &&
            ev.reset_verification_status !== 'pending'),
        preview: ev.preview === true || ev.announcement_state === 'hinted',
      },
    })
  }

  // 2. Forecast alert engine (official_signal, latest_alert, tease_signal.post, latest_hint)
  if (isRecord(forecastData)) {
    const latestAlert =
      isRecord(forecastData.latest_alert) && forecastData.latest_alert.state === 'active'
        ? forecastData.latest_alert
        : null
    const teasePost =
      isRecord(forecastData.tease_signal) && isRecord(forecastData.tease_signal.post)
        ? {
            ...forecastData.tease_signal.post,
            signal_type: 'tease',
            kind: 'candidate',
          }
        : isRecord(forecastData.tease_signal)
          ? forecastData.tease_signal
          : null
    const forecastItems = [
      forecastData.official_signal,
      latestAlert,
      teasePost,
      forecastData.latest_hint,
    ].filter(isRecord)
    for (const f of forecastItems) {
      const id = String(f.tweet_id || f.id || '').trim()
      const atMs = Date.parse(String(f.at || f.source_at || ''))
      if (!id || !Number.isFinite(atMs)) continue
      const scoreObj = isRecord(f.score) ? f.score : null
      const score =
        typeof f.score === 'number'
          ? f.score
          : typeof scoreObj?.value === 'number'
            ? scoreObj.value
            : undefined
      upsert(id, {
        atMs,
        window: parseWindow(f.window || forecastData.teased_window),
        text: String(f.summary || f.text || f.quote || '').trim(),
        url: String(f.url || `https://x.com/thsottiaux/status/${id}`),
        _meta: {
          signalType:
            typeof f.signal_type === 'string'
              ? f.signal_type
              : typeof scoreObj?.band === 'string'
                ? scoreObj.band
                : undefined,
          score,
          tweetKind: typeof f.kind === 'string' ? f.kind : undefined,
        },
      })
    }
  }

  // 3. Feed tweets classified by upstream LLM+regex v7 (hydrates FULL untruncated text & stats;
  // only promotes new standalone tweets or explicit reset claims to avoid thread-reply chatter)
  for (const tw of fullTweetsById.values()) {
    const id = String(tw.id || '').trim()
    const isDirectClaim = tw.explicit_reset_claim === true || tw.tibo_lane === 'reset_announcement'
    const isStandaloneSignal = tw.is_reply !== true && (tw.kind === 'signal' || tw.kind === 'candidate')
    const isTracked = byId.has(id) || isDirectClaim || isStandaloneSignal
    if (!isTracked) continue
    const atMs = Date.parse(String(tw.at || tw.declared_at || ''))
    if (!Number.isFinite(atMs)) continue
    const stats: ResetStats = {
      likes: typeof tw.likes === 'number' && Number.isFinite(tw.likes) ? tw.likes : undefined,
      reposts: typeof tw.reposts === 'number' && Number.isFinite(tw.reposts) ? tw.reposts : undefined,
      replies: typeof tw.replies === 'number' && Number.isFinite(tw.replies) ? tw.replies : undefined,
    }
    upsert(id, {
      atMs,
      replyTo: tw.is_reply && tw.replying_to ? String(tw.replying_to) : '',
      text: String(tw.text || '').trim(),
      url: String(tw.url || `https://x.com/thsottiaux/status/${id}`),
      stats,
      _meta: {
        tweetKind: typeof tw.kind === 'string' ? tw.kind : undefined,
        lane: typeof tw.tibo_lane === 'string' ? tw.tibo_lane : undefined,
        explicitClaim: tw.explicit_reset_claim === true,
      },
    })
  }

  // 4. Top-level live feed.signal
  const topSig = isRecord(feedData) && isRecord(feedData.signal) ? feedData.signal : null
  if (topSig && topSig.active !== false) {
    const id = String(topSig.tweet_id || topSig.id || '').trim()
    const atMs = Date.parse(String(topSig.at || ''))
    if (id && Number.isFinite(atMs)) {
      upsert(id, {
        atMs,
        replyTo: topSig.is_reply && topSig.replying_to ? String(topSig.replying_to) : '',
        text: String(topSig.summary || topSig.text || '').trim(),
        url: String(topSig.url || `https://x.com/thsottiaux/status/${id}`),
        _meta: { tweetKind: typeof topSig.kind === 'string' ? topSig.kind : 'signal' },
      })
    }
  }

  // 5. Observed banked resets reaching Pro accounts
  const banked = isRecord(feedData) && Array.isArray(feedData.banked_observations) ? feedData.banked_observations : []
  for (const obs of banked) {
    if (!isRecord(obs)) continue
    const id = String(obs.id || '').trim()
    if (!id || obs.banked_state !== 'available') continue
    const atMs = Date.parse(String(obs.at || ''))
    if (!Number.isFinite(atMs)) continue
    const obsKey = `banked:${id}`
    if (byId.has(obsKey)) continue
    byId.set(obsKey, {
      id,
      key: `codex:banked:${id}`,
      provider: 'codex',
      providerLabel: 'Codex',
      kind: 'confirmed',
      kindLabel: '实测到账',
      isBanked: true,
      authorName: 'Tibo',
      handle: 'thsottiaux',
      verified: true,
      replyTo: '',
      atMs,
      window: null,
      text: String(obs.text || obs.title || '').trim(),
      url: String(obs.url || 'https://codex-reset.com/'),
      stats: null,
      _meta: { isBanked: true },
    })
  }

  const out: ResetEvent[] = []
  for (const item of byId.values()) {
    if (!Number.isFinite(item.atMs)) continue
    const status = resolveCodexStatus(item._meta)
    const { _meta, ...rest } = item
    out.push({ ...rest, ...status, score: _meta.score })
  }
  return out.sort((a, b) => b.atMs - a.atMs)
}

export function parseAntigravityHtml(html: string): ResetEvent[] {
  const out: ResetEvent[] = []
  const src = String(html || '')
  const articleRx =
    /<article[^>]*class="[^"]*announcement-card[^"]*"[^>]*data-reset-id="(\d+)"[^>]*>([\s\S]*?)<\/article>/gi
  for (const m of src.matchAll(articleRx)) {
    const id = m[1]
    const block = m[2]
    const timeM = block.match(/<time[^>]*dateTime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/i)
    const bodyM = block.match(/<p[^>]*class="[^"]*reset-post-text[^"]*"[^>]*>([\s\S]*?)<\/p>/i)
    const linkM = block.match(/href="(https?:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]+)\/status\/\d+)"/i)
    const imgM = block.match(/<img[^>]*src="([^"]+)"/i)
    const atMs = Date.parse(timeM?.[1] || '')
    if (!Number.isFinite(atMs)) continue
    const rawTimeLabel = decodeHtml((timeM?.[2] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
    const text = decodeHtml(
      (bodyM?.[1] || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
    )
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    const url = linkM ? linkM[1] : `https://x.com/_mohansolo/status/${id}`
    const handle = linkM ? linkM[2] : '_mohansolo'
    const rawAv = imgM?.[1] || ''
    const avatarUrl = rawAv.startsWith('https://')
      ? rawAv
      : rawAv.startsWith('/')
        ? 'https://antigravityreset.com' + rawAv
        : ''
    out.push({
      id,
      key: `gemini:${id}`,
      provider: 'gemini',
      providerLabel: 'Gemini / Antigravity',
      kind: 'confirmed',
      kindLabel: '官方确认',
      authorName: 'Varun Mohan',
      handle,
      avatarUrl,
      verified: true,
      replyTo: '',
      atMs,
      rawTimeLabel,
      window: null,
      text,
      url,
      stats: null,
    })
  }
  return out.sort((a, b) => b.atMs - a.atMs)
}

export async function fetchJson(url: string, timeoutMs = 9000): Promise<unknown> {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; ChatLunaAiResetRadar/0.1)',
      Accept: 'application/json',
      'Cache-Control': 'no-cache',
    },
  })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

export async function fetchText(url: string, timeoutMs = 9000): Promise<string> {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Cache-Control': 'no-cache',
    },
  })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.text()
}

export async function fetchAllSources(
  providers: { codex: boolean; gemini: boolean } = { codex: true, gemini: true },
  deps: FetchDeps = {},
): Promise<FetchAllResult> {
  const getJson = deps.fetchJson || fetchJson
  const getText = deps.fetchText || fetchText

  const [tlRes, fdRes, fcRes, agRes] = await Promise.allSettled([
    providers.codex ? getJson(CODEX_TIMELINE_URL) : Promise.resolve(null),
    providers.codex ? getJson(CODEX_FEED_URL) : Promise.resolve(null),
    providers.codex ? getJson(CODEX_FORECAST_URL) : Promise.resolve(null),
    providers.gemini ? getText(ANTIGRAVITY_URL) : Promise.resolve(''),
  ])

  const codex = providers.codex
    ? normalizeCodexEvents(
        tlRes.status === 'fulfilled' ? tlRes.value : null,
        fdRes.status === 'fulfilled' ? fdRes.value : null,
        fcRes.status === 'fulfilled' ? fcRes.value : null,
      )
    : []

  let gemini = providers.gemini && agRes.status === 'fulfilled' ? parseAntigravityHtml(agRes.value) : []
  if (providers.gemini && !gemini.length) {
    try {
      const mirrorHtml = await getText(ANTIGRAVITY_MIRROR_URL)
      gemini = parseAntigravityHtml(mirrorHtml)
    } catch {
      // Ignore mirror error
    }
  }

  return {
    codex,
    gemini,
    errors: {
      codexTimeline: tlRes.status === 'rejected' ? String(tlRes.reason?.message || tlRes.reason) : null,
      codexFeed: fdRes.status === 'rejected' ? String(fdRes.reason?.message || fdRes.reason) : null,
      codexForecast: fcRes.status === 'rejected' ? String(fcRes.reason?.message || fcRes.reason) : null,
      gemini: agRes.status === 'rejected' ? String(agRes.reason?.message || agRes.reason) : null,
    },
  }
}

export async function enrichEventFromFxTwitter(event: ResetEvent): Promise<ResetEvent> {
  if (!event || !event.handle || !/^\d{10,22}$/.test(String(event.id || ''))) return event
  try {
    const r = await fetch(
      `https://api.fxtwitter.com/${encodeURIComponent(event.handle)}/status/${event.id}`,
      {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache' },
      },
    )
    if (!r.ok) return event
    const d = (await r.json().catch(() => null)) as UnknownRecord | null
    const tw = isRecord(d?.tweet) ? d.tweet : null
    if (!tw) return event
    const next: ResetEvent = { ...event }
    if (typeof tw.text === 'string' && tw.text.trim().length > (next.text || '').length) {
      next.text = tw.text.trim()
    }
    const author = isRecord(tw.author) ? tw.author : null
    if (!next.avatarUrl && typeof author?.avatar_url === 'string' && author.avatar_url.startsWith('https://')) {
      next.avatarUrl = author.avatar_url.replace(/_normal(\.[a-z]+)$/i, '_200x200$1')
    }
    if (!next.stats) {
      next.stats = {
        likes: typeof tw.likes === 'number' && Number.isFinite(tw.likes) ? tw.likes : undefined,
        reposts: typeof tw.retweets === 'number' && Number.isFinite(tw.retweets) ? tw.retweets : undefined,
        replies: typeof tw.replies === 'number' && Number.isFinite(tw.replies) ? tw.replies : undefined,
      }
    }
    return next
  } catch {
    return event
  }
}

const avatarCache = new Map<string, { dataUri: string; until: number }>()
const AVATAR_TTL_MS = 24 * 3600 * 1000

function detectImageMime(buf: Buffer): string {
  if (!buf || buf.length < 12) return ''
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp'
  }
  return ''
}

async function downloadAvatarDataUri(url: string): Promise<string> {
  if (!url || !/^https:\/\//i.test(url)) return ''
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    if (!r.ok) return ''
    const buf = Buffer.from(await r.arrayBuffer())
    if (!buf.length || buf.length > 400000) return ''
    const mime = detectImageMime(buf)
    if (!mime) return ''
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return ''
  }
}

export async function fetchAvatarDataUri(event: ResetEvent): Promise<string> {
  const key = String(event.handle || event.provider || '').toLowerCase()
  if (!key) return ''
  const now = Date.now()
  const cached = avatarCache.get(key)
  if (cached && cached.until > now) return cached.dataUri

  const candidates: string[] = []
  if (event.avatarUrl) candidates.push(event.avatarUrl)
  if (event.handle) {
    try {
      const r = await fetch(`https://api.fxtwitter.com/${encodeURIComponent(event.handle)}`, {
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'Mozilla/5.0' },
      })
      if (r.ok) {
        const d = (await r.json().catch(() => null)) as UnknownRecord | null
        const user = isRecord(d?.user) ? d.user : null
        const av = user?.avatar_url
        if (typeof av === 'string' && av.startsWith('https://')) {
          candidates.push(av.replace(/_normal(\.[a-z]+)$/i, '_200x200$1'), av)
        }
      }
    } catch {
      // ignore
    }
  }
  if (event.provider === 'gemini') {
    candidates.push('https://antigravityreset.com/images/varun-mohan.jpg')
  }
  for (const url of [...new Set(candidates)]) {
    const uri = await downloadAvatarDataUri(url)
    if (uri) {
      avatarCache.set(key, { dataUri: uri, until: now + AVATAR_TTL_MS })
      return uri
    }
  }
  return ''
}
