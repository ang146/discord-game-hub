import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import type { SpectatorSharingStore } from "../application/spectatorSharingStore";

const VERSION = 1;
const AAD = Buffer.from("discord-game-hub:spectator-sharing:v1", "utf8");

function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function removeIfPresent(path: string): void {
  try {
    unlinkSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function parseIds(text: string): string[] {
  // JSON.parse errors can include the input. Never include that input in an error or log.
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Invalid spectator sharing preference file");
  }
  if (!Array.isArray(data) || !data.every(id => typeof id === "string" && id.length > 0)) {
    throw new Error("Invalid spectator sharing preference file");
  }
  return data;
}

function decodeBase64(value: unknown, size?: number): Buffer {
  if (typeof value !== "string") throw new Error("Invalid encoding");
  const decoded = Buffer.from(value, "base64");
  if (!decoded.length || decoded.toString("base64") !== value ||
      (size !== undefined && decoded.length !== size)) {
    throw new Error("Invalid encoding");
  }
  return decoded;
}

// The encrypted file contains only opted-in account IDs, never hands, cards, sessions or credentials.
// The serving process is the single writer; other application instances need a shared durable store.
// The key is supplied at runtime, outside the repository and data volume.
export class FileSpectatorSharingStore implements SpectatorSharingStore {
  private readonly key: Buffer;
  private readonly encryptedPath: string;

  constructor(private readonly filePath: string, keyHex: string | undefined) {
    if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
      throw new Error("SPECTATOR_SHARING_KEY must be a 32-byte hex-encoded key");
    }
    this.key = Buffer.from(keyHex, "hex");
    this.encryptedPath = filePath + ".enc";
  }

  load(): Iterable<string> {
    const encrypted = readIfPresent(this.encryptedPath);
    if (encrypted !== undefined) {
      const ids = this.decrypt(encrypted);
      // A crash after the atomic encrypted write but before removing the old file is recoverable.
      // Do not remove the legacy copy if the encrypted file fails authentication.
      removeIfPresent(this.filePath);
      return ids;
    }
    const legacy = readIfPresent(this.filePath);
    if (legacy === undefined) {
      this.save(new Set());
      return [];
    }
    const ids = parseIds(legacy);
    this.save(new Set(ids));
    // Do not start serving until the active volume no longer contains the plaintext file.
    removeIfPresent(this.filePath);
    return ids;
  }

  private decrypt(text: string): string[] {
    try {
      const data: unknown = JSON.parse(text);
      if (!data || typeof data !== "object" || Array.isArray(data) ||
          !("version" in data) || data.version !== VERSION ||
          !("nonce" in data) || !("tag" in data) || !("ciphertext" in data)) {
        throw new Error("Invalid format");
      }
      const nonce = decodeBase64(data.nonce, 12);
      const tag = decodeBase64(data.tag, 16);
      const ciphertext = decodeBase64(data.ciphertext);
      const decipher = createDecipheriv("aes-256-gcm", this.key, nonce, { authTagLength: 16 });
      decipher.setAAD(AAD);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return parseIds(plaintext.toString("utf8"));
    } catch {
      throw new Error("Unable to authenticate encrypted spectator sharing preferences");
    }
  }

  save(enabledUsers: ReadonlySet<string>): void {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce, { authTagLength: 16 });
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify([...enabledUsers].sort()), "utf8"),
      cipher.final(),
    ]);
    const encrypted = JSON.stringify({
      version: VERSION,
      nonce: nonce.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    }) + "\n";
    mkdirSync(dirname(this.encryptedPath), { recursive: true });
    const temporary = this.encryptedPath + "." + randomUUID() + ".tmp";
    try {
      writeFileSync(temporary, encrypted, { encoding: "utf8", flag: "wx", mode: 0o600 });
      renameSync(temporary, this.encryptedPath);
    } catch (error) {
      try { unlinkSync(temporary); } catch { /* No temporary file to remove, or the filesystem is unavailable. */ }
      throw error;
    }
  }
}
