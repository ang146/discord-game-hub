import {
  assertValidGameDefinition,
  type GameDefinition,
  type GameRuntime,
} from "./game";

export type RoomStatus = "WAITING" | "IN_PLAY";
export type RoomMemberRole = "SEATED_PLAYER" | "SPECTATOR";
export type JoinPreference = "AUTO_SEAT" | "SPECTATE";
export type PreGameConfiguration = Readonly<Record<string, unknown>>;

export type HumanMemberIdentity = Readonly<{
  memberId: string;
  displayName: string;
  avatarUrl?: string;
}>;

export type RoomMember = HumanMemberIdentity &
  Readonly<{
    joinedOrder: number;
    role: RoomMemberRole;
    seatNumber: number | null;
  }>;

export type RoomSeat = Readonly<{
  seatNumber: number;
  memberId: string | null;
  seatedOrder: number | null;
}>;

export type CreateRoomInput = Readonly<{
  roomId: string;
  name: string;
  creator: HumanMemberIdentity;
  selectedGame: GameDefinition;
}>;

type StoredMember = HumanMemberIdentity & {
  joinedOrder: number;
};

type StoredSeat = {
  seatNumber: number;
  memberId: string | null;
  seatedOrder: number | null;
};

export class Room<View = unknown> {
  readonly roomId: string;
  readonly name: string;

  private memberRecords: StoredMember[] = [];
  private seatRecords: StoredSeat[] = [];
  private readyMemberIds = new Set<string>();
  private nextJoinOrder = 1;
  private nextSeatedOrder = 1;
  private currentHostMemberId: string | null;
  private currentSelectedGame: GameDefinition;
  private currentPreGameConfiguration: PreGameConfiguration = {};
  private readonly disconnected = new Set<string>();
  private countdownDeadline: number | null = null;
  private currentStatus: RoomStatus = "WAITING";
  private currentActiveGame: GameRuntime<View> | null = null;

  constructor(input: CreateRoomInput) {
    if (!input.roomId.trim()) throw new Error("Room ID is required");
    if (!input.name.trim()) throw new Error("Room name is required");
    assertValidGameDefinition(input.selectedGame);
    assertValidMember(input.creator);

    this.roomId = input.roomId;
    this.name = input.name;
    this.currentSelectedGame = input.selectedGame;
    this.currentHostMemberId = input.creator.memberId;
    this.seatRecords = createEmptySeats(input.selectedGame.maxPlayers);

    this.addMember(input.creator, "AUTO_SEAT");
  }

  get hostMemberId(): string | null {
    return this.currentHostMemberId;
  }

  get selectedGame(): GameDefinition {
    return this.currentSelectedGame;
  }

  get preGameConfiguration(): PreGameConfiguration {
    return this.currentPreGameConfiguration;
  }

  get status(): RoomStatus {
    return this.currentStatus;
  }

  get activeGame(): GameRuntime<View> | null {
    return this.currentActiveGame;
  }

  get activeSeatChangesAllowed(): boolean {
    return this.currentActiveGame?.canChangeSeats?.() === true;
  }

  get members(): readonly RoomMember[] {
    return this.memberRecords.map((member) => this.toMemberView(member));
  }

  get seats(): readonly RoomSeat[] {
    return this.seatRecords.map((seat) => ({ ...seat }));
  }

  get seatedMembers(): readonly RoomMember[] {
    return this.members.filter((member) => member.role === "SEATED_PLAYER");
  }

  get spectators(): readonly RoomMember[] {
    return this.members.filter((member) => member.role === "SPECTATOR");
  }

  get isEmpty(): boolean {
    return this.memberRecords.length === 0;
  }

  getMember(memberId: string): RoomMember | undefined {
    const member = this.memberRecords.find((candidate) => candidate.memberId === memberId);
    return member ? this.toMemberView(member) : undefined;
  }

  addMember(identity: HumanMemberIdentity, preference: JoinPreference): RoomMember {
    assertValidMember(identity);
    if (this.getStoredMember(identity.memberId)) {
      throw new Error(`Member ${identity.memberId} already belongs to room ${this.roomId}`);
    }

    const member: StoredMember = {
      ...identity,
      joinedOrder: this.nextJoinOrder++,
    };
    this.memberRecords.push(member);

    if (preference === "AUTO_SEAT" && (this.status === "WAITING" || this.activeSeatChangesAllowed)) {
      const seat = this.assignAvailableSeat(member.memberId);
      if (seat) this.currentActiveGame?.onSeatChange?.();
    }

    return this.toMemberView(member);
  }

  moveToSpectator(memberId: string): void {
    if (!this.activeSeatChangesAllowed && !this.currentActiveGame?.intermission) this.assertWaiting();
    this.requireMember(memberId);
    const seats = this.seatRecords.filter((candidate) => candidate.memberId === memberId);
    if (!seats.length) throw new Error(`Member ${memberId} is already a spectator`);
    this.releaseSeats(memberId, seats);
  }

  /** Explicitly release just one owned seat in a multi-seat game. */
  leaveSeat(memberId: string, seatNumber: number): void {
    if (!this.currentSelectedGame.allowMultipleSeats) throw new Error("Individual seat release is not supported");
    if (!this.activeSeatChangesAllowed) this.assertWaiting();
    this.requireMember(memberId);
    const seat = this.seatRecords.find(candidate => candidate.seatNumber === seatNumber && candidate.memberId === memberId);
    if (!seat) throw new Error("Requested seat is not owned by member");
    this.releaseSeats(memberId, [seat]);
  }

  private releaseSeats(memberId: string, seats: readonly StoredSeat[]): void {
    for (const seat of seats) clearSeat(seat);
    this.countdownDeadline = null;
    if (this.currentStatus === "WAITING") {
      if (this.currentSelectedGame.allowMultipleSeats) this.readyMemberIds.delete(memberId);
      else this.readyMemberIds.clear();
    }
    // Notify once after all released seats are cleared, including full-room departure.
    this.currentActiveGame?.onSeatChange?.();
  }

  takeAvailableSeat(memberId: string, seatNumber?: number): number {
    if (!this.activeSeatChangesAllowed && (seatNumber !== undefined || !this.currentActiveGame?.intermission)) {
      this.assertWaiting();
    }
    this.requireMember(memberId);
    if (this.seatRecords.some((seat) => seat.memberId === memberId) &&
        (!this.currentSelectedGame.allowMultipleSeats || seatNumber === undefined)) {
      throw new Error(`Member ${memberId} is already seated`);
    }

    const seat = this.assignAvailableSeat(memberId, seatNumber);
    if (!seat) throw new Error(`Room ${this.roomId} has no available seat`);
    if (this.currentSelectedGame.allowMultipleSeats) this.readyMemberIds.delete(memberId);
    this.currentActiveGame?.onSeatChange?.();
    return seat.seatNumber;
  }

  moveToAvailableSeat(memberId: string, seatNumber: number): void {
    if (!this.activeSeatChangesAllowed) this.assertWaiting();
    this.requireMember(memberId);
    if (this.currentSelectedGame.allowMultipleSeats) throw new Error("Use takeAvailableSeat and leaveSeat in multi-seat games");
    const source = this.seatRecords.find((seat) => seat.memberId === memberId);
    const target = this.seatRecords.find((seat) => seat.seatNumber === seatNumber && seat.memberId === null);
    if (!source) throw new Error(`Member ${memberId} is not seated`);
    if (!target) throw new Error(`Room ${this.roomId} has no available requested seat`);

    // Validate both seats before changing either. The member remains seated
    // throughout, keeping their existing occupancy order and host ownership.
    target.memberId = memberId;
    target.seatedOrder = source.seatedOrder;
    clearSeat(source);
    this.readyMemberIds.delete(memberId);
    this.countdownDeadline = null;
    this.currentActiveGame?.onSeatChange?.();
  }

  transferHost(requestingHostId: string, newHostId: string): void {
    if (this.currentHostMemberId !== requestingHostId) {
      throw new Error("Only the current host may transfer host ownership");
    }
    this.requireMember(newHostId);
    this.currentHostMemberId = newHostId;
  }

  leave(memberId: string): void {
    const member = this.requireMember(memberId);
    const occupiedSeats = this.seatRecords.filter((seat) => seat.memberId === memberId);

    if (occupiedSeats.length) this.releaseSeats(memberId, occupiedSeats);
    this.disconnected.delete(memberId);
    this.memberRecords = this.memberRecords.filter((candidate) => candidate !== member);

    if (this.currentHostMemberId === memberId) {
      this.currentHostMemberId = this.oldestRemainingMember()?.memberId ?? null;
    }
  }

  selectGame(requestingHostId: string, game: GameDefinition): void {
    this.requireHost(requestingHostId);
    this.assertWaiting();
    assertValidGameDefinition(game);

    this.currentSelectedGame = game;
    this.currentPreGameConfiguration = {};
    this.countdownDeadline = null;
    this.readyMemberIds.clear();
    // Keep each member's earliest occupied seat before ordinary game resizing.
    // The existing resize policy then retains the earliest distinct occupants.
    if (!game.allowMultipleSeats) {
      const seen = new Set<string>();
      for (const seat of [...this.seatRecords].sort((a,b) => (a.seatedOrder ?? 0) - (b.seatedOrder ?? 0))) {
        if (seat.memberId === null) continue;
        if (seen.has(seat.memberId)) clearSeat(seat);
        else seen.add(seat.memberId);
      }
    }
    this.resizeSeats(game.maxPlayers);
  }

  updatePreGameConfiguration(
    requestingHostId: string,
    configuration: PreGameConfiguration,
  ): void {
    this.requireHost(requestingHostId);
    this.assertWaiting();
    this.currentPreGameConfiguration = { ...configuration };
    this.countdownDeadline = null;
    this.readyMemberIds.clear();
  }

  setReady(memberId: string, ready: boolean): void {
    if (this.currentStatus === "IN_PLAY") {
      throw new Error("Pre-game readiness is unavailable while a game is in play");
    }
    this.requireMember(memberId);
    if (!this.seatRecords.some((seat) => seat.memberId === memberId)) {
      throw new Error("Only seated members have pre-game ready state");
    }

    if (ready) {
      this.readyMemberIds.add(memberId);
    } else {
      this.countdownDeadline = null;
      this.readyMemberIds.delete(memberId);
    }
  }

  get startsAt(): number | null {
    return this.countdownDeadline;
  }

  isDisconnected(memberId: string): boolean {
    return this.disconnected.has(memberId);
  }

  setConnected(memberId: string, connected: boolean): void {
    if (connected) this.disconnected.delete(memberId);
    else this.disconnected.add(memberId);
  }

  updateCountdown(now: number, runtimeAvailable: boolean): void {
    if (!runtimeAvailable || !this.canStart()) this.countdownDeadline = null;
    else this.countdownDeadline ??= now + 5_000;
  }

  endGame(): void {
    this.currentActiveGame = null;
    this.currentStatus = "WAITING";
    this.readyMemberIds.clear();
  }

  isReady(memberId: string): boolean {
    return this.readyMemberIds.has(memberId);
  }

  canStart(): boolean {
    const seated = this.seatedMembers;
    return (
      this.currentStatus === "WAITING" &&
      this.currentActiveGame === null &&
      seated.length >= this.currentSelectedGame.minHumanPlayers &&
      seated.every(({ memberId }) => this.isReady(memberId) && !this.isDisconnected(memberId))
    );
  }

  activateGame(runtime: GameRuntime<View>): void {
    if (!this.canStart()) throw new Error("Room is not ready to start");
    if (runtime.gameId !== this.currentSelectedGame.gameId) {
      throw new Error("Game runtime does not match the selected game");
    }

    this.countdownDeadline = null;
    this.readyMemberIds.clear();
    this.currentActiveGame = runtime;
    this.currentStatus = "IN_PLAY";
  }

  private toMemberView(member: StoredMember): RoomMember {
    const seat = this.seatRecords.filter(candidate => candidate.memberId === member.memberId)
      .sort((a,b) => (a.seatedOrder ?? 0) - (b.seatedOrder ?? 0))[0];
    return {
      ...member,
      role: seat ? "SEATED_PLAYER" : "SPECTATOR",
      seatNumber: seat?.seatNumber ?? null,
    };
  }

  private getStoredMember(memberId: string): StoredMember | undefined {
    return this.memberRecords.find((member) => member.memberId === memberId);
  }

  private requireMember(memberId: string): StoredMember {
    const member = this.getStoredMember(memberId);
    if (!member) throw new Error(`Member ${memberId} does not belong to room ${this.roomId}`);
    return member;
  }

  private requireHost(memberId: string): void {
    if (this.currentHostMemberId !== memberId) throw new Error("Only the host may perform this action");
  }

  private assertWaiting(): void {
    if (this.currentStatus !== "WAITING") throw new Error("Room setup may only change while waiting");
  }

  private assignAvailableSeat(memberId: string, seatNumber?: number): StoredSeat | undefined {
    const seat = this.seatRecords.find(candidate =>
      candidate.memberId === null && (seatNumber === undefined || candidate.seatNumber === seatNumber)
    );
    if (!seat) return undefined;

    this.countdownDeadline = null;
    seat.memberId = memberId;
    seat.seatedOrder = this.nextSeatedOrder++;
    return seat;
  }

  private oldestRemainingMember(): StoredMember | undefined {
    return [...this.memberRecords].sort((a, b) => a.joinedOrder - b.joinedOrder)[0];
  }

  private resizeSeats(maxPlayers: number): void {
    if (maxPlayers >= this.seatRecords.length) {
      for (let seatNumber = this.seatRecords.length + 1; seatNumber <= maxPlayers; seatNumber++) {
        this.seatRecords.push({ seatNumber, memberId: null, seatedOrder: null });
      }
      return;
    }

    const occupied = this.seatRecords.filter((seat) => seat.memberId !== null);
    const overflowCount = Math.max(0, occupied.length - maxPlayers);
    const movedToSpectator = [...occupied]
      .sort((a, b) => (b.seatedOrder ?? 0) - (a.seatedOrder ?? 0))
      .slice(0, overflowCount);
    const movedIds = new Set(movedToSpectator.map((seat) => seat.memberId as string));

    for (const memberId of movedIds) this.readyMemberIds.delete(memberId);

    const retainedInRange = this.seatRecords
      .slice(0, maxPlayers)
      .map((seat) => (movedIds.has(seat.memberId ?? "") ? emptySeat(seat.seatNumber) : { ...seat }));
    const retainedOutOfRange = this.seatRecords
      .slice(maxPlayers)
      .filter((seat) => seat.memberId !== null && !movedIds.has(seat.memberId));

    for (const displacedSeat of retainedOutOfRange) {
      const destination = retainedInRange.find((seat) => seat.memberId === null);
      if (!destination) throw new Error("Unable to retain seated member while resizing room seats");
      destination.memberId = displacedSeat.memberId;
      destination.seatedOrder = displacedSeat.seatedOrder;
    }

    this.seatRecords = retainedInRange;
  }
}

function assertValidMember(member: HumanMemberIdentity): void {
  if (!member.memberId.trim()) throw new Error("Member ID is required");
  if (!member.displayName.trim()) throw new Error("Member display name is required");
}

function createEmptySeats(count: number): StoredSeat[] {
  return Array.from({ length: count }, (_, index) => emptySeat(index + 1));
}

function emptySeat(seatNumber: number): StoredSeat {
  return { seatNumber, memberId: null, seatedOrder: null };
}

function clearSeat(seat: StoredSeat): void {
  seat.memberId = null;
  seat.seatedOrder = null;
}
