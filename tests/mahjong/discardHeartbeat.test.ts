import { expect, test } from "vitest";
import { initialDiscardHeartbeat, observeDiscardHeartbeat } from "../../client/src/games/mahjong/discardHeartbeat";
import type { MahjongSnapshot } from "../../shared/games/mahjong/v2Mahjong";
import { tableRoom } from "./tableFixture";

const next = (before: MahjongSnapshot, river=before.hand.river): MahjongSnapshot =>
  ({...before,revision:before.revision+1,hand:{...before.hand,river}});

test("new discard pulses across ordinary draws without reanimating historical tiles on join", () => {
  const {game} = tableRoom();
  const initial = initialDiscardHeartbeat(game);
  expect(initial.active).toBe(false);
  const after = next(game,[...game.hand.river,{seat:1,tile:3}]);
  const live = observeDiscardHeartbeat(initial,after);
  expect(live.active).toBe(true);
  expect(observeDiscardHeartbeat(live,next(after)).active).toBe(true);
  expect(observeDiscardHeartbeat(live,{...after,actions:[{kind:"pass"}]}).active).toBe(true);
});

test("claim removing last river tile stops heartbeat instead of moving it to an old tile", () => {
  const {game} = tableRoom();
  const after = next(game,[...game.hand.river,{seat:1,tile:3}]);
  const live = observeDiscardHeartbeat(initialDiscardHeartbeat(game),after);
  const claimed = next(after,after.hand.river.slice(0,-1));
  const stopped = observeDiscardHeartbeat(live,claimed);
  expect(stopped.active).toBe(false);
  const following = next(claimed,[...claimed.hand.river,{seat:2,tile:4}]);
  expect(observeDiscardHeartbeat(stopped,following).active).toBe(true);
});

test("heartbeat stops at settlement, collection, revision gaps and new hands", () => {
  const {game} = tableRoom();
  const after = next(game,[...game.hand.river,{seat:1,tile:3}]);
  const live = observeDiscardHeartbeat(initialDiscardHeartbeat(game),after);
  expect(observeDiscardHeartbeat(live,{...next(after),result:{kind:"exhausted",winner:null,from:null,fan:null,intrinsic:null,awards:[],deltas:[],revealedHands:[]}}).active).toBe(false);
  expect(observeDiscardHeartbeat(live,{...after,collectingUntil:10}).active).toBe(false);
  expect(observeDiscardHeartbeat(live,{...after,revision:after.revision+2}).active).toBe(false);
  expect(observeDiscardHeartbeat(live,{...after,handNumber:after.handNumber+1}).active).toBe(false);
});

test("joining during a real discard claim window can pulse the known latest tile, not a pending added kong", () => {
  const {game} = tableRoom();
  const claims = {...game,hand:{...game.hand,phase:"claims" as const}};
  expect(initialDiscardHeartbeat(claims).active).toBe(true);
  expect(initialDiscardHeartbeat({...claims,hand:{...claims.hand,robbing:{from:1,tile:3}}}).active).toBe(false);
});
