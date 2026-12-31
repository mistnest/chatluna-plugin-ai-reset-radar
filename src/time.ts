import type { MentionedTime } from './types.js'

const TZ_OFFSET_HOURS: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  Z: 0,
  PST: -8,
  PDT: -7,
  PT: -8,
  EST: -5,
  EDT: -4,
  ET: -5,
  CST: -6,
  CDT: -5,
  CT: -6,
  MST: -7,
  MDT: -6,
  MT: -7,
  JST: 9,
  KST: 9,
}

export function tzDisplayName(timezone = 'Asia/Shanghai'): string {
  if (timezone === 'Asia/Shanghai' || timezone === 'Asia/Chongqing' || timezone === 'PRC') return '北京时间'
  return timezone
}

export function formatLocalTime(
  ms: number | string,
  timezone = 'Asia/Shanghai',
  withYear = true,
): string {
  const n = typeof ms === 'number' ? ms : Date.parse(ms)
  if (!Number.isFinite(n)) return ''
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(n))
    const map: Record<string, string> = {}
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value
    }
    const hour = map.hour === '24' ? '00' : map.hour
    return withYear
      ? `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}`
      : `${map.month}-${map.day} ${hour}:${map.minute}`
  } catch {
    // Fallback to UTC+8 if an invalid timezone string is supplied
    const d = new Date(n + 8 * 3600 * 1000)
    const pad = (x: number) => String(x).padStart(2, '0')
    const base = `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
    return withYear ? `${d.getUTCFullYear()}-${base}` : base
  }
}

export function formatElapsed(ms: number, now = Date.now()): string {
  const diff = Math.max(0, now - ms)
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${Math.max(1, mins)} 分钟前`
  const hrs = Math.floor(mins / 60)
  if (hrs < 48) return `${hrs} 小时前`
  const days = (hrs / 24).toFixed(1).replace(/\.0$/, '')
  return `${days} 天前`
}

// Parse mentions like "by 4pm PST", "before 1pm PST", "tomorrow by 6pm PST", "00:00 UTC"
// and convert them to the configured local timezone anchored to the post timestamp.
export function extractMentionedTimes(
  text: string,
  announcedAtMs: number,
  timezone = 'Asia/Shanghai',
): MentionedTime[] {
  const src = String(text || '')
  if (!src) return []
  const baseMs = Number.isFinite(announcedAtMs) ? announcedAtMs : Date.now()
  const results: MentionedTime[] = []
  const seen = new Set<string>()

  const rx =
    /\b(?:(tomorrow|today)\s+)?(?:(by|before|at|around|until|after)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(PST|PDT|PT|EST|EDT|ET|UTC|GMT)\b/gi
  for (const m of src.matchAll(rx)) {
    const rel = (m[1] || '').toLowerCase()
    const prep = (m[2] || '').toLowerCase()
    let hour = Number(m[3])
    const min = m[4] != null ? Number(m[4]) : 0
    const ap = (m[5] || '').toLowerCase()
    const tz = m[6].toUpperCase()

    if (ap === 'pm' && hour < 12) hour += 12
    else if (ap === 'am' && hour === 12) hour = 0
    if (hour > 23 || min > 59) continue

    let offset = TZ_OFFSET_HOURS[tz]
    if (offset === undefined) continue
    if (tz === 'PT' || tz === 'ET') {
      const month = new Date(baseMs).getUTCMonth() + 1
      if (month >= 4 && month <= 10) offset += 1
    }

    const localAtBase = new Date(baseMs + offset * 3600 * 1000)
    let targetUtcMs =
      Date.UTC(
        localAtBase.getUTCFullYear(),
        localAtBase.getUTCMonth(),
        localAtBase.getUTCDate(),
        hour,
        min,
        0,
      ) -
      offset * 3600 * 1000

    const before = src.slice(Math.max(0, (m.index ?? 0) - 28), m.index ?? 0).toLowerCase()
    const mentionsTomorrow = rel === 'tomorrow' || /\btomorrow\b/.test(before)
    if (mentionsTomorrow) {
      targetUtcMs += 24 * 3600 * 1000
    } else if (targetUtcMs < baseMs - 6 * 3600 * 1000) {
      targetUtcMs += 24 * 3600 * 1000
    }

    const suffix = prep === 'by' || prep === 'before' || prep === 'until' ? ' 前' : ''
    const rawPhrase = m[0].trim()
    const localStr = formatLocalTime(targetUtcMs, timezone, true) + suffix
    const key = localStr + '|' + rawPhrase.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      results.push({ raw: rawPhrase, local: localStr, ms: targetUtcMs })
    }
  }
  return results
}
