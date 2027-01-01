import { expect, test } from "vitest";
import { eggImpactPosition, eggOrigin } from "../../client/src/platform/eggThrows";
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

test.each([[1361, 800], [844, 390], [500, 500], [320, 640]])("egg impact stays near the centre and inside %ix%i", (w, h) => {
  const halfW = Math.min(w * .70, h * .65) * 1.15 / 2;
  const halfH = Math.min(w * .50, h * .45) * 1.15 / 2;
  const low = eggImpactPosition(w, h, () => 0);
  const high = eggImpactPosition(w, h, () => 1);
  expect(low[0]).toBeGreaterThanOrEqual(Math.max(w * .30 - 1e-9, halfW - 1e-9));
  expect(low[1]).toBeGreaterThanOrEqual(Math.max(h * .30 - 1e-9, halfH - 1e-9));
  expect(high[0]).toBeLessThanOrEqual(Math.min(w * .70 + 1e-9, w - halfW + 1e-9));
  expect(high[1]).toBeLessThanOrEqual(Math.min(h * .70 + 1e-9, h - halfH + 1e-9));
  expect(low[0]).toBeLessThan(w / 2);
  expect(low[1]).toBeLessThan(h / 2);
  expect(high[0]).toBeGreaterThan(w / 2);
  expect(high[1]).toBeGreaterThan(h / 2);
  expect(eggImpactPosition(w, h, () => .5)).toEqual([w / 2, h / 2]);
});

test("opposing random samples favour the centre", () => {
  const values = [0, 1, .9, .1];
  expect(eggImpactPosition(1200, 700, () => values.shift()!)).toEqual([600, 350]);
});
