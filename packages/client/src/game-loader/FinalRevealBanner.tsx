import { useEffect, useState } from 'react'

export const FINAL_REVEAL_HOLD_MS = 3_000

type FinalRevealBannerProps = {
  durationMs?: number
  label?: string
  onContinue: () => void
}

/**
 * Compact, non-blocking bottom banner displayed over a frozen PvP game board
 * during the 3-second Final Reveal Hold. Click-only "Continue" avoids
 * accidental skips from a player's final Enter/Space keystroke.
 */
export function FinalRevealBanner({
  durationMs = FINAL_REVEAL_HOLD_MS,
  label = 'Match Over',
  onContinue,
}: FinalRevealBannerProps) {
  const [remainingSec, setRemainingSec] = useState(() => Math.max(1, Math.ceil(durationMs / 1000)))

  useEffect(() => {
    const startedAt = Date.now()
    setRemainingSec(Math.max(1, Math.ceil(durationMs / 1000)))
    const id = window.setInterval(() => {
      const leftMs = Math.max(0, durationMs - (Date.now() - startedAt))
      setRemainingSec(Math.max(1, Math.ceil(leftMs / 1000)))
    }, 200)
    return () => window.clearInterval(id)
  }, [durationMs])

  return (
    <div className="ac-reveal-banner-wrap" role="status" aria-live="polite" data-testid="final-reveal-banner">
      <div className="ac-reveal-banner">
        <div className="ac-reveal-banner__row">
          <div className="ac-reveal-banner__copy">
            <span className="ac-reveal-banner__title">{label}</span>
            <span className="ac-reveal-banner__timer">Results in {remainingSec}s</span>
          </div>
          <button
            type="button"
            className="ac-btn ac-btn--primary ac-btn--sm ac-reveal-banner__btn"
            onClick={onContinue}
          >
            Continue
          </button>
        </div>
        <div className="ac-reveal-banner__track" aria-hidden="true">
          <div
            className="ac-reveal-banner__bar"
            style={{ animationDuration: `${durationMs}ms` }}
          />
        </div>
      </div>
    </div>
  )
}
