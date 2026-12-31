import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { GameSelector } from "../../client/src/platform/GameDialogs";
import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import type { V2GameDefinitionSnapshot } from "../../client/src/platform/types";

const game = (gameId: string, displayName: string): V2GameDefinitionSnapshot =>
  ({gameId, displayName, minHumanPlayers:1, maxPlayers:4});
const poker = game("poker","Poker"), blackjack = game("blackjack","Blackjack");
const bigTwo = game("big-two","Big Two"), mahjong = game("mahjong","Mahjong");
const render = (games: V2GameDefinitionSnapshot[], t = en, selected = "blackjack") =>
  renderToStaticMarkup(createElement(LocaleContext.Provider, {value:{t,preference:"auto",change:()=>{}}},
    createElement(GameSelector,{games,selected,choose:()=>{},close:()=>{}})));

describe("categorised game selection", () => {
  test("shows only registered games and hides empty sections",()=>{
    const html=render([bigTwo, mahjong]);
    expect(html).toContain('data-category="cards"');
    expect(html).not.toContain('data-category="casino"');
    expect(html).not.toContain("Blackjack");
    expect(html).not.toContain('data-category="other"');
  });
  test("groups casino entries together regardless of incoming order",()=>{
    const html=render([poker, mahjong, blackjack, bigTwo, game("new-game","New game")]);
    const cards=html.indexOf('data-category="cards"'), casino=html.indexOf('data-category="casino"'), other=html.indexOf('data-category="other"');
    expect(cards).toBeGreaterThan(-1);
    expect(casino).toBeGreaterThan(cards);
    expect(other).toBeGreaterThan(casino);
    expect(html.slice(cards,casino)).toContain(en.mahjong);
    expect(html.slice(cards,casino)).toContain(en.game);
    expect(html.slice(casino,other)).toContain("Poker");
    expect(html.slice(casino,other)).toContain("Blackjack");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.slice(other)).toContain("New game");
  });
  test("shows the licensed photographs, not placeholders, for the three existing games",()=>{
    const html=render([bigTwo, mahjong, blackjack, poker]);
    for (const game of [bigTwo, mahjong, blackjack]) expect(html).toContain('data-game-artwork="'+game.gameId+'"');
    expect(html.match(/<img /g)).toHaveLength(3);
    expect(html).not.toContain('data-game-artwork="poker"');
  });
  test("localises category labels and keeps the Blackjack name",()=>{
    const html=render([bigTwo, mahjong, blackjack],zhHK);
    expect(html).toContain("牌類遊戲");
    expect(html).toContain("賭場類遊戲");
    expect(html).toContain("Blackjack");
    expect(html).toContain("鋤大Dee");
  });
});
