import fs from 'node:fs'
import path from 'node:path'

export interface RadarState {
  version: number
  seededAt: number
  updatedAt: number
  seen: string[]
}

const MAX_SEEN = 320

export function loadState(file: string): RadarState | null {
  try {
    if (!fs.existsSync(file)) return null
    const obj = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<RadarState>
    if (obj && Array.isArray(obj.seen)) {
      return {
        version: obj.version ?? 1,
        seededAt: obj.seededAt ?? Date.now(),
        updatedAt: obj.updatedAt ?? Date.now(),
        seen: obj.seen.map(String),
      }
    }
  } catch {
    // Ignore corrupted state file; caller will re-seed cleanly
  }
  return null
}

export function saveState(file: string, state: Partial<RadarState> & { seen: string[] }): void {
  const dir = path.dirname(file)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const trimmed: RadarState = {
    version: 1,
    seededAt: state.seededAt || Date.now(),
    updatedAt: Date.now(),
    seen: [...new Set(state.seen)].slice(-MAX_SEEN),
  }
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, file)
}
