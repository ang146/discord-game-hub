import { Room, type CreateRoomInput, type HumanMemberIdentity, type JoinPreference } from "./room";

export class Lobby {
  readonly guildId: string;
  private readonly roomsById = new Map<string, Room>();

  constructor(guildId: string) {
    if (!guildId.trim()) throw new Error("Guild ID is required");
    this.guildId = guildId;
  }

  createRoom(input: CreateRoomInput): Room {
    if (this.roomsById.has(input.roomId)) {
      throw new Error(`Room ${input.roomId} already exists`);
    }
    this.assertMemberIsNotInAnotherRoom(input.creator.memberId);

    const room = new Room(input);
    this.roomsById.set(room.roomId, room);
    return room;
  }

  findRoom(roomId: string): Room | undefined {
    return this.roomsById.get(roomId);
  }

  listRooms(): readonly Room[] {
    return [...this.roomsById.values()];
  }

  joinRoom(
    roomId: string,
    member: HumanMemberIdentity,
    preference: JoinPreference,
  ): void {
    const room = this.requireRoom(roomId);
    this.assertMemberIsNotInAnotherRoom(member.memberId);
    room.addMember(member, preference);
  }

  removeEmptyRoom(roomId: string): void {
    const room = this.requireRoom(roomId);
    if (!room.isEmpty) throw new Error(`Room ${roomId} still has human members`);
    this.roomsById.delete(roomId);
  }

  private requireRoom(roomId: string): Room {
    const room = this.roomsById.get(roomId);
    if (!room) throw new Error(`Room ${roomId} does not exist`);
    return room;
  }

  private assertMemberIsNotInAnotherRoom(memberId: string): void {
    const existingRoom = this.listRooms().find((room) => room.getMember(memberId));
    if (existingRoom) {
      throw new Error(`Member ${memberId} already belongs to room ${existingRoom.roomId}`);
    }
  }
}
