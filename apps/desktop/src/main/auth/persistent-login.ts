import { mkdir } from "node:fs/promises";
import path from "node:path";
import type {
  RakazoDesktopSavedLogin,
  RakazoDesktopSavedSignInResult,
  RakazoDesktopSaveLoginInput,
} from "@rakazo/contracts";
import { SIGNUP_SURFACE_HEADER } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging";
import { readPrivateFile, writePrivateFile } from "../setup/setup-store.js";
import { deviceTokenCipher } from "./device-token-cipher.js";

const LOGIN_VAULT_FILE = "saved-logins.json";
const MAX_VAULT_BYTES = 128 * 1024;
const MAX_EMAIL_LENGTH = 320;
const MAX_PASSWORD_LENGTH = 512;
const MAX_STORED_ORIGINS = 16;
const WIN32_DPAPI_ENTROPY = Buffer.from("BondBot-SavedLogin-v1", "utf8");
const CRYPTPROTECT_UI_FORBIDDEN = 0x1;

export interface PersistentLoginCipher {
  available(): Promise<boolean>;
  encrypt(plaintext: string): Promise<string>;
  decrypt(ciphertext: string): Promise<string>;
}

interface StoredServerLogin {
  email: string;
  encryptedPassword?: string;
  rememberMe: boolean;
  autoSignIn: boolean;
  updatedAt: string;
}

interface StoredLoginVault {
  version: 1;
  lastOrigin: string | null;
  byOrigin: Record<string, StoredServerLogin>;
}

function emptyVault(): StoredLoginVault {
  return { version: 1, lastOrigin: null, byOrigin: {} };
}

function normalizeOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function normalizeEmail(rawEmail: unknown): string | null {
  if (typeof rawEmail !== "string") return null;
  const trimmed = rawEmail.trim();
  if (trimmed === "" || trimmed.length > MAX_EMAIL_LENGTH) return null;
  return trimmed;
}

function normalizePassword(rawPassword: unknown): string | null {
  if (typeof rawPassword !== "string") return null;
  if (rawPassword === "" || rawPassword.length > MAX_PASSWORD_LENGTH) return null;
  return rawPassword;
}

function parseStoredEntry(value: unknown): StoredServerLogin | null {
  if (typeof value !== "object" || value === null) return null;
  const entry = value as Record<string, unknown>;
  const email = normalizeEmail(entry.email);
  if (email === null) return null;
  const encryptedPassword =
    typeof entry.encryptedPassword === "string" && entry.encryptedPassword.length > 0
      ? entry.encryptedPassword
      : undefined;
  return {
    email,
    ...(encryptedPassword ? { encryptedPassword } : {}),
    rememberMe: entry.rememberMe !== false,
    autoSignIn: entry.autoSignIn === true && Boolean(encryptedPassword),
    updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
  };
}

function parseVault(raw: string | null): StoredLoginVault {
  if (raw === null) return emptyVault();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed !== "object" || parsed === null) return emptyVault();
    const rawMap = parsed.byOrigin;
    const byOrigin: Record<string, StoredServerLogin> = {};
    if (typeof rawMap === "object" && rawMap !== null) {
      for (const [key, value] of Object.entries(rawMap).slice(-MAX_STORED_ORIGINS)) {
        const origin = normalizeOrigin(key);
        const entry = parseStoredEntry(value);
        if (origin && entry) byOrigin[origin] = entry;
      }
    }
    const rawLast =
      typeof parsed.lastOrigin === "string" ? normalizeOrigin(parsed.lastOrigin) : null;
    const lastOrigin =
      rawLast && byOrigin[rawLast] ? rawLast : (Object.keys(byOrigin).at(-1) ?? null);
    return { version: 1, lastOrigin, byOrigin };
  } catch {
    return emptyVault();
  }
}

type Win32DpapiBindings = {
  protect: (plain: Buffer) => Buffer;
  unprotect: (encrypted: Buffer) => Buffer;
};

let cachedDpapi: Promise<Win32DpapiBindings | null> | undefined;

async function loadWin32Dpapi(): Promise<Win32DpapiBindings | null> {
  if (process.platform !== "win32") return null;
  cachedDpapi ??= (async () => {
    try {
      const koffi = (await import("koffi")).default;
      const crypt32 = koffi.load("crypt32.dll");
      const kernel32 = koffi.load("kernel32.dll");
      const DATA_BLOB = koffi.struct("BONDBOT_DPAPI_BLOB", {
        cbData: "uint32",
        pbData: "void *",
      });
      const CryptProtectData = crypt32.func(
        "bool __stdcall CryptProtectData(BONDBOT_DPAPI_BLOB *pDataIn, const char16_t *szDataDescr, BONDBOT_DPAPI_BLOB *pOptionalEntropy, void *pvReserved, void *pPromptStruct, uint32 dwFlags, _Out_ BONDBOT_DPAPI_BLOB *pDataOut)",
      );
      const CryptUnprotectData = crypt32.func(
        "bool __stdcall CryptUnprotectData(BONDBOT_DPAPI_BLOB *pDataIn, void *ppszDataDescr, BONDBOT_DPAPI_BLOB *pOptionalEntropy, void *pvReserved, void *pPromptStruct, uint32 dwFlags, _Out_ BONDBOT_DPAPI_BLOB *pDataOut)",
      );
      const LocalFree = kernel32.func("void * __stdcall LocalFree(void *hMem)");
      const entropyBlob = {
        cbData: WIN32_DPAPI_ENTROPY.byteLength,
        pbData: WIN32_DPAPI_ENTROPY,
      };
      return {
        protect(plain: Buffer) {
          const inBlob = { cbData: plain.byteLength, pbData: plain };
          const outBlob: { cbData?: number; pbData?: unknown } = {};
          const ok = CryptProtectData(
            inBlob,
            "BondBot",
            entropyBlob,
            null,
            null,
            CRYPTPROTECT_UI_FORBIDDEN,
            outBlob,
          );
          if (!ok || !outBlob.pbData || !outBlob.cbData) {
            throw new Error("Windows DPAPI protection failed");
          }
          try {
            return Buffer.from(koffi.decode(outBlob.pbData, "uint8", outBlob.cbData));
          } finally {
            LocalFree(outBlob.pbData);
          }
        },
        unprotect(encrypted: Buffer) {
          const inBlob = { cbData: encrypted.byteLength, pbData: encrypted };
          const outBlob: { cbData?: number; pbData?: unknown } = {};
          const ok = CryptUnprotectData(
            inBlob,
            null,
            entropyBlob,
            null,
            null,
            CRYPTPROTECT_UI_FORBIDDEN,
            outBlob,
          );
          if (!ok || !outBlob.pbData || !outBlob.cbData) {
            throw new Error("Windows DPAPI decryption failed");
          }
          try {
            return Buffer.from(koffi.decode(outBlob.pbData, "uint8", outBlob.cbData));
          } finally {
            LocalFree(outBlob.pbData);
          }
        },
      };
    } catch {
      return null;
    }
  })();
  return cachedDpapi;
}

/**
 * Windows uses DPAPI directly (tied to the Windows user account rather than Chromium's
 * `userData/Local State`), so saved logins survive app updates, reinstalls, and `userData` resets.
 * Other platforms use Electron `safeStorage`.
 */
export function createPersistentLoginCipher(): PersistentLoginCipher {
  if (process.platform === "win32") {
    return {
      available: async () => (await loadWin32Dpapi()) !== null,
      encrypt: async (plaintext: string) => {
        const dpapi = await loadWin32Dpapi();
        if (!dpapi) throw new Error("Windows DPAPI is unavailable");
        return dpapi.protect(Buffer.from(plaintext, "utf8")).toString("base64");
      },
      decrypt: async (ciphertext: string) => {
        const dpapi = await loadWin32Dpapi();
        if (!dpapi) throw new Error("Windows DPAPI is unavailable");
        return dpapi.unprotect(Buffer.from(ciphertext, "base64")).toString("utf8");
      },
    };
  }
  const tokenCipher = deviceTokenCipher();
  return {
    available: () => tokenCipher.available(),
    encrypt: async (plaintext: string) => (await tokenCipher.encrypt(plaintext)).toString("base64"),
    decrypt: async (ciphertext: string) => tokenCipher.decrypt(Buffer.from(ciphertext, "base64")),
  };
}

export function createPersistentLoginStore(deps: {
  persistentDir: string;
  cipher: PersistentLoginCipher;
}) {
  const vaultFile = path.join(deps.persistentDir, LOGIN_VAULT_FILE);
  let queue: Promise<unknown> = Promise.resolve();

  function serialized<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = bestEffort("serialize persistent login store", run);
    return run;
  }

  async function readVault(): Promise<StoredLoginVault> {
    return parseVault(await readPrivateFile(vaultFile, MAX_VAULT_BYTES));
  }

  async function writeVault(vault: StoredLoginVault): Promise<void> {
    const entries = Object.entries(vault.byOrigin).slice(-MAX_STORED_ORIGINS);
    const trimmedByOrigin = Object.fromEntries(entries);
    const lastOrigin =
      vault.lastOrigin && trimmedByOrigin[vault.lastOrigin]
        ? vault.lastOrigin
        : (entries.at(-1)?.[0] ?? null);
    await mkdir(deps.persistentDir, { recursive: true, mode: 0o700 });
    await writePrivateFile(
      vaultFile,
      `${JSON.stringify({ version: 1, lastOrigin, byOrigin: trimmedByOrigin }, null, 2)}\n`,
    );
  }

  return {
    async getSavedLogin(serverUrl: string): Promise<RakazoDesktopSavedLogin | null> {
      return serialized(async () => {
        const origin = normalizeOrigin(serverUrl);
        if (!origin) return null;
        const vault = await readVault();
        const exact = vault.byOrigin[origin];
        if (exact) {
          return {
            email: exact.email,
            hasPassword: Boolean(exact.encryptedPassword),
            autoSignIn: exact.autoSignIn && Boolean(exact.encryptedPassword),
            rememberMe: exact.rememberMe,
          };
        }
        const fallback = vault.lastOrigin ? vault.byOrigin[vault.lastOrigin] : undefined;
        if (fallback) {
          // Cross-origin fallback pre-fills the last login email without sharing secrets across servers.
          return {
            email: fallback.email,
            hasPassword: false,
            autoSignIn: false,
            rememberMe: fallback.rememberMe,
          };
        }
        return null;
      });
    },

    async saveLogin(serverUrl: string, input: RakazoDesktopSaveLoginInput): Promise<boolean> {
      return serialized(async () => {
        const origin = normalizeOrigin(serverUrl);
        if (!origin) return false;
        if (!input.rememberMe) {
          const vault = await readVault();
          delete vault.byOrigin[origin];
          if (vault.lastOrigin === origin) {
            vault.lastOrigin = Object.keys(vault.byOrigin).at(-1) ?? null;
          }
          await writeVault(vault);
          return true;
        }
        const email = normalizeEmail(input.email);
        const password = normalizePassword(input.password);
        if (!email || !password) return false;
        let encryptedPassword: string | undefined;
        if (await deps.cipher.available()) {
          encryptedPassword = await deps.cipher.encrypt(password);
        }
        const vault = await readVault();
        // Re-insert so the most recently used origin stays last (retained under cap).
        delete vault.byOrigin[origin];
        vault.byOrigin[origin] = {
          email,
          ...(encryptedPassword ? { encryptedPassword } : {}),
          rememberMe: true,
          autoSignIn: Boolean(encryptedPassword),
          updatedAt: new Date().toISOString(),
        };
        vault.lastOrigin = origin;
        await writeVault(vault);
        return true;
      });
    },

    async rememberEmail(serverUrl: string, rawEmail: string): Promise<boolean> {
      return serialized(async () => {
        const origin = normalizeOrigin(serverUrl);
        const email = normalizeEmail(rawEmail);
        if (!origin || !email) return false;
        const vault = await readVault();
        const existing = vault.byOrigin[origin];
        const sameAccount = existing && existing.email.toLowerCase() === email.toLowerCase();
        delete vault.byOrigin[origin];
        vault.byOrigin[origin] = {
          email,
          ...(sameAccount && existing.encryptedPassword
            ? { encryptedPassword: existing.encryptedPassword }
            : {}),
          rememberMe: sameAccount ? existing.rememberMe : true,
          autoSignIn: sameAccount
            ? Boolean(existing.autoSignIn && existing.encryptedPassword && existing.rememberMe)
            : false,
          updatedAt: new Date().toISOString(),
        };
        vault.lastOrigin = origin;
        await writeVault(vault);
        return true;
      });
    },

    async markSignedOut(serverUrl: string): Promise<void> {
      return serialized(async () => {
        const origin = normalizeOrigin(serverUrl);
        if (!origin) return;
        const vault = await readVault();
        const existing = vault.byOrigin[origin];
        if (!existing) return;
        existing.autoSignIn = false;
        existing.updatedAt = new Date().toISOString();
        await writeVault(vault);
      });
    },

    async clearLogin(serverUrl: string): Promise<void> {
      return serialized(async () => {
        const origin = normalizeOrigin(serverUrl);
        if (!origin) return;
        const vault = await readVault();
        if (!vault.byOrigin[origin]) return;
        delete vault.byOrigin[origin];
        if (vault.lastOrigin === origin) {
          vault.lastOrigin = Object.keys(vault.byOrigin).at(-1) ?? null;
        }
        await writeVault(vault);
      });
    },

    async signInWithSaved(
      serverUrl: string,
      options: {
        fetchFn: (input: string, init?: RequestInit) => Promise<Response>;
        headers?: Record<string, string>;
      },
    ): Promise<RakazoDesktopSavedSignInResult> {
      const origin = normalizeOrigin(serverUrl);
      if (!origin) return { ok: false, error: "Enter a valid http:// or https:// address." };

      const credential = await serialized(async () => {
        const vault = await readVault();
        const entry = vault.byOrigin[origin];
        if (!entry?.encryptedPassword) return null;
        try {
          const password = await deps.cipher.decrypt(entry.encryptedPassword);
          if (!password) return null;
          return {
            email: entry.email,
            password,
            encryptedPassword: entry.encryptedPassword,
            updatedAt: entry.updatedAt,
          };
        } catch {
          delete entry.encryptedPassword;
          entry.autoSignIn = false;
          await writeVault(vault);
          return "corrupt" as const;
        }
      });

      if (credential === null) {
        return { ok: false, error: "No saved login is available for this server." };
      }
      if (credential === "corrupt") {
        return {
          ok: false,
          invalidCredentials: true,
          error: "Saved credentials could not be read. Please sign in again.",
        };
      }

      try {
        const response = await options.fetchFn(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          credentials: "include",
          redirect: "manual",
          headers: {
            ...(options.headers ?? {}),
            "content-type": "application/json",
            origin,
            [SIGNUP_SURFACE_HEADER]: "desktop",
          },
          body: JSON.stringify({
            email: credential.email,
            password: credential.password,
            rememberMe: true,
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (response.ok) {
          await bestEffort("cancel persistent login response body", response.body?.cancel());
          await serialized(async () => {
            const vault = await readVault();
            const entry = vault.byOrigin[origin];
            if (
              entry &&
              entry.encryptedPassword === credential.encryptedPassword &&
              entry.updatedAt === credential.updatedAt
            ) {
              entry.autoSignIn = true;
              entry.rememberMe = true;
              entry.updatedAt = new Date().toISOString();
              vault.lastOrigin = origin;
              await writeVault(vault);
            }
          });
          return { ok: true };
        }
        const message = await readErrorMessage(response);
        if (response.status === 401) {
          await serialized(async () => {
            const vault = await readVault();
            const entry = vault.byOrigin[origin];
            if (
              entry &&
              entry.encryptedPassword === credential.encryptedPassword &&
              entry.updatedAt === credential.updatedAt
            ) {
              delete entry.encryptedPassword;
              entry.autoSignIn = false;
              entry.updatedAt = new Date().toISOString();
              await writeVault(vault);
            }
          });
          return {
            ok: false,
            invalidCredentials: true,
            error: message ?? "Saved email or password was rejected. Please sign in again.",
          };
        }
        return { ok: false, invalidCredentials: false, error: message ?? "Could not sign in." };
      } catch {
        return { ok: false, invalidCredentials: false, error: "Could not reach the server." };
      }
    },
  };
}

async function readErrorMessage(response: Response): Promise<string | null> {
  try {
    if (!response.headers.get("content-type")?.includes("application/json")) {
      await bestEffort("cancel persistent login error body", response.body?.cancel());
      return null;
    }
    const data = (await response.json()) as { message?: unknown } | null;
    return typeof data?.message === "string" && data.message.trim() !== "" ? data.message : null;
  } catch {
    return null;
  }
}

export type PersistentLoginStore = ReturnType<typeof createPersistentLoginStore>;
