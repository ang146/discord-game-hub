// Persist exact hundredths of a shared point, without floating point arithmetic.
// Game-specific conversion happens at settlement. Existing stored integers are preserved.
export const SCORE_UNITS_PER_POINT = 100n;

export function formatAccountScore(units:bigint):string {
  const absolute=units<0n?-units:units;
  const whole=absolute/SCORE_UNITS_PER_POINT;
  const fraction=absolute%SCORE_UNITS_PER_POINT;
  const decimal=fraction===0n?"":"."+String(fraction).padStart(2,"0").replace(/0$/,"");
  return (units<0n?"-":"")+String(whole)+decimal;
}

export type ScoreState = Readonly<{
  balances: ReadonlyMap<string, bigint>;
  settledThrough: ReadonlyMap<string, number>;
  privateAccounts?: ReadonlySet<string>;
}>;

export interface ScoreStore {
  load(): ScoreState;
  save(state: ScoreState): void;
}

/** Only trusted game runtimes can register/settle rounds; never expose this to clients. */
export interface ScoreRounds {
  begin(runtimeId: string, round: number, accountIds: readonly string[]): void;
  settle(runtimeId: string, round: number, deltas: ReadonlyMap<string, bigint>): boolean;
  cancel(runtimeId: string, round: number): void;
}

type PendingRound = { round: number; accounts: ReadonlySet<string>; deltas?: ReadonlyMap<string, bigint> };

export class ScoreService implements ScoreRounds {
  private state: ScoreState;
  private readonly pending = new Map<string, PendingRound>();
  private retryTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly store?: ScoreStore) {
    this.state = store?.load() ?? { balances: new Map(), settledThrough: new Map() };
  }

  score(accountId: string): bigint {
    return this.state.balances.get(accountId) ?? 0n;
  }

  isPublic(accountId: string): boolean {
    return !this.state.privateAccounts?.has(accountId);
  }

  setPublic(accountId: string, scorePublic: boolean): void {
    if (this.isPublic(accountId) === scorePublic) return;
    const privateAccounts = new Set(this.state.privateAccounts);
    if (scorePublic) privateAccounts.delete(accountId);
    else privateAccounts.add(accountId);
    this.write({ ...this.state, privateAccounts });
  }

  hasPending(accountId: string): boolean {
    return [...this.pending.values()].some(({ accounts }) => accounts.has(accountId));
  }

  begin(runtimeId: string, round: number, accountIds: readonly string[]): void {
    if (!runtimeId || !Number.isSafeInteger(round) || round <= 0 || accountIds.some(id => !id)) {
      throw new Error("Invalid score round");
    }
    if (round <= (this.state.settledThrough.get(runtimeId) ?? 0)) return;
    const old = this.pending.get(runtimeId);
    const accounts = new Set(accountIds);
    if (old) {
      if (old.round === round && old.accounts.size === accounts.size &&
          [...accounts].every(id => old.accounts.has(id))) return;
      throw new Error("Score round already pending");
    }
    this.pending.set(runtimeId, { round, accounts });
  }

  settle(runtimeId: string, round: number, deltas: ReadonlyMap<string, bigint>): boolean {
    if (!Number.isSafeInteger(round) || round <= 0) throw new Error("Invalid score round");
    if (round <= (this.state.settledThrough.get(runtimeId) ?? 0)) return false;
    const pending = this.pending.get(runtimeId);
    if (!pending || pending.round !== round || [...deltas].some(([id, n]) =>
      !pending.accounts.has(id) || typeof n !== "bigint")) {
      throw new Error("Invalid score settlement");
    }
    if (pending.deltas && (pending.deltas.size !== deltas.size || [...deltas].some(([id, value]) => pending.deltas?.get(id) !== value))) {
      throw new Error("Score settlement changed after acceptance");
    }
    pending.deltas = new Map(deltas);
    const balances = new Map(this.state.balances);
    for (const [id, delta] of deltas) {
      const next = (balances.get(id) ?? 0n) + delta;
      if (next === 0n) balances.delete(id);
      else balances.set(id, next);
    }
    // Persist one high-water mark per runtime, not an ever-growing list of round deltas.
    const settledThrough = new Map(this.state.settledThrough);
    settledThrough.set(runtimeId, round);
    try {
      this.write({ ...this.state, balances, settledThrough });
    } catch (error) {
      this.scheduleRetry();
      throw error;
    }
    this.pending.delete(runtimeId);
    return true;
  }

  cancel(runtimeId: string, round: number): void {
    const pending = this.pending.get(runtimeId);
    // A completed result awaiting disk recovery is not an abandoned round.
    if (pending?.round === round && !pending.deltas) this.pending.delete(runtimeId);
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      for (const [runtimeId, pending] of this.pending) {
        if (!pending.deltas) continue;
        try { this.settle(runtimeId, pending.round, pending.deltas); }
        catch { /* The accepted result stays pending, and retry remains scheduled. */ }
      }
    }, 1_000);
    this.retryTimer.unref();
  }

  dispose(): void { clearTimeout(this.retryTimer); }

  reset(accountId: string): void {
    if (this.hasPending(accountId)) throw new Error("Account has unresolved score round");
    if (!this.state.balances.has(accountId)) return;
    const balances = new Map(this.state.balances);
    balances.delete(accountId);
    this.write({ ...this.state, balances });
  }

  private write(state: ScoreState): void {
    // Update in-memory state only after the whole multi-account commit succeeds.
    try {
      this.store?.save(state);
    } catch {
      throw new Error("Unable to persist score");
    }
    this.state = state;
  }
}
