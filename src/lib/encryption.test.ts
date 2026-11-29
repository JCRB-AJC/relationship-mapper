import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import crypto from "crypto";
import {
  encryptSecret,
  decryptSecret,
  isEncrypted,
  encryptionAvailable,
} from "./encryption";

const KEY_A = crypto.randomBytes(32).toString("base64");
const KEY_B = crypto.randomBytes(32).toString("base64");

const original = process.env.ENCRYPTION_KEY;

beforeEach(() => {
  process.env.ENCRYPTION_KEY = KEY_A;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  if (original === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = original;
  vi.restoreAllMocks();
});

describe("encryptSecret / decryptSecret", () => {
  it("round-trips a secret", () => {
    const secret = "sk_live_abc123";

    const stored = encryptSecret(secret);

    expect(stored).not.toContain(secret);
    expect(decryptSecret(stored)).toBe(secret);
  });

  it("marks stored values with the version prefix", () => {
    expect(isEncrypted(encryptSecret("abc"))).toBe(true);
    expect(isEncrypted("abc")).toBe(false);
    expect(isEncrypted(null)).toBe(false);
  });

  it("produces a different ciphertext each time, so equal secrets are not equal at rest", () => {
    expect(encryptSecret("same-value")).not.toBe(encryptSecret("same-value"));
  });

  it("round-trips unicode and long values", () => {
    const secret = "ключ-🔐-" + "x".repeat(4000);

    expect(decryptSecret(encryptSecret(secret))).toBe(secret);
  });

  it("passes empty strings through, since several providers store an empty refresh token", () => {
    expect(encryptSecret("")).toBe("");
    expect(decryptSecret("")).toBe("");
  });

  it("does not double-encrypt a value that is already encrypted", () => {
    const once = encryptSecret("abc");

    expect(encryptSecret(once)).toBe(once);
  });
});

describe("reading pre-existing plaintext rows", () => {
  it("returns an unprefixed value unchanged", () => {
    expect(decryptSecret("legacy-plaintext-token")).toBe(
      "legacy-plaintext-token"
    );
  });

  it("still returns plaintext unchanged when no key is configured", () => {
    delete process.env.ENCRYPTION_KEY;

    expect(decryptSecret("legacy-plaintext-token")).toBe(
      "legacy-plaintext-token"
    );
  });
});

describe("when ENCRYPTION_KEY is absent", () => {
  beforeEach(() => {
    delete process.env.ENCRYPTION_KEY;
  });

  it("reports itself unavailable", () => {
    expect(encryptionAvailable()).toBe(false);
  });

  it("stores plaintext rather than failing the save", () => {
    expect(encryptSecret("abc")).toBe("abc");
  });

  it("throws when asked to decrypt an encrypted value", () => {
    process.env.ENCRYPTION_KEY = KEY_A;
    const stored = encryptSecret("abc");
    delete process.env.ENCRYPTION_KEY;

    expect(() => decryptSecret(stored)).toThrow(/ENCRYPTION_KEY is not set/);
  });
});

describe("key and payload validation", () => {
  it("rejects a key of the wrong length", () => {
    process.env.ENCRYPTION_KEY = crypto.randomBytes(16).toString("base64");

    expect(() => encryptSecret("abc")).toThrow(/must decode to 32 bytes/);
  });

  it("fails rather than returning a wrong value when the key has changed", () => {
    const stored = encryptSecret("abc");
    process.env.ENCRYPTION_KEY = KEY_B;

    expect(() => decryptSecret(stored)).toThrow(/Could not decrypt/);
  });

  it("fails on a tampered ciphertext instead of returning corrupted data", () => {
    const stored = encryptSecret("abc");
    const tampered = stored.slice(0, -4) + "AAAA";

    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("rejects a truncated payload", () => {
    expect(() => decryptSecret("enc.v1." + Buffer.from("short").toString("base64"))).toThrow(
      /malformed/
    );
  });
});
