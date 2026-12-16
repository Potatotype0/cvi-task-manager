/** Pure part of the split-task feature, apart from the API so tests can load it. */
export type Parts = Record<string, string>

/** Keep only the parts that were typed, for the doers that are still on the task. */
export function cleanParts(parts: Parts, doers: string[]): Parts {
  const out: Parts = {}
  for (const id of doers) {
    const v = (parts[id] ?? '').trim()
    if (v) out[id] = v.slice(0, 500)
  }
  return out
}

