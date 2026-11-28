import type { MatchLookupResponse } from '@fugluck/shared'

export const ACTIVE_MATCH_STORAGE_KEY = 'fugluck_active_match'
export const LEGACY_ACTIVE_MATCH_STORAGE_KEY = 'arcadeclash_active_match'

export type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type StoredActiveMatch =
  | { id: string; title: string; matchId: string; competitionTemplateId?: undefined }
  | { id: string; title: string; competitionTemplateId: string; matchId?: undefined }

export type MatchLookupOutcome =
  | { kind: 'loading' }
  | { kind: 'loaded'; match: MatchLookupResponse }
  | { kind: 'http-error'; status: number; message?: string }
  | { kind: 'network-error'; message?: string }

export type MatchPageViewState =
  | { kind: 'loading' }
  | { kind: 'active'; match: MatchLookupResponse }
  | { kind: 'finished'; match: MatchLookupResponse }
  | { kind: 'not-found'; message: string }
  | { kind: 'connection-error'; message: string }

export type QueueTerminalEvent =
  | { type: 'queueExpired'; message?: string }
  | { type: 'queueCancelled'; message?: string }
  | { type: 'queueError'; message?: string }

export type QueueTerminalResolution = {
  returnToPreLaunch: true
  reason: 'expired' | 'cancelled' | 'error'
  message: string
}

/**
 * Strictly parses `/game/<matchId>`. Rejects `/game`, `/game/`, and `/game/<id>/extra`.
 */
export function parseGameMatchPath(pathname: string): string | null {
  const match = pathname.match(/^\/game\/([^/]+)$/)
  if (!match) return null
  try {
    const decoded = decodeURIComponent(match[1]).trim()
    return decoded.length > 0 ? decoded : null
  } catch {
    return null
  }
}

export function buildGameMatchPath(matchId: string): string {
  return `/game/${encodeURIComponent(matchId)}`
}

export function clearActiveMatchMarker(storage: StorageLike | null | undefined): void {
  if (!storage) return
  try {
    storage.removeItem(ACTIVE_MATCH_STORAGE_KEY)
    storage.removeItem(LEGACY_ACTIVE_MATCH_STORAGE_KEY)
  } catch {
    // Ignore restricted storage surfaces.
  }
}

export function writeActiveMatchMarker(
  storage: StorageLike | null | undefined,
  marker: StoredActiveMatch | null,
): void {
  if (!storage) return
  if (!marker) {
    clearActiveMatchMarker(storage)
    return
  }
  const hasMatchId = typeof marker.matchId === 'string' && marker.matchId.trim().length > 0
  const hasCompetition =
    typeof marker.competitionTemplateId === 'string' && marker.competitionTemplateId.trim().length > 0
  // Never persist a casual match marker without a server-issued matchId.
  if (!hasMatchId && !hasCompetition) {
    clearActiveMatchMarker(storage)
    return
  }
  try {
    storage.setItem(ACTIVE_MATCH_STORAGE_KEY, JSON.stringify(marker))
  } catch {
    // A disabled storage surface should not prevent ordinary matchmaking.
  }
}

/**
 * Reads the active-match marker from sessionStorage. Any stale queued marker
 * without a `matchId` (and without `competitionTemplateId`) is cleared immediately
 * so refreshing while searching never hangs on "Restoring your active match...".
 */
export function readActiveMatchMarker(
  storage: StorageLike | null | undefined,
  isValidGameId: (id: string) => boolean,
): StoredActiveMatch | null {
  if (!storage) return null
  try {
    const raw =
      storage.getItem(ACTIVE_MATCH_STORAGE_KEY) || storage.getItem(LEGACY_ACTIVE_MATCH_STORAGE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<StoredActiveMatch>
    if (typeof value.id !== 'string' || typeof value.title !== 'string' || !isValidGameId(value.id)) {
      clearActiveMatchMarker(storage)
      return null
    }
    if (typeof value.competitionTemplateId === 'string' && value.competitionTemplateId.trim().length > 0) {
      return {
        id: value.id,
        title: value.title,
        competitionTemplateId: value.competitionTemplateId.trim(),
      }
    }
    if (typeof value.matchId === 'string' && value.matchId.trim().length > 0) {
      return {
        id: value.id,
        title: value.title,
        matchId: value.matchId.trim(),
      }
    }
    // Stale marker without a matchId (e.g. written while queued) -> clear and go to lobby.
    clearActiveMatchMarker(storage)
    return null
  } catch {
    clearActiveMatchMarker(storage)
    return null
  }
}

export function selectMatchPageState(outcome: MatchLookupOutcome): MatchPageViewState {
  if (outcome.kind === 'loading') {
    return { kind: 'loading' }
  }
  if (outcome.kind === 'http-error') {
    if (outcome.status === 404 || outcome.status === 401 || outcome.status === 403) {
      return {
        kind: 'not-found',
        message: 'This match could not be found or is not available to your account.',
      }
    }
    return {
      kind: 'connection-error',
      message: outcome.message || 'Could not load this match. Please try again.',
    }
  }
  if (outcome.kind === 'network-error') {
    return {
      kind: 'connection-error',
      message: outcome.message || 'Could not reach the server. Check your connection and try again.',
    }
  }

  const { match } = outcome
  if (match.status === 'ACTIVE' || match.status === 'CREATED') {
    return { kind: 'active', match }
  }
  return { kind: 'finished', match }
}

export function reduceQueueEvent(
  event: QueueTerminalEvent,
  storage: StorageLike | null | undefined,
): QueueTerminalResolution {
  clearActiveMatchMarker(storage)
  if (event.type === 'queueExpired') {
    return {
      returnToPreLaunch: true,
      reason: 'expired',
      message: event.message?.trim() || 'Search timed out. Please try again.',
    }
  }
  if (event.type === 'queueCancelled') {
    return {
      returnToPreLaunch: true,
      reason: 'cancelled',
      message: event.message?.trim() || 'Search cancelled.',
    }
  }
  return {
    returnToPreLaunch: true,
    reason: 'error',
    message: event.message?.trim() || 'Matchmaking could not start. Please try again.',
  }
}
