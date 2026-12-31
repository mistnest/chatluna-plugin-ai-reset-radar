export function splitTranslateChunks(text: string, maxLen = 700): string[] {
  const paras = String(text || '')
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean)
  const chunks: string[] = []
  let cur = ''
  for (const p of paras) {
    if (p.length > maxLen) {
      if (cur) {
        chunks.push(cur)
        cur = ''
      }
      for (let i = 0; i < p.length; i += maxLen) chunks.push(p.slice(i, i + maxLen))
      continue
    }
    const next = cur ? cur + '\n\n' + p : p
    if (next.length > maxLen && cur) {
      chunks.push(cur)
      cur = p
    } else {
      cur = next
    }
  }
  if (cur) chunks.push(cur)
  return chunks
}

async function translateChunkZh(chunk: string): Promise<string> {
  const q = encodeURIComponent(chunk)
  const r = await fetch(
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${q}`,
    {
      signal: AbortSignal.timeout(5500),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    },
  )
  if (!r.ok) return ''
  const data = (await r.json()) as unknown[]
  if (!Array.isArray(data?.[0])) return ''
  return (data[0] as unknown[])
    .map((seg) => (Array.isArray(seg) ? String(seg[0] || '') : ''))
    .join('')
    .trim()
}

export async function translateFreeZh(text: string): Promise<string> {
  const clean = String(text || '')
    .replace(/https?:\/\/t\.co\/\S+/gi, '')
    .trim()
  if (!clean || /^[\u4e00-\u9fff\s\d，。！？、：；“”‘’（）().,!?-]+$/.test(clean)) return ''
  try {
    const chunks = splitTranslateChunks(clean, 700).slice(0, 6)
    const out: string[] = []
    for (const chunk of chunks) {
      const zh = await translateChunkZh(chunk)
      if (zh) out.push(zh)
    }
    return out.join('\n\n').trim()
  } catch {
    return ''
  }
}
