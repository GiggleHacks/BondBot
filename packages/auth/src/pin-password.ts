// Local addition (BondBot): a 6-digit PIN may be the account's password. It is stored and checked
// as the password, so sign-in, change and reset are unchanged. Because a PIN is short, wrong ones
// are counted per email address across API processes, on top of the per-IP rate limits.
import { createHash } from "node:crypto";
import { isGuessablePin, isPin, MIN_PASSWORD_LENGTH } from "@rakazo/core";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { sessionForAuthHook } from "./account-security.js";

export const PIN_GUESSES = 5;
/** Exponential lockout windows after repeated PIN lockouts: 1h -> 4h -> 24h. */
export const PIN_BACKOFF_WINDOWS_MS = [60 * 60_000, 4 * 60 * 60_000, 24 * 60 * 60_000] as const;
const LOCK_LEVEL_RETENTION_MS = 48 * 60 * 60_000;

/** Routes that set a new password, and the body field that carries it. */
const NEW_PASSWORD_FIELDS = new Map([
  ["/sign-up/email", "password"],
  ["/change-password", "newPassword"],
  ["/reset-password", "newPassword"],
  ["/set-password", "newPassword"],
]);

/** Routes that verify an existing password (which may be a 6-digit PIN). */
const VERIFY_PASSWORD_FIELDS = new Map([
  ["/sign-in/email", "password"],
  ["/change-password", "currentPassword"],
  ["/delete-user", "password"],
]);

const emailHash = (email: string) =>
  createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

/** Counted whether or not the account exists, so a refusal does not reveal which addresses do. */
const guessKey = (email: string, slot: number) => `pin-guess-${emailHash(email)}-${slot}`;
const lockLevelKey = (email: string) => `pin-lock-level-${emailHash(email)}`;
const lockWindowKey = (email: string) => `pin-lock-window-${emailHash(email)}`;

type Verification = { value: string; expiresAt: Date };
type GuessAdapter = {
  findVerificationValue(identifier: string): Promise<Verification | null>;
  consumeVerificationValue(identifier: string): Promise<Verification | null>;
  reserveVerificationValue(data: Verification & { identifier: string }): Promise<boolean>;
  deleteVerificationByIdentifier?(identifier: string): Promise<unknown>;
};

async function currentLockoutLevel(
  adapter: GuessAdapter,
  email: string,
  now: number,
): Promise<number> {
  const row = await adapter.findVerificationValue(lockLevelKey(email));
  if (!row) return 0;
  if (row.expiresAt.getTime() <= now) {
    await adapter.consumeVerificationValue(lockLevelKey(email));
    return 0;
  }
  const parsed = Number(row.value);
  if (!Number.isInteger(parsed) || parsed < 0) return 0;
  return Math.min(parsed, PIN_BACKOFF_WINDOWS_MS.length - 1);
}

/**
 * Claims one of the address's PIN guesses before the PIN is checked; false when none are free.
 * Each guess is its own row created first-writer-wins, so parallel guesses cannot share one.
 * Repeated lockouts escalate the lockout window exponentially (1h -> 4h -> 24h).
 */
export async function reservePinGuess(adapter: GuessAdapter, email: string): Promise<boolean> {
  const now = Date.now();
  const level = await currentLockoutLevel(adapter, email, now);
  const windowMs = PIN_BACKOFF_WINDOWS_MS[level] ?? PIN_BACKOFF_WINDOWS_MS[0];
  let latestSlotExpiry = now + windowMs;
  for (let slot = 0; slot < PIN_GUESSES; slot += 1) {
    const identifier = guessKey(email, slot);
    const held = await adapter.findVerificationValue(identifier);
    if (held && held.expiresAt.getTime() <= now) {
      await adapter.consumeVerificationValue(identifier);
    } else if (held) {
      latestSlotExpiry = Math.max(latestSlotExpiry, held.expiresAt.getTime());
    }
    const reserved = await adapter.reserveVerificationValue({
      identifier,
      value: "pin",
      expiresAt: new Date(now + windowMs),
    });
    if (reserved) return true;
  }
  // All slots are held: escalate backoff level once for this lockout window.
  const winKey = lockWindowKey(email);
  const activeWindow = await adapter.findVerificationValue(winKey);
  if (activeWindow && activeWindow.expiresAt.getTime() <= now) {
    await adapter.consumeVerificationValue(winKey);
  }
  const escalated = await adapter.reserveVerificationValue({
    identifier: winKey,
    value: String(level),
    expiresAt: new Date(latestSlotExpiry),
  });
  if (escalated) {
    const nextLevel = Math.min(level + 1, PIN_BACKOFF_WINDOWS_MS.length - 1);
    const lvlKey = lockLevelKey(email);
    await adapter.consumeVerificationValue(lvlKey);
    await adapter.reserveVerificationValue({
      identifier: lvlKey,
      value: String(nextLevel),
      expiresAt: new Date(now + LOCK_LEVEL_RETENTION_MS),
    });
  }
  return false;
}

/** Clears PIN guess slots and lockout backoff state after a verified authentication. */
export async function clearPinGuesses(adapter: GuessAdapter, email: string): Promise<void> {
  const del = async (identifier: string) => {
    if (adapter.deleteVerificationByIdentifier) {
      await adapter.deleteVerificationByIdentifier(identifier);
    } else {
      await adapter.consumeVerificationValue(identifier);
    }
  };
  for (let slot = 0; slot < PIN_GUESSES; slot += 1) {
    await del(guessKey(email, slot));
  }
  await del(lockWindowKey(email));
  await del(lockLevelKey(email));
}

function lockoutMessage(level: number): string {
  if (level >= 2) return "Too many wrong PINs. Try again in 24 hours.";
  if (level === 1) return "Too many wrong PINs. Try again in 4 hours.";
  return "Too many wrong PINs. Try again in an hour.";
}

/** Resolves the target email and whether the request verifies a 6-digit PIN. */
async function pinAttemptForPath(
  ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
): Promise<{ email: string } | null> {
  const path = ctx.path ?? "";
  const field = VERIFY_PASSWORD_FIELDS.get(path);
  if (!field) return null;
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const password = body[field];
  if (typeof password !== "string" || !isPin(password)) return null;
  if (path === "/sign-in/email") {
    return typeof body.email === "string" && body.email.trim() ? { email: body.email } : null;
  }
  const session = ctx.context.session ?? (await sessionForAuthHook(ctx));
  const email = session?.user?.email;
  return typeof email === "string" && email.trim() ? { email } : null;
}

export function pinPassword() {
  return {
    id: "pin-password",
    hooks: {
      before: [
        {
          matcher: (ctx) => NEW_PASSWORD_FIELDS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const password: unknown = ctx.body?.[NEW_PASSWORD_FIELDS.get(ctx.path)!];
            if (typeof password !== "string") return;
            if (isPin(password)) {
              if (isGuessablePin(password)) {
                throw new APIError("BAD_REQUEST", {
                  code: "PIN_TOO_SIMPLE",
                  message: "That PIN is too easy to guess",
                });
              }
            } else if (password.length < MIN_PASSWORD_LENGTH) {
              throw new APIError("BAD_REQUEST", {
                code: "PASSWORD_TOO_SHORT",
                message: "Password too short",
              });
            }
          }),
        },
        {
          matcher: (ctx) => VERIFY_PASSWORD_FIELDS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const attempt = await pinAttemptForPath(ctx);
            if (!attempt) return;
            const levelBefore = await currentLockoutLevel(
              ctx.context.internalAdapter,
              attempt.email,
              Date.now(),
            );
            if (!(await reservePinGuess(ctx.context.internalAdapter, attempt.email))) {
              throw new APIError("TOO_MANY_REQUESTS", {
                code: "PIN_LOCKED",
                message: lockoutMessage(levelBefore),
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => VERIFY_PASSWORD_FIELDS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            // A verified PIN gives the address its guesses and backoff level back.
            const succeeded =
              ctx.path === "/sign-in/email"
                ? Boolean(ctx.context.newSession)
                : !(ctx.context.returned instanceof APIError);
            if (!succeeded) return;
            const attempt = await pinAttemptForPath(ctx);
            if (!attempt) return;
            await clearPinGuesses(ctx.context.internalAdapter, attempt.email);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
