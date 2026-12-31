import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  buildCardHtml,
  createRadarController,
  extractMentionedTimes,
  formatBroadcastText,
  formatLocalTime,
  formatSummaryText,
  normalizeCodexEvents,
  parseAntigravityHtml,
  splitTranslateChunks,
} from '../lib/index.js'

test('1. formats timestamps accurately in Asia/Shanghai and custom IANA timezones', () => {
  assert.equal(formatLocalTime('2026-12-28T23:32:02.000Z', 'Asia/Shanghai', true), '2026-12-29 07:32')
  assert.equal(formatLocalTime('2026-12-28T21:11:06.000Z', 'Asia/Shanghai', true), '2026-12-29 05:11')
  assert.equal(formatLocalTime('2026-12-29T00:58:05.000Z', 'Asia/Shanghai', false), '12-29 08:58')
  assert.equal(formatLocalTime('2026-12-28T23:32:02.000Z', 'UTC', true), '2026-12-28 23:32')
})

test('2. converts in-text PST/UTC/tomorrow mentions to local time', () => {
  const r1 = extractMentionedTimes(
    "We're going to ship a reset by 4pm PST. Enjoy.",
    Date.parse('2026-12-28T23:32:02.000Z'),
    'Asia/Shanghai',
  )
  assert.equal(r1.length, 1)
  assert.equal(r1[0].local, '2026-12-29 08:00 前')

  const r2 = extractMentionedTimes(
    'Second reset landing tomorrow by 4pm PST.',
    Date.parse('2026-12-26T22:33:59.000Z'),
    'Asia/Shanghai',
  )
  assert.equal(r2[0].local, '2026-12-28 08:00 前')

  const r3 = extractMentionedTimes(
    "OK. We're going, will be propagated by 6pm PST.",
    Date.parse('2026-12-30T01:37:03.000Z'),
    'Asia/Shanghai',
  )
  assert.equal(r3[0].local, '2026-12-30 10:00 前')
})

test('3. uses upstream forecast+feed classifiers, preserves full 1155-char tweet, filters chatter', () => {
  const fullEssay =
    "I want to say that we’re sorry.\n\nThe amount of stuff we shipped in December is something we should have been way more transparent about. Shipping GPT-6.3 Astra, native audio and video understanding, Persistent mode in Codex, Skydive, GPT-Live-1.2 and GPT-Ada all within a couple of weeks was excessive. Whatever our reasons were.\n\nWe gave you 3X the usage on Astra. I then noticed that number was going down as you used it and intervened on several occasions.\n\nYou shouldn’t have to turn on notifications on X to understand whether you’re going to bed tonight. I don’t think that’s right and you deserve a better developer experience.\n\nMany of you have asked how this happened. Humans here decide when to reset your rate limits. In this particular case, that human was me.\n\nHaving reviewed the logs, I can confirm the rate limit worked exactly as intended until I disabled it.\n\nI know some of you trust me less now when I say that was the last reset of the year. I get it and an apology won’t fix that alone. In the interest of full transparency, at the time of announcing the last reset of the year, I had already scheduled another one. See you tomorrow."

  const timeline = {
    events: [
      {
        id: '2138488687654748540',
        type: 'reset',
        group: 'reset',
        confirmed: false,
        preview: false,
        reset_verification_status: 'pending',
        announced_at: '2026-12-31T04:13:28.000Z',
        summary: fullEssay.slice(0, 180),
        url: 'https://x.com/thsottiaux/status/2138488687654748540',
      },
    ],
  }
  const feed = {
    tweets: [
      {
        id: '2138488687654748540',
        kind: 'candidate',
        tibo_lane: 'reset_related',
        explicit_reset_claim: false,
        at: '2026-12-31T04:13:28.000Z',
        text: fullEssay,
        likes: 3940,
        reposts: 294,
        replies: 891,
      },
      {
        id: '2138509895813218755',
        kind: 'signal',
        is_reply: true,
        tibo_lane: 'reset_related',
        explicit_reset_claim: false,
        at: '2026-12-31T05:37:45.000Z',
        text: 'Also, used to love watching your stream. Thanks for all the great hours of fun.',
      },
      { id: '2138427656140116438', kind: 'other', at: '2026-12-31T00:10:57.000Z', text: 'Not today, not today' },
      { id: '2138418160546218012', kind: 'limits', at: '2026-12-30T23:00:00.000Z', text: 'Luna is cheap' },
      {
        id: '2138086935554113935',
        kind: 'candidate',
        tibo_lane: 'reset_announcement',
        explicit_reset_claim: true,
        at: '2026-12-30T01:37:03.000Z',
        text: "OK. We're going, will be propagated by 6pm PST.",
      },
    ],
    banked_observations: [
      {
        id: '2125832350203148130',
        banked_state: 'available',
        at: '2026-11-26T06:01:43.000Z',
        text: 'Banked reset observed on Pro accounts.',
      },
    ],
  }
  const forecast = {
    official_signal: {
      tweet_id: '2138488687654748540',
      at: '2026-12-31T04:13:28.000Z',
      summary: fullEssay.slice(0, 200),
      kind: 'signal',
      signal_type: 'dated_commitment',
      score: { band: 'dated_commitment', value: 93 },
      window: {
        label: 'end of Wednesday',
        start_at: '2026-12-31T04:13:28.000Z',
        end_at: '2026-12-31T07:59:59.999Z',
      },
    },
  }

  const list = normalizeCodexEvents(timeline, feed, forecast)
  assert.deepEqual(
    list.map((e) => e.key),
    ['codex:2138488687654748540', 'codex:2138086935554113935', 'codex:banked:2125832350203148130'],
  )
  assert.equal(list[0].text.length, fullEssay.length)
  assert.ok(list[0].text.endsWith('See you tomorrow.'))
  assert.equal(list[0].kindLabel, '官方预告（置信度 93%）')
  assert.equal(list[1].kindLabel, '官方确认')
  assert.equal(list[2].kindLabel, '实测到账')

  const chunks = splitTranslateChunks(fullEssay, 700)
  assert.ok(chunks.length >= 2)
  assert.ok(chunks.at(-1).includes('See you tomorrow.'))
})

test('4. parses Antigravity HTML announcement cards accurately', () => {
  const html = `
    <article class="announcement-card paper-card" data-reset-id="2137657618319728735">
      <div class="announcement-meta"><time dateTime="2026-12-28T21:11:06.000Z">Dec 28, 2026, 13:11 PST</time></div>
      <div class="announcement-body"><p class="reset-post-text">Resetting Gemini quota again for all Antigravity users! &amp; Happy holidays!</p></div>
      <div class="announcement-footer"><a href="https://x.com/_mohansolo/status/2137657618319728735">View post</a></div>
    </article>
  `
  const list = parseAntigravityHtml(html)
  assert.equal(list.length, 1)
  assert.equal(list[0].key, 'gemini:2137657618319728735')
  assert.equal(list[0].kindLabel, '官方确认')
  assert.ok(list[0].text.includes('& Happy holidays!'))
})

test('5. formats concise header with card, full text fallback without card, and renders clean HTML card', () => {
  const ev = {
    id: '2138488687654748540',
    key: 'codex:2138488687654748540',
    provider: 'codex',
    providerLabel: 'Codex',
    kind: 'suspected',
    kindLabel: '官方预告（置信度 93%）',
    authorName: 'Tibo',
    handle: 'thsottiaux',
    verified: true,
    atMs: Date.parse('2026-12-31T04:13:28.000Z'),
    window: {
      label: 'end of Wednesday',
      startMs: Date.parse('2026-12-31T04:13:28.000Z'),
      endMs: Date.parse('2026-12-31T07:59:59.999Z'),
    },
    text: 'I had already scheduled another one. See you tomorrow.',
    url: 'https://x.com/thsottiaux/status/2138488687654748540',
    stats: { likes: 4717, reposts: 336, replies: 1050 },
  }

  const withCard = formatBroadcastText(ev, '我已经安排了另一次重置。明天见。', { hasCard: true })
  assert.ok(withCard.includes('2026-12-31 15:59'))
  assert.equal(withCard.includes('原文：'), false)

  const noCard = formatBroadcastText(ev, '我已经安排了另一次重置。明天见。', { hasCard: false })
  assert.ok(noCard.includes('原文：I had already scheduled another one.'))
  assert.ok(noCard.includes('译文：我已经安排了另一次重置。明天见。'))

  const html = buildCardHtml(ev, '我已经安排了另一次重置。明天见。', '', 'Asia/Shanghai')
  assert.ok(html.includes('4,717'))
  assert.ok(html.includes('2026-12-31 12:13 北京时间'))
  assert.ok(html.includes('我已经安排了另一次重置。明天见。'))

  const summary = formatSummaryText([ev], [], { now: Date.parse('2026-12-31T05:00:00.000Z') })
  assert.ok(summary.includes('官方预告（置信度 93%）'))
})

test('6. controller seeds watermark on first run, broadcasts new events once across Satori targets, and deduplicates', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatluna-reset-radar-'))
  const stateFile = path.join(tmpDir, 'state.json')
  const sent = []
  const now = Date.now()

  let feedState = {
    codex: [
      {
        id: '100',
        key: 'codex:100',
        provider: 'codex',
        providerLabel: 'Codex',
        kind: 'confirmed',
        kindLabel: '官方确认',
        authorName: 'Tibo',
        handle: 'thsottiaux',
        verified: true,
        atMs: now - 3600_000,
        window: null,
        text: 'old reset',
        url: 'https://x.com/thsottiaux/status/100',
        stats: null,
      },
    ],
    gemini: [],
    errors: { codexTimeline: null, codexFeed: null, codexForecast: null, gemini: null },
  }

  const mockCtx = {
    baseDir: tmpDir,
    satori: {
      bots: [
        {
          platform: 'onebot',
          selfId: '3335620089',
          async sendMessage(channelId, content) {
            sent.push({ channelId, content })
          },
        },
      ],
    },
    setTimeout() {},
    setInterval() {},
    on() {},
    inject() {},
  }

  const controller = createRadarController(
    mockCtx,
    {
      targets: [
        { platform: 'onebot', channelId: '563088876' },
        { platform: 'onebot', channelId: '1026457465' },
      ],
      stateFile,
    },
    {
      fetchAll: async () => feedState,
      enrichEvent: async (ev) => ev,
      translate: async () => '明天见',
      renderCard: async () => Buffer.from('fake-jpeg-bytes'),
      now: () => now,
    },
  )

  // Tick 1: first run seeds watermark only
  const r1 = await controller.pollOnce()
  assert.deepEqual(r1, { pushed: 0, seeded: true })
  assert.equal(sent.length, 0)

  // Tick 2: brand new event arrives -> pushed to both targets (text + card each = 4 sends)
  feedState = {
    ...feedState,
    codex: [
      {
        id: '101',
        key: 'codex:101',
        provider: 'codex',
        providerLabel: 'Codex',
        kind: 'suspected',
        kindLabel: '官方预告（置信度 93%）',
        authorName: 'Tibo',
        handle: 'thsottiaux',
        verified: true,
        atMs: now - 30_000,
        window: null,
        text: 'See you tomorrow.',
        url: 'https://x.com/thsottiaux/status/101',
        stats: null,
      },
      ...feedState.codex,
    ],
  }
  const r2 = await controller.pollOnce()
  assert.deepEqual(r2, { pushed: 1, seeded: false })
  assert.equal(sent.length, 4)
  assert.equal(sent[0].channelId, '563088876')
  assert.ok(String(sent[1].content).startsWith('<img src="data:image/jpeg;base64,'))

  // Tick 3: deduplicated
  const r3 = await controller.pollOnce()
  assert.deepEqual(r3, { pushed: 0, seeded: false })
  assert.equal(sent.length, 4)

  const summary = await controller.querySummary()
  assert.ok(summary.includes('Codex'))

  fs.rmSync(tmpDir, { recursive: true, force: true })
})
