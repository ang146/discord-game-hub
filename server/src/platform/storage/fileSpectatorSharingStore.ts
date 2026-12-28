import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { SpectatorSharingStore } from "../application/spectatorSharingStore";

// The file contains only opted-in account IDs, never hands, cards, sessions or credentials.
// The serving process is the single writer; other application instances need a shared durable store.
export class FileSpectatorSharingStore implements SpectatorSharingStore {
  constructor(private readonly filePath: string) {}

  load(): Iterable<string> {
    let text: string;
    try {
      text = readFileSync(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data) || !data.every(id => typeof id === "string" && id.length > 0)) {
      throw new Error("Invalid spectator sharing preference file");
    }
    return data;
  }

  save(enabledUsers: ReadonlySet<string>): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporary = this.filePath + "." + randomUUID() + ".tmp";
    try {
      writeFileSync(temporary, JSON.stringify([...enabledUsers].sort()) + "\n",
        { encoding: "utf8", flag: "wx", mode: 0o600 });
      renameSync(temporary, this.filePath);
    } catch (error) {
      try { unlinkSync(temporary); } catch { /* No temporary file to remove, or the filesystem is unavailable. */ }
      throw error;
    }
  }
}
