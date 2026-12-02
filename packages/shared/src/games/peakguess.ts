export const PEAKGUESS_GAME_ID = "peakguess" as const;
export const PEAKGUESS_ROUNDS = 5;
export const PEAKGUESS_ROUND_MS = 15_000;
export const PEAKGUESS_REVEAL_MS = 3_500;
export const PEAKGUESS_DEFAULT_LOCALE = "en" as const;
export const PEAKGUESS_MAX_ROUND_POINTS = 1_000;
export const PEAKGUESS_MAGNITUDE_MAX_PCT_ERROR = 0.75;
export const PEAKGUESS_YEAR_MAX_ERROR_YEARS = 100;

export type PeakGuessCategory = "cities" | "mountains" | "rivers" | "history";

export type PeakGuessScoringMode = "magnitude" | "year";

export type PeakGuessSeat = "p1" | "p2";

export type PeakGuessPhase = "guessing" | "reveal" | "ended";

export type PeakGuessEndReason = "completed" | "forfeit" | "disconnect";

/**
 * Sanitized prompt sent to clients during active guessing.
 * Deliberately omits `answer` and `wikidataId` so true values never appear on the wire before lock.
 * `min`, `max`, and `step` are category-wide bounds (identical for every prompt in the category).
 */
export type PeakGuessPromptPublic = {
  id: string;
  category: PeakGuessCategory;
  categoryLabel: string;
  prompt: string;
  entity: string;
  region: string;
  unit: string;
  scoringMode: PeakGuessScoringMode;
  min: number;
  max: number;
  step: number;
};

export type PeakGuessPlayerRoundDetail = {
  guess: number | null;
  points: number;
  responseTimeMs: number;
  delta: number | null;
  pctError: number | null;
};

export type PeakGuessRoundReveal = {
  roundIndex: number;
  prompt: PeakGuessPromptPublic;
  trueAnswer: number;
  p1: PeakGuessPlayerRoundDetail;
  p2: PeakGuessPlayerRoundDetail;
};

export type PeakGuessPlayerSummary = {
  seat: PeakGuessSeat;
  username: string;
  totalScore: number;
  totalResponseMs: number;
  altitudeMeters: number;
  forfeited: boolean;
};

export type PeakGuessStatePayload = {
  matchId: string;
  gameId: typeof PEAKGUESS_GAME_ID;
  locale: string;
  totalRounds: number;
  roundDurationMs: number;
  revealDurationMs: number;
  yourSeat: PeakGuessSeat;
  p1Username: string;
  p2Username: string;
  phase: PeakGuessPhase;
  roundIndex: number;
  remainingMs: number;
  serverTimeMs: number;
  currentPrompt: PeakGuessPromptPublic;
  yourSubmitted: boolean;
  yourLockedGuess: number | null;
  opponentSubmitted: boolean;
  yourTotalScore: number;
  opponentTotalScore: number;
  yourAltitudeMeters: number;
  opponentAltitudeMeters: number;
  lastReveal: PeakGuessRoundReveal | null;
  completedRounds: PeakGuessRoundReveal[];
  ended: boolean;
};

export type PeakGuessRoundResultPayload = {
  matchId: string;
  gameId: typeof PEAKGUESS_GAME_ID;
  reveal: PeakGuessRoundReveal;
  p1TotalScore: number;
  p2TotalScore: number;
  p1AltitudeMeters: number;
  p2AltitudeMeters: number;
  nextRoundInMs: number;
};

export type PeakGuessEndedPayload = {
  matchId: string;
  gameId: typeof PEAKGUESS_GAME_ID;
  winnerSeat: PeakGuessSeat | null;
  reason: PeakGuessEndReason;
  p1: PeakGuessPlayerSummary;
  p2: PeakGuessPlayerSummary;
  rounds: PeakGuessRoundReveal[];
  finalState: PeakGuessStatePayload;
};

export type PeakGuessErrorCode =
  | "INVALID_PAYLOAD"
  | "INVALID_GUESS"
  | "WRONG_ROUND"
  | "ROUND_NOT_ACCEPTING"
  | "ALREADY_SUBMITTED"
  | "MATCH_ENDED"
  | "NOT_A_PARTICIPANT";

export type PeakGuessErrorPayload = {
  matchId: string;
  code: PeakGuessErrorCode;
  message: string;
};

export type PeakGuessGuessPayload = {
  matchId: string;
  roundIndex: number;
  guess: number;
};

export type PeakGuessSyncPayload = {
  matchId: string;
};

export type PeakGuessForfeitPayload = {
  matchId: string;
};

export type PeakGuessPracticeRoundResult = {
  roundIndex: number;
  prompt: PeakGuessPromptPublic;
  trueAnswer: number;
  guess: number | null;
  points: number;
  responseTimeMs: number;
  delta: number | null;
  pctError: number | null;
};

export type PeakGuessPracticeState = {
  sessionId: string;
  locale: string;
  totalRounds: number;
  roundDurationMs: number;
  phase: PeakGuessPhase;
  roundIndex: number;
  remainingMs: number;
  currentPrompt: PeakGuessPromptPublic;
  totalScore: number;
  totalResponseMs: number;
  altitudeMeters: number;
  /** Only populated once the current round has locked (`phase === "reveal"` or `"ended"`). */
  lastReveal: PeakGuessPracticeRoundResult | null;
  completedRounds: PeakGuessPracticeRoundResult[];
  ended: boolean;
};
