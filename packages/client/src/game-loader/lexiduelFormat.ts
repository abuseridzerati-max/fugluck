export function formatLexiClock(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000))
  const mins = Math.floor(clamped / 60)
  const secs = clamped % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function formatSolveSeconds(ms: number | null): string {
  if (ms === null) return '—'
  return `${(ms / 1000).toFixed(2)}s`
}
