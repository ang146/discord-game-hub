import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, openSync, closeSync, fsyncSync } from "node:fs";
import { dirname } from "node:path";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import type { ScoreState, ScoreStore } from "../application/scoreService";

const AAD = Buffer.from("discord-game-hub:account-score:v1");
const VERSION = 1;

function bytes(value: unknown, length?: number): Buffer {
  if (typeof value !== "string") throw new Error("Invalid score format");
  const buffer = Buffer.from(value, "base64");
  if (!buffer.length || buffer.toString("base64") !== value || (length !== undefined && buffer.length !== length)) {
    throw new Error("Invalid score format");
  }
  return buffer;
}

function parseMap<T>(data: unknown, parse: (value: unknown) => T): Map<string, T> {
  if (!Array.isArray(data)) throw new Error("Invalid score format");
  const result = new Map<string, T>();
  for (const pair of data) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" ||
        !pair[0] || result.has(pair[0])) throw new Error("Invalid score format");
    result.set(pair[0], parse(pair[1]));
  }
  return result;
}

function parseState(text: string): ScoreState {
  const raw: unknown = JSON.parse(text);
  if (!raw || typeof raw !== "object" || !("balances" in raw) || !("settledThrough" in raw)) {
    throw new Error("Invalid score format");
  }
  const balances = parseMap(raw.balances, value => {
    if (typeof value !== "string" || !/^(0|-?[1-9][0-9]*)$/.test(value)) throw new Error("Invalid score format");
    return BigInt(value);
  });
  const settledThrough = parseMap(raw.settledThrough, value => {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error("Invalid score format");
    return value;
  });
  // Older authenticated v1 score files have no visibility field; absence means public.
  const privateAccounts = new Set<string>();
  if ("privateAccounts" in raw) {
    if (!Array.isArray(raw.privateAccounts)) throw new Error("Invalid score format");
    for (const id of raw.privateAccounts) {
      if (typeof id !== "string" || !id || privateAccounts.has(id)) throw new Error("Invalid score format");
      privateAccounts.add(id);
    }
  }
  return { balances, settledThrough, privateAccounts };
}

/** The score file and the spectator preference file have distinct derived encryption keys and AAD. */
export class FileScoreStore implements ScoreStore {
  private readonly key: Buffer;

  constructor(private readonly filePath: string, runtimeKeyHex: string | undefined) {
    if (!runtimeKeyHex || !/^[0-9a-fA-F]{64}$/.test(runtimeKeyHex)) {
      throw new Error("SPECTATOR_SHARING_KEY must be a 32-byte hex-encoded key");
    }
    this.key = Buffer.from(hkdfSync("sha256", Buffer.from(runtimeKeyHex, "hex"),
      Buffer.alloc(0), AAD, 32));
  }

  load(): ScoreState {
    let text: string;
    try {
      text = readFileSync(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Unable to read encrypted scores");
      const state = { balances: new Map<string, bigint>(), settledThrough: new Map<string, number>() };
      this.save(state);
      return state;
    }
    try {
      const raw: unknown = JSON.parse(text);
      if (!raw || typeof raw !== "object" || !("version" in raw) || raw.version !== VERSION ||
          !("nonce" in raw) || !("tag" in raw) || !("ciphertext" in raw)) throw new Error("Invalid score format");
      const decipher = createDecipheriv("aes-256-gcm", this.key, bytes(raw.nonce, 12), { authTagLength: 16 });
      decipher.setAAD(AAD);
      decipher.setAuthTag(bytes(raw.tag, 16));
      return parseState(Buffer.concat([decipher.update(bytes(raw.ciphertext)), decipher.final()]).toString("utf8"));
    } catch {
      throw new Error("Unable to authenticate encrypted scores");
    }
  }

  save({ balances, settledThrough, privateAccounts }: ScoreState): void {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce, { authTagLength: 16 });
    cipher.setAAD(AAD);
    const plaintext = JSON.stringify({
      balances: [...balances].map(([id, score]) => [id, String(score)]),
      settledThrough: [...settledThrough],
      privateAccounts: [...(privateAccounts ?? [])].sort(),
    });
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const data = JSON.stringify({ version: VERSION, nonce: nonce.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") }) + "\n";
    const temp = this.filePath + "." + randomUUID() + ".tmp";
    let fd: number | undefined;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      fd = openSync(temp, "wx", 0o600);
      writeFileSync(fd, data, "utf8");
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(temp, this.filePath);
    } catch {
      if (fd !== undefined) try { closeSync(fd); } catch { /* Already closed. */ }
      try { unlinkSync(temp); } catch { /* No temporary file, or storage unavailable. */ }
      throw new Error("Unable to persist encrypted scores");
    }
  }
}
