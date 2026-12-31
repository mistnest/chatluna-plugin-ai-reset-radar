import { extractMentionedTimes, formatLocalTime, tzDisplayName } from './time.js'
import { fetchAvatarDataUri } from './sources.js'
import type { ResetEvent } from './types.js'

function esc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function fmtNum(n: number | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return ''
  return n.toLocaleString('en-US')
}

function renderParagraphs(text: string, cls: string): string {
  return String(text || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p class="${cls}">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

export function buildCardHtml(
  event: ResetEvent,
  zhText: string,
  avatarDataUri: string,
  timezone = 'Asia/Shanghai',
): string {
  const tzLabel = tzDisplayName(timezone)
  const localTime = `${formatLocalTime(event.atMs, timezone, true)} ${tzLabel}`
  const title = `【${event.providerLabel} 额度重置｜${event.kindLabel}】`
  const initial = (event.authorName || 'A').slice(0, 1).toUpperCase()
  const avatarHtml = avatarDataUri
    ? `<img src="${esc(avatarDataUri)}" alt="${esc(event.authorName)}" />`
    : `<span>${esc(initial)}</span>`

  const verifiedSvg = event.verified
    ? `<svg class="badge" viewBox="0 0 24 24" aria-hidden="true"><path fill="#1d9bf0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z"/></svg>`
    : ''

  const mentioned = extractMentionedTimes(event.text, event.atMs, timezone)
  const notes: string[] = []
  if (mentioned.length) {
    notes.push(`${tzLabel}换算：${mentioned.map((x) => `${x.local}（原 ${x.raw}）`).join('；')}`)
  }
  if (event.window && Number.isFinite(event.window.startMs) && Number.isFinite(event.window.endMs)) {
    notes.push(
      `预计窗口：${formatLocalTime(event.window.startMs, timezone, true)} ～ ${formatLocalTime(event.window.endMs, timezone, true)}（${tzLabel}）`,
    )
  }

  const zhSection =
    zhText || notes.length
      ? `<section class="cn-block">
          <div class="eyebrow">中文译文与时间换算</div>
          ${zhText ? renderParagraphs(zhText, 'cn') : ''}
          ${notes.length ? `<div class="time-notes">${notes.map((n) => `<div>${esc(n)}</div>`).join('')}</div>` : ''}
        </section>`
      : ''

  const statsBits: string[] = []
  if (event.stats?.likes != null) statsBits.push(`♡ ${fmtNum(event.stats.likes)}`)
  if (event.stats?.reposts != null) statsBits.push(`↻ ${fmtNum(event.stats.reposts)}`)
  if (event.stats?.replies != null) statsBits.push(`💬 ${fmtNum(event.stats.replies)}`)

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #ffffff;
    color: #0f1419;
    font: 18px/1.68 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
    width: 720px;
  }
  article {
    width: 720px;
    padding: 34px 38px 30px;
    overflow-wrap: anywhere;
  }
  header {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 20px;
  }
  .avatar {
    width: 48px;
    height: 48px;
    flex: none;
    border-radius: 50%;
    background: #edf2f6;
    color: #3e5b6e;
    font-weight: 700;
    font-size: 20px;
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .avatar img { width: 100%; height: 100%; object-fit: cover; }
  .author { min-width: 0; }
  .by {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 700;
    font-size: 18px;
    line-height: 1.35;
  }
  .badge { width: 17px; height: 17px; flex: none; }
  .handle { font-size: 14px; color: #536471; line-height: 1.4; }
  time {
    margin-left: auto;
    font-size: 14px;
    color: #536471;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .title {
    font-size: 21px;
    font-weight: 700;
    line-height: 1.42;
    margin: 0 0 16px;
    color: #0f1419;
  }
  .reply-hint {
    font-size: 14px;
    color: #536471;
    margin: -8px 0 14px;
  }
  .para { margin: 0 0 14px; white-space: pre-wrap; color: #0f1419; }
  .cn-block {
    margin-top: 22px;
    padding-top: 16px;
    border-top: 1px solid #eff3f4;
  }
  .eyebrow {
    font-size: 12px;
    letter-spacing: 0.08em;
    color: #536471;
    margin-bottom: 10px;
  }
  .cn { margin: 0 0 12px; font-size: 17px; line-height: 1.68; color: #27323c; }
  .time-notes {
    margin-top: 14px;
    padding: 10px 14px;
    border-left: 3px solid #1d9bf0;
    background: #f7f9fa;
    border-radius: 6px;
    font-size: 15px;
    color: #27323c;
    line-height: 1.6;
  }
  footer {
    margin-top: 24px;
    padding-top: 14px;
    border-top: 1px solid #eff3f4;
    display: flex;
    align-items: center;
    gap: 18px;
    font-size: 13px;
    color: #536471;
  }
  .origin { margin-left: auto; }
</style>
</head>
<body>
  <article>
    <header>
      <div class="avatar">${avatarHtml}</div>
      <div class="author">
        <div class="by">${esc(event.authorName)}${verifiedSvg}</div>
        <div class="handle">@${esc(event.handle)}</div>
      </div>
      <time>${esc(localTime)}</time>
    </header>
    <h1 class="title">${esc(title)}</h1>
    ${event.replyTo ? `<div class="reply-hint">回复 @${esc(event.replyTo)}</div>` : ''}
    <main>${renderParagraphs(event.text || '(无正文)', 'para')}</main>
    ${zhSection}
    <footer>
      ${statsBits.map((s) => `<span>${esc(s)}</span>`).join('')}
      <span class="origin">x.com/${esc(event.handle)}</span>
    </footer>
  </article>
</body>
</html>`
}

export interface PuppeteerLike {
  page(): Promise<{
    setViewport(vp: { width: number; height: number; deviceScaleFactor?: number }): Promise<void>
    setContent(html: string, opts?: { waitUntil?: string }): Promise<void>
    $(selector: string): Promise<{ screenshot(opts?: Record<string, unknown>): Promise<Buffer | Uint8Array> } | null>
    close(): Promise<void>
  }>
}

export async function renderCardWithPuppeteer(
  puppeteer: PuppeteerLike | undefined,
  event: ResetEvent,
  zhText: string,
  timezone = 'Asia/Shanghai',
): Promise<Buffer | null> {
  if (!puppeteer || typeof puppeteer.page !== 'function') return null
  const avatar = await fetchAvatarDataUri(event).catch(() => '')
  const html = buildCardHtml(event, zhText, avatar, timezone)
  let page: Awaited<ReturnType<PuppeteerLike['page']>> | undefined
  try {
    page = await puppeteer.page()
    await page.setViewport({ width: 720, height: 1200, deviceScaleFactor: 2 })
    await page.setContent(html, { waitUntil: 'load' })
    const el = await page.$('article')
    if (!el) return null
    const raw = await el.screenshot({ type: 'jpeg', quality: 90 })
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
    return buf.length > 1000 && buf.length < 4 * 1024 * 1024 ? buf : null
  } catch {
    return null
  } finally {
    await page?.close().catch(() => {})
  }
}
