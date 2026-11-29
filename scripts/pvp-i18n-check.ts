// DB-free verification for Stage 4c i18n cancelled/refunded messaging:
// T32a (selectResolvedBanner with ka t() returns ka cancelled & abortCode text even when you.status === 'forfeited'),
// T32b (selectResolvedBanner with ru t() returns ru cancelled & abortCode text),
// T32c (missing or unknown abortCode returns localized generic cancelled/refunded text, never raw English reason),
// T32d (selectFinishedMatchCopy for ABORTED, VOIDED, INTERRUPTED in en/ka/ru returns localized headline + refunded note),
// T32e (all new game.* keys exist in en.json, ka.json, and ru.json and none is empty).
import type { MatchLookupResponse } from "@fugluck/shared";
import en from "../packages/client/src/locales/en.json";
import ka from "../packages/client/src/locales/ka.json";
import ru from "../packages/client/src/locales/ru.json";
import { selectFinishedMatchCopy, selectResolvedBanner } from "../packages/client/src/matchmaking/matchRouteState.ts";

let passed = 0;
let failed = 0;

function check(label: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

function getNested(obj: Record<string, unknown>, key: string): string | undefined {
  const parts = key.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur && typeof cur === "object" && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cur === "string" ? cur : undefined;
}

function makeTranslator(dict: Record<string, unknown>): (key: string, opts?: { defaultValue?: string }) => string {
  return (key: string, opts?: { defaultValue?: string }) => {
    const found = getNested(dict, key);
    if (found !== undefined) return found;
    return opts?.defaultValue ?? key;
  };
}

const REQUIRED_KEYS = [
  "game.cancelledBadge",
  "game.matchCancelledTitle",
  "game.matchCancelledRefunded",
  "game.matchEndedEarlyRefunded",
  "game.void",
  "game.abortReason.noShow",
  "game.abortReason.unreadyDisconnect",
  "game.abortReason.watchdog",
] as const;

const enT = makeTranslator(en as Record<string, unknown>);
const kaT = makeTranslator(ka as Record<string, unknown>);
const ruT = makeTranslator(ru as Record<string, unknown>);

const RAW_ENGLISH_SERVER_REASON =
  "Match cancelled — opponent failed to join in time. Your stake has been refunded.";

const selectBannerAny = selectResolvedBanner as (r: any, t?: any) => any;
const selectFinishedAny = selectFinishedMatchCopy as (m: any, t?: any) => any;

console.log("\nT32e: All new game.* cancelled/void/abortReason keys exist in en, ka, ru and are non-empty");
{
  const missing: string[] = [];
  for (const key of REQUIRED_KEYS) {
    for (const [lang, dict] of [
      ["en", en],
      ["ka", ka],
      ["ru", ru],
    ] as const) {
      const val = getNested(dict as Record<string, unknown>, key);
      if (typeof val !== "string" || val.trim().length === 0) {
        missing.push(`${lang}:${key}`);
      }
    }
  }
  check(
    "T32e: all 8 new keys exist and are non-empty in en.json, ka.json, and ru.json",
    missing.length === 0,
    missing.length > 0 ? `missing=${missing.join(", ")}` : undefined,
  );
}

console.log("\nT32a: selectResolvedBanner with Georgian (ka) translator");
{
  const kaNoShowExpected = getNested(ka as Record<string, unknown>, "game.abortReason.noShow");
  const kaUnreadyExpected = getNested(ka as Record<string, unknown>, "game.abortReason.unreadyDisconnect");
  const kaWatchdogExpected = getNested(ka as Record<string, unknown>, "game.abortReason.watchdog");
  const kaBadgeExpected = getNested(ka as Record<string, unknown>, "game.cancelledBadge");
  const kaGenericExpected = getNested(ka as Record<string, unknown>, "game.matchCancelledRefunded");

  const resNoShow = selectBannerAny(
    {
      matchId: "t32a-1",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "no_show",
      reason: RAW_ENGLISH_SERVER_REASON,
    },
    kaT,
  );
  const resUnready = selectBannerAny(
    {
      matchId: "t32a-2",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "unready_disconnect",
      reason: "Match cancelled — opponent disconnected before joining. Your stake has been refunded.",
    },
    kaT,
  );
  const resWatchdog = selectBannerAny(
    {
      matchId: "t32a-3",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "watchdog",
      reason: "Match cancelled — no score was recorded in time. Your stake has been refunded.",
    },
    kaT,
  );

  check(
    "T32a: ka selectResolvedBanner maps no_show/unready_disconnect/watchdog to ka strings (not raw English, not generic, not forfeited)",
    Boolean(
      kaBadgeExpected &&
        kaNoShowExpected &&
        kaUnreadyExpected &&
        kaWatchdogExpected &&
        kaNoShowExpected !== kaGenericExpected &&
        resNoShow.badge?.label === kaBadgeExpected &&
        resNoShow.message === kaNoShowExpected &&
        resNoShow.message !== RAW_ENGLISH_SERVER_REASON &&
        resUnready.message === kaUnreadyExpected &&
        resWatchdog.message === kaWatchdogExpected,
    ),
    `noShow=${JSON.stringify(resNoShow)} unready=${JSON.stringify(resUnready?.message)} watchdog=${JSON.stringify(resWatchdog?.message)}`,
  );
}

console.log("\nT32b: selectResolvedBanner with Russian (ru) translator");
{
  const ruNoShowExpected = getNested(ru as Record<string, unknown>, "game.abortReason.noShow");
  const ruUnreadyExpected = getNested(ru as Record<string, unknown>, "game.abortReason.unreadyDisconnect");
  const ruWatchdogExpected = getNested(ru as Record<string, unknown>, "game.abortReason.watchdog");
  const ruBadgeExpected = getNested(ru as Record<string, unknown>, "game.cancelledBadge");
  const ruGenericExpected = getNested(ru as Record<string, unknown>, "game.matchCancelledRefunded");

  const resNoShow = selectBannerAny(
    {
      matchId: "t32b-1",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "no_show",
      reason: RAW_ENGLISH_SERVER_REASON,
    },
    ruT,
  );
  const resUnready = selectBannerAny(
    {
      matchId: "t32b-2",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "unready_disconnect",
      reason: "Match cancelled — opponent disconnected before joining. Your stake has been refunded.",
    },
    ruT,
  );
  const resWatchdog = selectBannerAny(
    {
      matchId: "t32b-3",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "watchdog",
      reason: "Match cancelled — no score was recorded in time. Your stake has been refunded.",
    },
    ruT,
  );

  check(
    "T32b: ru selectResolvedBanner maps no_show/unready_disconnect/watchdog to ru strings (not raw English, not generic, not forfeited)",
    Boolean(
      ruBadgeExpected &&
        ruNoShowExpected &&
        ruUnreadyExpected &&
        ruWatchdogExpected &&
        ruNoShowExpected !== ruGenericExpected &&
        resNoShow.badge?.label === ruBadgeExpected &&
        resNoShow.message === ruNoShowExpected &&
        resNoShow.message !== RAW_ENGLISH_SERVER_REASON &&
        resUnready.message === ruUnreadyExpected &&
        resWatchdog.message === ruWatchdogExpected,
    ),
    `noShow=${JSON.stringify(resNoShow)} unready=${JSON.stringify(resUnready?.message)} watchdog=${JSON.stringify(resWatchdog?.message)}`,
  );
}

console.log("\nT32c: Missing or unknown abortCode falls back to localized generic cancelled/refunded text");
{
  const kaGenericExpected = getNested(ka as Record<string, unknown>, "game.matchCancelledRefunded");
  const ruGenericExpected = getNested(ru as Record<string, unknown>, "game.matchCancelledRefunded");

  const missingCodeKa = selectBannerAny(
    {
      matchId: "t32c-1",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      reason: RAW_ENGLISH_SERVER_REASON,
    },
    kaT,
  );
  const unknownCodeRu = selectBannerAny(
    {
      matchId: "t32c-2",
      outcome: "void",
      you: { username: "Alice", score: null, reason: null, status: "forfeited" },
      opponent: { username: "Bob", score: null, reason: null, status: "forfeited" },
      canRematch: false,
      abortCode: "some_future_reason",
      reason: RAW_ENGLISH_SERVER_REASON,
    },
    ruT,
  );

  check(
    "T32c: missing/unknown abortCode uses localized generic cancelled/refunded copy (never raw English reason)",
    Boolean(
      kaGenericExpected &&
        ruGenericExpected &&
        missingCodeKa.message === kaGenericExpected &&
        missingCodeKa.message !== RAW_ENGLISH_SERVER_REASON &&
        unknownCodeRu.message === ruGenericExpected &&
        unknownCodeRu.message !== RAW_ENGLISH_SERVER_REASON,
    ),
    `ka=${JSON.stringify(missingCodeKa?.message)} ru=${JSON.stringify(unknownCodeRu?.message)}`,
  );
}

console.log("\nT32d: selectFinishedMatchCopy for ABORTED, VOIDED, INTERRUPTED across en/ka/ru");
{
  const makeLookup = (status: string): MatchLookupResponse => ({
    matchId: `t32d-${status}`,
    gameId: "space-blaster",
    seed: 42,
    currency: "COINS",
    stake: 25,
    status,
    yourUsername: "Alice",
    opponentUsername: "Bob",
    startedAt: "2026-11-29T00:00:00.000Z",
    endedAt: "2026-11-29T00:00:20.000Z",
    result: {
      outcome: "void",
      yourScore: 0,
      opponentScore: 0,
      winnerId: null,
      statusReason: "Aborted",
    },
    turnMatchState: null,
  });

  let allOk = true;
  const failures: string[] = [];
  for (const [lang, dict, tFn] of [
    ["en", en as Record<string, unknown>, enT],
    ["ka", ka as Record<string, unknown>, kaT],
    ["ru", ru as Record<string, unknown>, ruT],
  ] as const) {
    const titleExpected = getNested(dict, "game.matchCancelledTitle");
    const abortedNoteExpected = getNested(dict, "game.matchCancelledRefunded");
    const earlyNoteExpected = getNested(dict, "game.matchEndedEarlyRefunded");
    for (const status of ["ABORTED", "VOIDED", "INTERRUPTED"] as const) {
      const copy = selectFinishedAny(makeLookup(status), tFn);
      const expectedNote = status === "ABORTED" ? abortedNoteExpected : earlyNoteExpected;
      if (!titleExpected || !expectedNote || copy?.headline !== titleExpected || copy?.note !== expectedNote) {
        allOk = false;
        failures.push(`${lang}/${status}: got=${JSON.stringify(copy)} expectedTitle=${String(titleExpected)} expectedNote=${String(expectedNote)}`);
      }
    }
  }
  check(
    "T32d: ABORTED, VOIDED, INTERRUPTED return localized headline and refunded note in en, ka, and ru",
    allOk,
    failures.join(" | "),
  );
}

console.log(`\nStage 4c PvP i18n Check: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
