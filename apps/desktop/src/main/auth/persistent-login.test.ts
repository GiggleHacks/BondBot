import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { persistentProfileDir } from "../setup/persistent-profile.js";
import type { PersistentLoginCipher } from "./persistent-login.js";
import { createPersistentLoginCipher, createPersistentLoginStore } from "./persistent-login.js";

function fakeCipher(available = true): PersistentLoginCipher {
  return {
    available: async () => available,
    encrypt: async (plaintext) => Buffer.from(`enc:${plaintext}`, "utf8").toString("base64"),
    decrypt: async (ciphertext) => {
      const decoded = Buffer.from(ciphertext, "base64").toString("utf8");
      if (!decoded.startsWith("enc:")) throw new Error("corrupt");
      return decoded.slice(4);
    },
  };
}

describe("persistentProfileDir", () => {
  it("uses BONDBOT_PERSISTENT_DIR when set", () => {
    expect(persistentProfileDir({ BONDBOT_PERSISTENT_DIR: "D:/custom/persist" }, "win32")).toBe(
      path.resolve("D:/custom/persist"),
    );
  });

  it("places the Windows persistent profile under LOCALAPPDATA\\BondBot\\Persistent", () => {
    expect(
      persistentProfileDir({ LOCALAPPDATA: "C:\\Users\\alice\\AppData\\Local" }, "win32"),
    ).toBe(path.join("C:\\Users\\alice\\AppData\\Local", "BondBot", "Persistent"));
  });

  it("falls back to ~/.bondbot on POSIX", () => {
    expect(persistentProfileDir({}, "linux", "/home/alice")).toBe(
      path.join("/home/alice", ".bondbot"),
    );
  });
});

describe("persistent login store", () => {
  let persistentDir: string;

  beforeEach(async () => {
    persistentDir = await mkdtemp(path.join(tmpdir(), "bondbot-login-vault-"));
  });

  afterEach(async () => {
    await rm(persistentDir, { recursive: true, force: true });
  });

  it("saves encrypted credentials for rememberMe and signs in seamlessly on reload", async () => {
    const store = createPersistentLoginStore({ persistentDir, cipher: fakeCipher() });
    await expect(
      store.saveLogin("https://server.example:5173/app", {
        email: "user@example.com",
        password: "super-secret-password",
        rememberMe: true,
      }),
    ).resolves.toBe(true);

    const disk = await readFile(path.join(persistentDir, "saved-logins.json"), "utf8");
    expect(disk).not.toContain("super-secret-password");

    // Re-open with a fresh store instance (simulating app update / fresh userData).
    const reloaded = createPersistentLoginStore({ persistentDir, cipher: fakeCipher() });
    await expect(reloaded.getSavedLogin("https://server.example:5173/sign-in")).resolves.toEqual({
      email: "user@example.com",
      hasPassword: true,
      autoSignIn: true,
      rememberMe: true,
    });

    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ token: "ok" }), { status: 200 }),
    );
    await expect(
      reloaded.signInWithSaved("https://server.example:5173", {
        fetchFn,
        headers: { "x-proxy": "1" },
      }),
    ).resolves.toEqual({ ok: true });

    expect(fetchFn).toHaveBeenCalledWith(
      "https://server.example:5173/api/auth/sign-in/email",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          email: "user@example.com",
          password: "super-secret-password",
          rememberMe: true,
        }),
      }),
    );
  });

  it("pre-fills last login email across different server origins without sharing passwords", async () => {
    const store = createPersistentLoginStore({ persistentDir, cipher: fakeCipher() });
    await store.saveLogin("https://server-a.example:5173", {
      email: "user@example.com",
      password: "secret-a",
      rememberMe: true,
    });

    await expect(store.getSavedLogin("https://server-b.example:5173")).resolves.toEqual({
      email: "user@example.com",
      hasPassword: false,
      autoSignIn: false,
      rememberMe: true,
    });
  });

  it("disables autoSignIn on manual sign-out while remembering the account", async () => {
    const store = createPersistentLoginStore({ persistentDir, cipher: fakeCipher() });
    await store.saveLogin("https://server.example:5173", {
      email: "user@example.com",
      password: "secret",
      rememberMe: true,
    });
    await store.markSignedOut("https://server.example:5173");

    await expect(store.getSavedLogin("https://server.example:5173")).resolves.toEqual({
      email: "user@example.com",
      hasPassword: true,
      autoSignIn: false,
      rememberMe: true,
    });
  });

  it("clears credentials when rememberMe is unchecked", async () => {
    const store = createPersistentLoginStore({ persistentDir, cipher: fakeCipher() });
    await store.saveLogin("https://server.example:5173", {
      email: "user@example.com",
      password: "secret",
      rememberMe: true,
    });
    await store.saveLogin("https://server.example:5173", {
      email: "user@example.com",
      password: "secret",
      rememberMe: false,
    });

    await expect(store.getSavedLogin("https://server.example:5173")).resolves.toBeNull();
  });

  it("clears stale saved password on 401 while keeping the email", async () => {
    const store = createPersistentLoginStore({ persistentDir, cipher: fakeCipher() });
    await store.saveLogin("https://server.example:5173", {
      email: "user@example.com",
      password: "old-password",
      rememberMe: true,
    });

    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "Invalid email or password" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    );

    const result = await store.signInWithSaved("https://server.example:5173", { fetchFn });
    expect(result).toEqual({
      ok: false,
      invalidCredentials: true,
      error: "Invalid email or password",
    });

    await expect(store.getSavedLogin("https://server.example:5173")).resolves.toEqual({
      email: "user@example.com",
      hasPassword: false,
      autoSignIn: false,
      rememberMe: true,
    });
  });

  it.runIf(process.platform === "win32")(
    "encrypts and decrypts using Windows DPAPI independently of Electron userData",
    async () => {
      const cipher = createPersistentLoginCipher();
      await expect(cipher.available()).resolves.toBe(true);
      const encrypted = await cipher.encrypt("dpapi-test-secret");
      expect(encrypted).not.toContain("dpapi-test-secret");
      await expect(cipher.decrypt(encrypted)).resolves.toBe("dpapi-test-secret");
    },
  );
});
