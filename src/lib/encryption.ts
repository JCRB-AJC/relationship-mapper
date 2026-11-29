import crypto from "crypto";

/**
 * Application-level encryption for secrets held in the database.
 *
 * The `integration_token` table stores OAuth access and refresh tokens plus
 * API keys for Stripe, QuickBooks, Constant Contact, Zeffy and Anthropic.
 * Neon encrypts its disks, but that only protects the files: anyone who can
 * read the database — including a developer whose local DATABASE_URL points at
 * production — could read every secret in plain text.
 *
 * Values are stored as `enc.v1.<base64(iv | authTag | ciphertext)>` using
 * AES-256-GCM, which authenticates as well as encrypts, so a tampered value
 * fails to decrypt rather than returning something wrong.
 *
 * Reads accept both shapes. A value without the prefix is returned unchanged,
 * so rows written before this was introduced keep working and the deploy does
 * not have to be sequenced against the migration.
 */

const PREFIX = "enc.v1.";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

let warnedMissingKey = false;

/**
 * The key from ENCRYPTION_KEY, or null when it is not configured.
 *
 * Returning null rather than throwing is deliberate: a deploy that reaches
 * production before the variable is set must keep working against the existing
 * plaintext rows instead of taking every integration offline.
 */
function getKey(): Buffer | null {
  const raw = process.env.ENCRYPTION_KEY?.trim();
  if (!raw) return null;

  let key: Buffer;
  try {
    key = Buffer.from(raw, "base64");
  } catch {
    throw new Error("ENCRYPTION_KEY is not valid base64");
  }

  if (key.length !== KEY_BYTES) {
    throw new Error(
      `ENCRYPTION_KEY must decode to ${KEY_BYTES} bytes, got ${key.length}. ` +
        "Generate one with: openssl rand -base64 32"
    );
  }

  return key;
}

/** True when a stored value is in the encrypted format. */
export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

/** True when a usable ENCRYPTION_KEY is configured. */
export function encryptionAvailable(): boolean {
  return getKey() !== null;
}

/**
 * Throws if ENCRYPTION_KEY is set but unusable. Does nothing when no key is
 * configured at all, which is the supported plaintext mode.
 *
 * Call this before exchanging an OAuth refresh token. Providers rotate the
 * refresh token as part of the exchange, so if encryptSecret throws while
 * saving the result, the new token is lost and the old one has already been
 * spent — the integration breaks until someone reconnects it. Checking the
 * key first turns that into a harmless error before the network call.
 */
export function assertEncryptionKeyUsable(): void {
  getKey();
}

/**
 * Encrypts a secret for storage.
 *
 * Empty strings are passed through: several providers store an empty
 * refreshToken, and there is nothing to protect in an empty value.
 *
 * With no key configured the value is returned unchanged and a warning is
 * logged once, so the column keeps its current behaviour rather than the save
 * failing outright.
 */
export function encryptSecret(plain: string): string {
  if (!plain) return plain;
  if (isEncrypted(plain)) return plain;

  const key = getKey();
  if (!key) {
    if (!warnedMissingKey) {
      console.warn(
        "ENCRYPTION_KEY is not set — integration secrets are being stored in " +
          "plain text. Set it in the environment to encrypt them."
      );
      warnedMissingKey = true;
    }
    return plain;
  }

  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return PREFIX + Buffer.concat([iv, tag, ciphertext]).toString("base64");
}

/**
 * Decrypts a stored secret, passing through anything not in the encrypted
 * format so pre-existing plaintext rows keep working.
 *
 * Throws when an encrypted value cannot be decrypted — a missing or wrong key,
 * or a tampered value. Failing loudly is the right behaviour here: silently
 * returning a broken token would send garbage to the provider and surface as a
 * confusing authentication error instead.
 */
export function decryptSecret(stored: string): string {
  if (!stored) return stored;
  if (!isEncrypted(stored)) return stored;

  const key = getKey();
  if (!key) {
    throw new Error(
      "Found an encrypted integration secret but ENCRYPTION_KEY is not set. " +
        "Set it to the key these values were encrypted with."
    );
  }

  const payload = Buffer.from(stored.slice(PREFIX.length), "base64");
  if (payload.length <= IV_BYTES + TAG_BYTES) {
    throw new Error("Encrypted secret is malformed");
  }

  const iv = payload.subarray(0, IV_BYTES);
  const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  try {
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error(
      "Could not decrypt an integration secret. The ENCRYPTION_KEY may have " +
        "changed since it was stored."
    );
  }
}
