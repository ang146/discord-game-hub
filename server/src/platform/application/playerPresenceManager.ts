type Identity = { guildId: string; userId: string };
type Transition = "disconnected" | "reconnected" | "expired";
type Presence = {
  connections: Set<string>;
  expiry?: ReturnType<typeof setTimeout>;
};

/** A connection in a different guild cannot maintain this guild's reservation. */
export class PlayerPresenceManager {
  private readonly entries = new Map<string, Presence>();

  constructor(
    private readonly graceMs: number,
    private readonly notify: (identity: Identity, transition: Transition) => void,
  ) {}

  connect({ guildId, userId }: Identity, connectionId: string): () => void {
    const key = JSON.stringify([guildId, userId]);
    const identity = { guildId, userId };
    const entry: Presence = this.entries.get(key) ?? { connections: new Set() };
    this.entries.set(key, entry);
    entry.connections.add(connectionId);
    if (entry.expiry) {
      clearTimeout(entry.expiry);
      entry.expiry = undefined;
      this.notify(identity, "reconnected");
    }

    return () => {
      if (this.entries.get(key) !== entry || !entry.connections.delete(connectionId)) return;
      if (entry.connections.size) return;
      entry.expiry = setTimeout(() => {
        this.entries.delete(key);
        this.notify(identity, "expired");
      }, this.graceMs);
      entry.expiry.unref();
      this.notify(identity, "disconnected");
    };
  }

  dispose(): void {
    for (const entry of this.entries.values()) clearTimeout(entry.expiry);
    this.entries.clear();
  }
}
