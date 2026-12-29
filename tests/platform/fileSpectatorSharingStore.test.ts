import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { FileSpectatorSharingStore } from "../../server/src/platform/storage/fileSpectatorSharingStore";

const key = "01".repeat(32); // Synthetic test material only.
const otherKey = "02".repeat(32);
const account = "123456789012345678";
const secondAccount = "987654321012345678";

describe("encrypted spectator sharing preferences", () => {
  let dir: string;
  let legacy: string;
  let encrypted: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "encrypted-sharing-"));
    legacy = join(dir, "sharing.json");
    encrypted = legacy + ".enc";
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("requires a valid runtime key (even with no stored data)", () => {
    for (const invalid of [undefined, "", "abc", "zz".repeat(32), "00".repeat(31), "00".repeat(33)]) {
      expect(() => new FileSpectatorSharingStore(legacy, invalid)).toThrow("SPECTATOR_SHARING_KEY");
    }
    expect(readdirSync(dir)).toEqual([]);
  });

  test("defaults to private, creates encrypted marker and persists encrypted opt-ins", () => {
    const store = new FileSpectatorSharingStore(legacy, key);
    expect([...store.load()]).toEqual([]);
    expect(readdirSync(dir)).toEqual(["sharing.json.enc"]);
    store.save(new Set([account, secondAccount]));
    const disk = readFileSync(encrypted, "utf8");
    expect(disk).not.toContain(account);
    expect(disk).not.toContain(secondAccount);
    expect(disk).not.toContain(key);
    expect(JSON.parse(disk)).toMatchObject({ version: 1 });
    if (process.platform !== "win32") expect(statSync(encrypted).mode & 0o777).toBe(0o600);
    expect([...new FileSpectatorSharingStore(legacy, key).load()]).toEqual([account, secondAccount]);
    store.save(new Set([account, secondAccount]));
    expect(readFileSync(encrypted, "utf8")).not.toEqual(disk);
    store.save(new Set([secondAccount]));
    expect([...new FileSpectatorSharingStore(legacy, key).load()]).toEqual([secondAccount]);
    store.save(new Set());
    expect([...new FileSpectatorSharingStore(legacy, key).load()]).toEqual([]);
    expect(readdirSync(dir)).toEqual(["sharing.json.enc"]);
  });

  test("migrates existing opt-ins and removes legacy plaintext only after encryption", () => {
    writeFileSync(legacy, JSON.stringify([account, secondAccount]));
    expect([...new FileSpectatorSharingStore(legacy, key).load()]).toEqual([account, secondAccount]);
    expect(readdirSync(dir)).toEqual(["sharing.json.enc"]);
    expect(readFileSync(encrypted, "utf8")).not.toContain(account);
    // Recover after a crash between the encrypted rename and legacy unlink.
    writeFileSync(legacy, JSON.stringify(["stale-account"]));
    expect([...new FileSpectatorSharingStore(legacy, key).load()]).toEqual([account, secondAccount]);
    expect(readdirSync(dir)).toEqual(["sharing.json.enc"]);
  });

  test("wrong key and corrupt ciphertext fail closed without falling back to plaintext or logging IDs", () => {
    const store = new FileSpectatorSharingStore(legacy, key);
    store.save(new Set([account]));
    const original = readFileSync(encrypted, "utf8");
    writeFileSync(legacy, JSON.stringify([secondAccount]));
    expect(() => new FileSpectatorSharingStore(legacy, otherKey).load())
      .toThrow("Unable to authenticate encrypted spectator sharing preferences");
    expect(readFileSync(encrypted, "utf8")).toBe(original);
    expect(readFileSync(legacy, "utf8")).toContain(secondAccount);
    const data = JSON.parse(original);
    for (const edited of [
      { ...data, version: 2 },
      { ...data, nonce: Buffer.alloc(12).toString("base64") },
      { ...data, tag: Buffer.alloc(16).toString("base64") },
      { ...data, ciphertext: Buffer.alloc(32).toString("base64") },
      [account],
    ]) {
      writeFileSync(encrypted, JSON.stringify(edited));
      expect(() => store.load()).toThrow("Unable to authenticate encrypted spectator sharing preferences");
      expect(() => store.load()).not.toThrow(account);
      expect(readFileSync(legacy, "utf8")).toContain(secondAccount);
    }
    writeFileSync(encrypted, account + " malformed secret input");
    expect(() => store.load()).toThrow("Unable to authenticate encrypted spectator sharing preferences");
    expect(() => store.load()).not.toThrow(account);
  });

  test("invalid legacy JSON does not leak IDs or write a replacement", () => {
    writeFileSync(legacy, account + " invalid");
    expect(() => new FileSpectatorSharingStore(legacy, key).load())
      .toThrow("Invalid spectator sharing preference file");
    expect(() => new FileSpectatorSharingStore(legacy, key).load()).not.toThrow(account);
    expect(readdirSync(dir)).toEqual(["sharing.json"]);
  });
});
