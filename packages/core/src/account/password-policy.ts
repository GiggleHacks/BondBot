/** Length limits for new passwords, with no composition rules (NIST SP 800-63B). */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

// BondBot: a 6-digit PIN may stand in for a password (packages/auth pin-password).
export const PIN_LENGTH = 6;

/**
 * Whether `password` is a 6-digit PIN. Normalized the way the password hasher does it, so digits
 * typed another way (full-width, superscript) count as the PIN they verify against.
 */
export function isPin(password: string): boolean {
  return /^\d{6}$/.test(password.normalize("NFKC"));
}

/** Frequently chosen 6-digit PINs beyond simple runs and repeating patterns. */
const COMMON_PINS = new Set([
  "000001",
  "000111",
  "000999",
  "010203",
  "102030",
  "111000",
  "111222",
  "112211",
  "121314",
  "123321",
  "123654",
  "123789",
  "135790",
  "147258",
  "159357",
  "246802",
  "258369",
  "654456",
  "789456",
  "999000",
]);

/** Common calendar-year/date 6-digit patterns (`19xxxx`/`20xxxx` YYYYMM, YYMMDD, YYYY00). */
const CALENDAR_YEAR_PIN_RE =
  /^(?:(?:19\d{2}|20\d{2})(?:0[0-9]|1[0-2])|(?:19|20)(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))$/;

/**
 * A PIN anyone would try first: one digit repeated, a straight run up or down,
 * repeating pairs/triplets (`ABABAB`, `AABBCC`, `ABCABC`), common sequences, or
 * calendar years/dates (`19xxxx`/`20xxxx`).
 */
export function isGuessablePin(pin: string): boolean {
  const normalized = pin.normalize("NFKC");
  if (!/^\d{6}$/.test(normalized)) return false;
  if (COMMON_PINS.has(normalized)) return true;
  if (CALENDAR_YEAR_PIN_RE.test(normalized)) return true;

  const digits = [...normalized].map(Number);
  const [d0, d1, d2, d3, d4, d5] = digits as [number, number, number, number, number, number];

  // ABABAB (e.g. 121212, 696969), AABBCC (e.g. 112233), ABCABC (e.g. 123123), AAABBB (e.g. 111222)
  if (d0 === d2 && d2 === d4 && d1 === d3 && d3 === d5) return true;
  if (d0 === d1 && d2 === d3 && d4 === d5) return true;
  if (d0 === d3 && d1 === d4 && d2 === d5) return true;
  if (d0 === d1 && d1 === d2 && d3 === d4 && d4 === d5) return true;

  // Constant step of -1, 0, or +1 (mod 10): 000000, 123456, 654321, 890123, etc.
  const step = d1 - d0;
  if (Math.abs(step) <= 1) {
    if (digits.every((digit, i) => i === 0 || digit === ((digits[i - 1] ?? 0) + step + 10) % 10)) {
      return true;
    }
  }

  return false;
}

/** iOS AutoFill rules, so a generated password satisfies the server. */
export const PASSWORD_RULES = `minlength: ${MIN_PASSWORD_LENGTH}; maxlength: ${MAX_PASSWORD_LENGTH};`;
