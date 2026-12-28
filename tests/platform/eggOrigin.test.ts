import { expect, test } from "vitest";
import { eggOrigin } from "../../client/src/platform/eggThrows";
import { tableRoom } from "../mahjong/tableFixture";

test("spectator eggs originate at the viewport top-right even when their avatar is visible", () => {
  const base = tableRoom();
  const room = { ...base, members: base.members.map(member => member.userId === "1"
    ? { ...member, role: "SPECTATOR" as const, seatNumber: null }
    : member) };
  const avatar = () => [240, 300] as [number, number];
  expect(eggOrigin("1", room, 1361, 800, avatar)).toEqual([1361, 0]);
  expect(eggOrigin("1", room, 480, 280, () => undefined)).toEqual([480, 0]);
  expect(eggOrigin("0", room, 1361, 800, avatar)).toEqual([240, 300]);
  expect(eggOrigin("1", null, 1361, 800, avatar)).toEqual([240, 300]);
  expect(eggOrigin("0", room, 1361, 800, () => undefined)).toEqual([680.5, 800]);
});
