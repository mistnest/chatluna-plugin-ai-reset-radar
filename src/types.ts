export type ResetProvider = 'codex' | 'gemini'

export type ResetKind = 'confirmed' | 'suspected'

export interface ResetWindow {
  label: string
  startMs: number
  endMs: number
}

export interface ResetStats {
  likes?: number
  reposts?: number
  replies?: number
}

export interface ResetEvent {
  id: string
  key: string
  provider: ResetProvider
  providerLabel: string
  kind: ResetKind
  kindLabel: string
  isBanked?: boolean
  score?: number
  authorName: string
  handle: string
  avatarUrl?: string
  verified: boolean
  replyTo?: string
  atMs: number
  rawTimeLabel?: string
  window: ResetWindow | null
  text: string
  url: string
  stats: ResetStats | null
}

export interface MentionedTime {
  raw: string
  local: string
  ms: number
}

export interface TargetChannel {
  platform?: string
  channelId: string
  selfId?: string
}

export interface RadarConfig {
  enabledProviders: {
    codex: boolean
    gemini: boolean
  }
  targets: TargetChannel[]
  pollIntervalSeconds: number
  timezone: string
  pushSuspected: boolean
  pushBanked: boolean
  translate: 'auto' | 'off'
  renderCard: 'auto' | 'off'
  freshWindowHours: number
  registerCommands: boolean
  registerTool: boolean
  stateFile?: string
}

export interface FetchAllResult {
  codex: ResetEvent[]
  gemini: ResetEvent[]
  errors: {
    codexTimeline: string | null
    codexFeed: string | null
    codexForecast: string | null
    gemini: string | null
  }
}

export interface FetchDeps {
  fetchJson?: (url: string, timeoutMs?: number) => Promise<unknown>
  fetchText?: (url: string, timeoutMs?: number) => Promise<string>
}
