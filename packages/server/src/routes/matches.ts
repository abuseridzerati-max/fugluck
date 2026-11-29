import type { MatchLookupResponse, MatchOutcome } from "@fugluck/shared";
import { desc, eq, inArray, or } from "drizzle-orm";
import { Router, type Request } from "express";
import { verifyGuestTicket } from "../auth/jwt";
import { attachSession, requireAuth } from "../auth/middleware";
import { db } from "../db/client";
import { matchesHistory, users } from "../db/schema";

import { createRateLimiterMiddleware } from "../utils/rateLimiter";
import { getGuestLinkInfo } from "../matchmaking/invites";
import { getLiveMatchForParticipant } from "../matchmaking/matches";

const matchHistoryLimiter = createRateLimiterMiddleware({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: "Too many request attempts. Please try again later.",
});

const matchLookupLimiter = createRateLimiterMiddleware({
  windowMs: 60 * 1000,
  maxRequests: 60,
  message: "Too many match lookup requests. Please try again later.",
});

const MATCH_NOT_FOUND_BODY = { error: "Match not found." } as const;

function resolveMatchViewerId(req: Request): string | null {
  if (req.userId) return req.userId;

  // Allow cryptographically signed guest tickets strictly on match lookup via
  // X-Guest-Ticket or Authorization: Guest <token>. Never accept Bearer here so
  // guest tickets can never masquerade as account session tokens.
  const explicitHeader = req.header("x-guest-ticket")?.trim();
  const authHeader = req.header("authorization")?.trim();
  const guestToken =
    explicitHeader ||
    (authHeader && authHeader.startsWith("Guest ") ? authHeader.slice(6).trim() : null);

  if (!guestToken) return null;
  return verifyGuestTicket(guestToken);
}

function fallbackDisplayName(userId: string, roleLabel: "Player" | "Opponent"): string {
  if (userId.startsWith("guest_")) {
    return `Guest_${userId.slice(6, 10)}`;
  }
  return roleLabel;
}

export const matchesRouter = Router();

// Lookup guest link metadata (public endpoint, guests and recipients can access without login)
matchesRouter.get("/guest-link/:code", (req, res) => {
  const code = String(req.params.code);
  const info = getGuestLinkInfo(code);
  if (!info.valid) {
    res.status(404).json({ error: info.error ?? "Invalid or expired guest invite link." });
    return;
  }
  res.json({ valid: true, gameId: info.gameId, hostUsername: info.hostUsername });
});

matchesRouter.get("/history", attachSession, requireAuth, matchHistoryLimiter, async (req, res) => {
  const userId = req.userId!;
  const records = await db.query.matchesHistory.findMany({
    where: or(eq(matchesHistory.player1Id, userId), eq(matchesHistory.player2Id, userId)),
    orderBy: [desc(matchesHistory.createdAt)],
    limit: 20,
  });

  const opponentIds = [...new Set(records.map((m) => (m.player1Id === userId ? m.player2Id : m.player1Id)))];
  const opponentRows = opponentIds.length
    ? await db.select({ id: users.id, username: users.username }).from(users).where(inArray(users.id, opponentIds))
    : [];
  const opponentById = new Map(opponentRows.map((u) => [u.id, u.username]));

  const enriched = records.map((m) => {
    const isP1 = m.player1Id === userId;
    const opponentId = isP1 ? m.player2Id : m.player1Id;
    const userScore = isP1 ? m.scoreP1 : m.scoreP2;
    const opponentScore = isP1 ? m.scoreP2 : m.scoreP1;

    let outcome: MatchOutcome = "draw";
    if (m.status === "ABORTED" || m.status === "VOIDED" || m.status === "INTERRUPTED") {
      outcome = "void";
    } else if (m.winnerId === userId) {
      outcome = "win";
    } else if (m.winnerId) {
      outcome = "loss";
    }

    return {
      id: m.id,
      gameId: m.gameId,
      opponentUsername: opponentById.get(opponentId) ?? "Opponent",
      outcome,
      currency: m.currency,
      stake: m.stake,
      userScore,
      opponentScore,
      seed: m.seed,
      createdAt: m.createdAt.toISOString(),
    };
  });

  res.json({ matches: enriched });
});

// Participant-only match lookup (live memory first, then matches_history DB).
// Unknown matchId and non-participant both return 404 with identical JSON bodies
// so a third party cannot determine whether a match exists.
matchesRouter.get("/:id", attachSession, matchLookupLimiter, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.sessionRestricted) {
    res.status(403).json({ error: "Account suspended or banned." });
    return;
  }

  const viewerId = resolveMatchViewerId(req);
  if (!viewerId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const matchId = String(req.params.id ?? "").trim();
  if (!matchId || matchId.length > 128) {
    res.status(404).json(MATCH_NOT_FOUND_BODY);
    return;
  }

  // 1. Live in-memory match lookup first
  const live = getLiveMatchForParticipant(matchId, viewerId);
  if (live) {
    res.json({ match: live });
    return;
  }

  // 2. Durable DB fallback for finished (or persisted) matches
  const record = await db.query.matchesHistory.findFirst({
    where: eq(matchesHistory.id, matchId),
  });

  if (!record || (record.player1Id !== viewerId && record.player2Id !== viewerId)) {
    res.status(404).json(MATCH_NOT_FOUND_BODY);
    return;
  }

  const isP1 = record.player1Id === viewerId;
  const opponentId = isP1 ? record.player2Id : record.player1Id;
  const registeredIds = [viewerId, opponentId].filter((id) => !id.startsWith("guest_"));
  const userRows = registeredIds.length
    ? await db.select({ id: users.id, username: users.username }).from(users).where(inArray(users.id, registeredIds))
    : [];
  const usernameById = new Map(userRows.map((u) => [u.id, u.username]));

  const yourUsername = usernameById.get(viewerId) ?? fallbackDisplayName(viewerId, "Player");
  const opponentUsername = usernameById.get(opponentId) ?? fallbackDisplayName(opponentId, "Opponent");

  const isResolved = record.status !== "ACTIVE" && record.status !== "CREATED";
  let result: MatchLookupResponse["result"] = null;
  if (isResolved) {
    let outcome: MatchOutcome = "draw";
    if (record.status === "VOIDED" || record.status === "INTERRUPTED" || record.status === "ABORTED") {
      outcome = "void";
    } else if (record.winnerId === viewerId) {
      outcome = "win";
    } else if (record.winnerId) {
      outcome = "loss";
    }
    result = {
      outcome,
      yourScore: isP1 ? record.scoreP1 : record.scoreP2,
      opponentScore: isP1 ? record.scoreP2 : record.scoreP1,
      winnerId: record.winnerId ?? null,
      statusReason: record.statusReason ?? null,
    };
  }

  const response: MatchLookupResponse = {
    matchId: record.id,
    gameId: record.gameId,
    seed: record.seed,
    currency: record.currency as "COINS",
    stake: record.stake,
    status: record.status,
    yourUsername,
    opponentUsername,
    startedAt: record.startedAt ? record.startedAt.toISOString() : record.createdAt.toISOString(),
    endedAt: record.endedAt ? record.endedAt.toISOString() : null,
    result,
    turnMatchState: null,
  };

  res.json({ match: response });
});
