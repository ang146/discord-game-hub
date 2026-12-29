import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { BlackjackTable, type BlackjackTableSnapshot } from "../../client/src/games/blackjack/BlackjackTable";
import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import { betting, playing, room } from "./tableFixture";

const noop = async () => {};
function render(game?: BlackjackTableSnapshot, userId = "2", t = en) {
  return renderToStaticMarkup(
    <LocaleContext.Provider value={{ t, preference: "auto", change: noop }}>
      <BlackjackTable
        room={room}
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
  expect(html).toContain("-1,200");
  expect(html).toContain("+600");
  expect(html).toContain("Saving score");
  expect(html).not.toContain("Hole card");
});
