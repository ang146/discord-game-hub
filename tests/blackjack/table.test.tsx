import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { BlackjackTable, type BlackjackTableSnapshot } from "../../client/src/games/blackjack/BlackjackTable";
import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import { betting, playing, room } from "./tableFixture";

const noop = async () => {};
function render(game?: BlackjackTableSnapshot, userId = "2", t = en, snapshot = room) {
  return renderToStaticMarkup(
    <LocaleContext.Provider value={{ t, preference: "auto", change: noop }}>
      <BlackjackTable
        room={snapshot}
        game={game}
        userId={userId}
        busy={false}
        onAct={noop}
        onBet={noop}
        onReady={noop}
        onSpectate={noop}
        onTakeSeat={noop}
      />
    </LocaleContext.Provider>,
  );
}
test("waiting and betting share six avatars and only the local bettor has a target", () => {
  for (const html of [render(), render(betting())]) {
    expect(html.match(/data-seat=/g)).toHaveLength(6);
    expect(html.match(/data-avatar=/g)).toHaveLength(6);
  }
  expect(render().match(/<button/g)).toHaveLength(2);
  expect(render(betting()).match(/Place bet/g)).toHaveLength(1);
  expect(render(betting(), "viewer")).not.toContain("Place bet");
  expect(render(betting(600))).toContain('role="timer">8');
  expect(render(betting(600), "2", zhHK)).toContain("落注");
});
test("both locales keep the Blackjack name, natural and printed rules during play", () => {
  for (const locale of [zhHK, en]) {
    const html = render({
      ...playing(), phase: "settlement", activeTurn: null,
      settlement: { roundId: "round", entries: [
        { seat: 2, userId: "2", netPoints: "900", hands: [
          { handIndex: 0, outcome: "blackjack", bet: 600, netPoints: "900" },
        ] },
      ] },
    }, "2", locale);
    expect(html).toContain('aria-label="Blackjack ');
    expect(html).toContain("Blackjack +9");
    expect(html).toContain("BLACKJACK PAYS 3 TO 2");
    expect(html).toContain("Dealer must draw to 16 and stand on all 17s");
  }
});

test("maximum initial wager, permissions and expired offers disable edits", () => {
  for (const game of [betting(50000), { ...betting(600), canBet: false }, { ...betting(600), serverTime: 9000 }]) {
    const html = render(game);
    expect(html).toMatch(/aria-label="Place bet 100" disabled/);
    expect(html).toMatch(/disabled="" aria-label="Double bet"/);
  }
  expect(render(betting(50000))).not.toMatch(/disabled="">Clear/);
});
test("public cards, exact turn ownership, hidden dealer and no re-split", () => {
  const game = playing();
  for (const html of [render(game), render(game, "viewer")]) {
    expect(html.match(/>8<\/span>/g)).toHaveLength(24);
    expect(html).toContain('aria-label="Hole card"');
    expect(html).toContain('role="timer">15');
  }
  expect(render(game)).toContain(">Split<");
  expect(render(playing(true))).not.toContain(">Split<");
  expect(render({ ...game, mySeat: null })).not.toContain(">Hit<");
  expect(render(game, "viewer")).not.toContain(">Hit<");
  expect(render({ ...game, serverTime: 16000 })).toContain('disabled="">Hit');
  expect(render(game, "2", zhHK)).toContain("分牌");
});
test("settlement preserves signed points and reveals dealer", () => {
  const game = playing();
  const html = render({
    ...game,
    phase: "settlement",
    activeTurn: null,
    settlementPending: true,
    dealer: {
      cards: [...game.dealer.cards, { rank: "7", suit: "♣" }],
      hiddenCards: 0,
      value: { total: 17, bust: false, soft: false },
    },
    settlement: {
      roundId: "round",
      entries: [
        { seat: 2, userId: "2", netPoints: "-1200", hands: [] },
        { seat: 0, userId: "0", netPoints: "600", hands: [] },
      ],
    },
  });
  expect(html).toContain("-12");
  expect(html).toContain("+6");
  expect(html).toContain("Saving score");
  expect(html).not.toContain("Hole card");
});
test("waiting respects omitted totals and play uses only exact session scores by identity", () => {
  const snapshot = {
    ...room,
    members: room.members.map(m => m.userId === "2" ? { ...m, permanentScore: "987654321" } : m),
  };
  const waiting = render(undefined, "2", en, snapshot);
  expect(waiting.match(/Total score/g)).toHaveLength(1);
  expect(waiting).toContain("987654321");
  const game = { ...betting(), sessionScores: { "2": "9007199254740993", "0": "-1100" } };
  const html = render(game, "2", en, { ...snapshot, status: "IN_PLAY" });
  expect(html).not.toContain("987654321");
  expect(html).not.toContain("Total score");
  expect(html).toContain("+90,071,992,547,409.93");
  expect(html).toContain("-11");
  expect(html.match(/Session score/g)).toHaveLength(6);
});

test("split results show both hand deltas even when the net is zero", () => {
  const html = render({
    ...playing(true), phase: "settlement", activeTurn: null,
    settlement: { roundId: "round", entries: [
      { seat: 2, userId: "2", netPoints: "0", hands: [
        { handIndex: 0, outcome: "loss", bet: 600, netPoints: "-600" },
        { handIndex: 1, outcome: "win", bet: 600, netPoints: "600" },
      ] },
    ] },
  });
  expect(html).toContain("Loss -6");
  expect(html).toContain("Win +6");
});

test("natural Blackjack on a 100 chip bet displays 1.5 shared points",()=>{
  const html=render({...playing(),phase:"settlement",activeTurn:null,settlement:{roundId:"round",entries:[
    {seat:2,userId:"2",netPoints:"150",hands:[]},
  ]},sessionScores:{"2":"150"}});
  expect(html).toContain("+1.5");
  expect(html).not.toContain("+150");
});
