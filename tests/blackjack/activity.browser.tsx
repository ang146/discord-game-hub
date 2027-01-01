import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { LanguageProvider } from "../../client/src/shared/i18n/Language";
import { V2PlatformPage } from "../../client/src/platform/V2PlatformPage";
import { V2_EGG, V2_SNAPSHOT_EVENT, V2_SOCKET_EVENTS as events } from "../../shared/platform/v2SocketEvents";
import { BLACKJACK_ACTION, type BlackjackGameSnapshot } from "../../shared/games/blackjack/types";
import { betting, playing, room } from "./tableFixture";

const games = [
  { ...room.selectedGame, gameId: "big-two", displayName: "Big Two", maxPlayers: 4 },
  { ...room.selectedGame, gameId: "mahjong", displayName: "Hong Kong Mahjong", maxPlayers: 4 },
  room.selectedGame,
];
// Extra registrations exist only in the selector scrolling test, never in the app.
if (location.hash === "#selector-scroll") {
  for (let i=0;i<17;i++) games.push({...room.selectedGame,gameId:"fake-"+i,displayName:"Test game "+(i+1)});
}
const lobby = { guildId: "offline", rooms: [] };
const waiting = {
  ...room, hostUserId: "2",
  members: room.members.map(m => ({ ...m, permanentScore: m.userId === "2" ? "123456" : undefined })),
};
const live = (game: BlackjackGameSnapshot) => ({
  ...room, hostUserId: "2", game, status: "IN_PLAY", hasActiveGame: true, activeGameGameId: "blackjack",
});
const requests: { event: string; payload: unknown; ack: (data: unknown) => void }[] = [];
const listeners = new Set<(snapshot: unknown) => void>();
const eggListeners = new Set<(event: unknown) => void>();
// Only the offline bundle aliases socket.io-client to this module.
export function io() {
  return {
    connected: true,
    io: { on() {}, off() {} },
    on(event: string, fn: (value: unknown) => void) {
      if (event === V2_SNAPSHOT_EVENT) listeners.add(fn);
      if (event === V2_EGG) eggListeners.add(fn);
    },
    off(_event: string, fn: (value: unknown) => void) { listeners.delete(fn); eggListeners.delete(fn); },
    emit(event: string, payload: unknown, ack?: (data: unknown) => void) {
      if (ack) requests.push({ event, payload, ack });
    },
  };
}

const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const find = (selector: string) => document.querySelector<HTMLElement>(selector);
function check(condition: unknown, label: string): asserts condition {
  if (!condition) throw Error(label);
}
function click(label: string) {
  const button = Array.from(document.querySelectorAll("button")).find(b =>
    b.ariaLabel === label || b.textContent === label || b.textContent === label + " ▾");
  check(button && !button.disabled, label);
  flushSync(() => button.click());
}
function push(next: unknown) {
  flushSync(() => listeners.forEach(fn => fn({ games, lobby, room: next })));
}
async function reply(event: string, data: unknown, expected?: object) {
  check(requests.length === 1, event + " pending " + requests.length);
  const request = requests.shift()!;
  check(request.event === event, request.event);
  if (expected) check(JSON.stringify(expected) === JSON.stringify(request.payload), event + " payload");
  request.ack({ ok: true, data });
  await tick();
}
const target = { roomId: "room", runtimeId: "runtime", roundId: "round" };
const split = playing(true);
const settled = {
  ...split, phase: "settlement" as const, activeTurn: null,
  dealer: { cards: [...split.dealer.cards, { rank: "9" as const, suit: "♣" as const }], hiddenCards: 0,
    value: { total: 19, soft: false, bust: false } },
  players: split.players.map(player => ({
    ...player, hands: player.hands.map((hand, index) => ({
      ...hand, status: "stood" as const,
      ...(index === 1 && {
        cards: [...hand.cards, { rank: "2" as const, suit: "♦" as const }, { rank: "K" as const, suit: "♣" as const }],
        value: { ...hand.value, total: 20 },
      }),
    })),
  })),
  settlement: { roundId: "round", entries: [{ seat: 2 as const, userId: "2", netPoints: "0", hands: [
    { handIndex: 0, outcome: "loss" as const, bet: 600, netPoints: "-600" },
    { handIndex: 1, outcome: "win" as const, bet: 600, netPoints: "600" },
  ] }] },
};
function checkLayout(felt: Element) {
  const rect = (el: Element) => el.getBoundingClientRect();
  const boxes = Array.from(document.querySelectorAll(
    "header > *, [data-seat] > *, [data-dealer-cards], [data-dealer-cards] + span, [aria-live=polite], [data-table-countdown=true] > [role=timer], [role=progressbar], [data-action], [role=status]",
  )).filter(el => rect(el).height && rect(el).width && getComputedStyle(el).visibility!=="hidden");
  for (const [i, el] of boxes.entries()) {
    const a = rect(el);
    for (const other of boxes.slice(i + 1)) {
      const b = rect(other);
      check(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
        "collision " + el.className + "/" + other.className + JSON.stringify([a,b]));
    }
  }
  for (const button of document.querySelectorAll("[data-action]")) {
    const icon = rect(button.firstElementChild!);
    const tile = rect(button);
    check(Math.abs(icon.left + icon.right - tile.left - tile.right) < 2 && icon.bottom < tile.bottom - 10,
      "action icon alignment " + button.textContent);
  }
  const seats = Array.from(felt.querySelectorAll<HTMLElement>("[data-seat]")).sort((a,b) => rect(a).left - rect(b).left);
  check(seats.map(seat => seat.dataset.seat).join(",") === "5,3,1,2,4,6", "seat order");
  for (const chip of felt.querySelectorAll<HTMLElement>("[data-wager]")) {
    const ring = rect(chip.parentElement!);
    check(chip.parentElement!.querySelectorAll("[data-wager]").length === 1, "one wager chip");
    const amount = Number(chip.dataset.wager);
    const expected = [5000, 1000, 500, 200, 100].find(value => value <= amount);
    check(Number(chip.dataset.value) === expected && chip.textContent === (amount/100).toLocaleString("en-US"), "floored chip appearance and exact amount");
    for (const label of chip.children) {
      const b = rect(label);
      check(b.left >= ring.left && b.right <= ring.right && b.top >= ring.top && b.bottom <= ring.bottom,
        "chip label outside zone " + label.textContent);
    }
  }
  for (const stack of felt.querySelectorAll("[data-stack]")) {
    const parent = rect(stack.parentElement!);
    check(rect(stack).left >= parent.left && rect(stack).right <= parent.right, "outside hand");
    const next = stack.parentElement!.nextElementSibling?.querySelector("[data-stack]");
    if (next) check(rect(stack).right < rect(next).left, "split collision");
    const cards = Array.from(stack.children);
    for (const [i, wrapper] of cards.entries()) {
      const card = wrapper.firstElementChild!;
      const corner = card.lastElementChild!;
      const box = rect(card);
      check(box.width >= (felt.clientWidth >= 1200 ? 50 : 24), "small card " + box.width);
      if (felt.clientWidth === 1280 && cards.length === 2 && parent.width > 150) {
        check(Math.abs(box.width - felt.clientHeight * .14 * .8) < 1, "card scale");
      }
      check(corner.children.length === 2 && rect(corner).left >= box.left && rect(corner).bottom <= box.bottom,
        "missing index");
      for (const pip of [corner, card.firstElementChild!]) {
        if (!rect(pip).width && pip !== corner && cards.length > 2 && parent.width <= (cards.length >= 6 ? 120 : cards.length === 5 ? 96 : cards.length === 4 ? 80 : 65)) continue;
        const [rank, suit] = Array.from(pip.children);
        check(rank.textContent && suit.textContent && rect(rank).width && rect(suit).width &&
          getComputedStyle(rank).color === getComputedStyle(suit).color, "rank and suit");
        for (const part of [rank, suit]) {
          const b = rect(part);
          check(b.left >= box.left && b.right <= box.right && b.top >= box.top && b.bottom <= box.bottom,
            "index outside card");
          const above = cards[i + 1] && rect(cards[i + 1]);
          check(!above || b.right <= above.left || b.top >= above.bottom, "covered " + part.textContent + " " + (pip === corner ? "BR" : "TL") + " " + JSON.stringify([b,above,box]) + " stack " + cards.length);
        }
      }
      if (cards[i + 1]) {
        const above = rect(cards[i + 1]);
        check(above.left > box.left && above.top < box.top && above.bottom > box.top && above.bottom <= rect(corner).top,
          "covered index " + JSON.stringify([above, rect(corner)]));
      }
    }
  }
}

function checkSettingsSections(expected: string[]) {
  const dialog = find('dialog[open]')!;
  const sections = Array.from(dialog.querySelectorAll<HTMLElement>("[data-settings-section]"));
  check(sections.map(section=>section.dataset.settingsSection).join(",")===expected.join(","), "settings section order");
  check(sections.slice(1).every(section=>getComputedStyle(section).borderTopStyle==="solid"), "settings section separators");
  const footer=sections.at(-1)!;
  check(footer.tagName==="FOOTER" && footer.parentElement!.lastElementChild===footer && footer.querySelectorAll("a").length===2 &&
    footer.querySelector("button")?.textContent==="Credits" && dialog.querySelectorAll("nav a").length===2, "terms, privacy and credits only in bottom footer");
}
async function verify() {
  localStorage.setItem("v2.audio.2", JSON.stringify({ musicMuted: true, effectsMuted: true }));
  // Anchor the fixed room to the requested size during Chrome's initial resize.
  const container = document.getElementById("root")!;
  const [width, height] = location.search.slice(1).split("x").map(Number);
  Object.assign(container.style, { width: width + "px", height: height + "px", transform: "translateZ(0)" });
  const root = createRoot(container);
  const page = <V2PlatformPage sdk={{ channelId: null } as never} userId="2" displayName="Alex" />;
  flushSync(() => root.render(["#locale-layout", "#side-bet-rules"].includes(location.hash) ? <LanguageProvider>{page}</LanguageProvider> : page));
  const bigTwo = { ...waiting, selectedGame: games[0], seats: room.seats.slice(0,4), members: room.members.slice(0,4) };
  if (location.hash === "#room-config") {
    await reply(events.SYNC,{games,lobby,room:null});
    check(!find('[class*=createCard]')&&find('[data-create-room]'),"create moved into room list heading");
    click("Create Room");
    const name=find("#v2-room-name") as HTMLInputElement;
    check(name&&name.value.length>0,"room name inside create dialog");
    const bounds=()=>{const d=find('dialog[open]')!.getBoundingClientRect(),f=find('[class*=roomConfigActions]')!.getBoundingClientRect();return [d.x,d.y,d.width,d.height,f.y,f.height];};
    const initial=bounds();
    flushSync(()=>find("[data-room-game-picker]")!.click());
    flushSync(()=>find('button:has([data-game-artwork="mahjong"])')!.click());
    check(find('[data-draft-game="mahjong"]')&&Number(requests.length)===0&&JSON.stringify(bounds())===JSON.stringify(initial),"create draft switches game without resizing dialog or sending a request");
    const scroll=find('[class*=roomConfigScroll]')!;scroll.scrollTop=scroll.scrollHeight;
    check(scroll.scrollTop>0&&JSON.stringify(bounds())===JSON.stringify(initial),"create content scrolls, footer fixed");
    const choice=Array.from(document.querySelectorAll<HTMLInputElement>('input[name="Circles"]'))[1];
    flushSync(()=>choice.click());
    check(choice.checked,"draft Mahjong config selected");
    flushSync(()=>find('dialog button[type="submit"]')!.click());
    const request=requests[0];
    check(request?.event===events.CREATE_ROOM,"single create command");
    const payload=request.payload as {roomId:string;roomName:string;gameId:string;configuration:{circles:number}};
    check(payload.gameId==="mahjong"&&payload.roomName===name.value&&payload.configuration.circles===2,"create sends name, game and draft settings together");
    const created={...bigTwo,roomId:payload.roomId,name:payload.roomName,selectedGame:games[1],preGameConfiguration:payload.configuration};
    await reply(events.CREATE_ROOM,created);
    click("Room settings");
    const roomBounds=bounds();
    check(Array.from(document.querySelectorAll<HTMLInputElement>('input[name="Circles"]'))[1].checked,"saved Mahjong circle retained");
    flushSync(()=>find("[data-room-game-picker]")!.click());
    flushSync(()=>find('button:has([data-game-artwork="blackjack"])')!.click());
    check(Number(requests.length)===0&&find('[data-draft-game="blackjack"]')&&JSON.stringify(bounds())===JSON.stringify(roomBounds),"room draft switch stays local and same size");
    click("Cancel");
    click("Room settings");
    check(find('[data-draft-game="mahjong"]'),"cancel discards selected game");
    flushSync(()=>find("[data-room-game-picker]")!.click());
    flushSync(()=>find('button:has([data-game-artwork="blackjack"])')!.click());
    flushSync(()=>find('input[name="insurance"]')!.click());
    click("Save settings");
    const failed=requests.shift()!;
    check(failed.event===events.CHANGE_SELECTED_GAME,"one atomic update request");
    failed.ack({ok:false,error:{code:"INVALID_OPERATION",message:"rejected"}});await tick();
    check(find('[data-draft-game="blackjack"]')&&find('dialog [role="alert"]'),"rejection leaves editable draft open");
    click("Save settings");
    await reply(events.CHANGE_SELECTED_GAME,{...created,selectedGame:games[2],preGameConfiguration:{deckCount:6,sideBets:true,insurance:false}},
      {roomId:created.roomId,gameId:"blackjack",configuration:{deckCount:6,sideBets:true,insurance:false}});
    check(!find('dialog[open]')&&find('[data-blackjack-waiting-layer]'),"successful save closes and changes room");
    document.body.dataset.check="passed"; return;
  }
  if (location.hash === "#egg-impact") {
    await reply(events.SYNC, { games, lobby, room:waiting });
    check(eggListeners.size===1, "egg event registered");
    const originalRandom=Math.random;
    const hit=(value: number) => {
      Math.random=()=>value;
      try { eggListeners.forEach(fn=>fn({roomId:waiting.roomId,senderUserId:"1",targetUserId:"2"})); }
      finally { Math.random=originalRandom; }
      const eggs=Array.from(document.querySelectorAll<HTMLElement>('body > div[class*="eggTarget"]'));
      const egg=eggs.at(-1)!;
      check(egg && getComputedStyle(egg).pointerEvents==="none", "victim gets full-size non-blocking egg");
      const x=parseFloat(egg.style.left), y=parseFloat(egg.style.top);
      const splat=getComputedStyle(egg,"::after");
      const halfW=parseFloat(splat.width)*1.15/2, halfH=parseFloat(splat.height)*1.15/2;
      check(x>=halfW-.01 && x<=innerWidth-halfW+.01 && y>=halfH-.01 && y<=innerHeight-halfH+.01,"splat remains inside viewport");
      check(x>=innerWidth*.30-.01 && x<=innerWidth*.70+.01 && y>=innerHeight*.30-.01 && y<=innerHeight*.70+.01,"splat stays near the centre");
      return [x,y];
    };
    const low=hit(.1), high=hit(.9);
    check(low[0]<innerWidth/2 && low[1]<innerHeight/2 && high[0]>innerWidth/2 && high[1]>innerHeight/2,"each hit has its own position");
    const avatar=Array.from(document.querySelectorAll<HTMLElement>("[data-avatar]")).find(el=>el.dataset.avatar!=="2" && el.getBoundingClientRect().width && el.getBoundingClientRect().height);
    // The compact table deliberately hides other players' banners.
    if (width>=1000) check(avatar && avatar.dataset.avatar,"another avatar is visible on the wide table");
    eggListeners.forEach(fn=>fn({roomId:waiting.roomId,senderUserId:"2",targetUserId:avatar?.dataset.avatar ?? "1"}));
    const smallEgg=find('body > div[class*="egg"]:not([class*="eggTarget"])');
    if (avatar) {
      const rect=avatar.getBoundingClientRect();
      check(smallEgg && Math.abs(parseFloat(smallEgg.style.left)-rect.x-rect.width/2)<.01 && Math.abs(parseFloat(smallEgg.style.top)-rect.y-rect.height/2)<.01,"other players still receive avatar-targeted visual");
    } else {
      check(!smallEgg,"hidden avatars do not show a misplaced egg");
    }
    document.body.dataset.check="passed";
    return;
  }
  if (location.hash === "#side-bet-rules") {
    await reply(events.SYNC, { games, lobby, room:waiting });
    const verifyPayouts = (localized: boolean) => {
      const modal=find('dialog[open]')!;
      const insuranceHeading=Array.from(modal.querySelectorAll("h3")).find(h=>h.textContent===(localized?"保險 / 即時一賠一":"Insurance / Even Money"));
      check(insuranceHeading, "localized insurance rules heading");
      const insuranceCopy=insuranceHeading!.nextElementSibling!.textContent!;
      check(insuranceCopy.includes("Blackjack") && (localized
        ? insuranceCopy.includes("保險") && insuranceCopy.includes("即時一賠一") && !/Insurance|Even Money/.test(insuranceCopy)
        : insuranceCopy.includes("Insurance") && insuranceCopy.includes("Even Money")), "localized insurance rules copy");
      const tables=Array.from(modal.querySelectorAll<HTMLTableElement>('table'));
      const expected=[['PP','25:1','12:1','6:1'],['21+3','100:1','40:1','30:1','10:1','5:1'],['Buster','250:1','50:1','18:1','4:1','2:1']];
      check(tables.length===3, "three semantic payout tables");
      for (const [index,table] of tables.entries()) {
        const [label,...ratios]=expected[index];
        check(table.getAttribute("aria-label")===label && table.tHead?.rows[0].cells[1].textContent===(localized?"賠率":"Payout"), "localized payout table headings");
        check(JSON.stringify(Array.from(table.querySelectorAll('tbody td')).map(cell=>cell.textContent))===JSON.stringify(ratios), "existing payout ratios preserved");
        check(Array.from(table.querySelectorAll('tbody td')).every(cell=>getComputedStyle(cell).textAlign==="right" && getComputedStyle(cell).whiteSpace==="nowrap"), "right aligned stable payout column");
        check(table.getBoundingClientRect().right<=modal.getBoundingClientRect().right, "side bet table fits dialog");
      }
      modal.scrollTop=modal.scrollHeight;
      check(tables[2].getBoundingClientRect().bottom<=modal.getBoundingClientRect().bottom, "last payout visible at scroll end");
    };
    click("Game rules");
    verifyPayouts(false);
    click("Close");
    click("Settings");
    const select=find('dialog select') as HTMLSelectElement;
    flushSync(()=>{select.value="zh-HK";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await tick();
    flushSync(()=>find('dialog header button')!.click());
    flushSync(()=>find('[data-shared-room-mode] [class*=rulesButton]')!.click());
    verifyPayouts(true);
    document.body.dataset.check="passed";
    return;
  }
  if (location.hash === "#locale-layout") {
    const accountScore = {score:"150",canReset:true,scorePublic:true};
    await reply(events.SYNC, { games, lobby, room:null, accountScore });
    click("Settings");
    await reply(events.GET_SCORE, accountScore, {});
    const selectors = [
      '[class*=lobbyIntro]', '[class*=roomListSection]', '[data-create-room]',
      '[class*=lobbyControls] > button', 'dialog[open]', 'dialog[open] > header',
      '[class*=personalSettings] > h3', '[data-settings-section=general] > h4', 'dialog select',
      '[class*=audioControls] input[type="range"]', '[class*=helpTooltipButton]'
    ];
    const measure = () => selectors.map(selector=>{
      const el = find(selector)!;
      check(el, "locale layout element "+selector);
      const {x,y,width,height}=el.getBoundingClientRect();
      return {selector,x,y,width,height};
    });
    const checkDialogTypography = () => {
      const select=find('dialog select')!;
      check(getComputedStyle(select).fontSize==="14px" && getComputedStyle(select.parentElement!).fontSize==="14px", "readable language field in both locales");
      check(Array.from(document.querySelectorAll<HTMLElement>('dialog button[class*=secondaryButton]')).every(button=>getComputedStyle(button).fontSize==="14px"), "dialog buttons use readable font size");
    };
    checkDialogTypography();
    const checkHelpAlignment = () => {
      const buttons = Array.from(document.querySelectorAll<HTMLElement>('[class*=helpTooltipButton]'));
      check(buttons.length===2, "both score help buttons rendered");
      for (const button of buttons) {
        const row=button.closest('[class*=helpRow]')!.getBoundingClientRect();
        const icon=button.getBoundingClientRect();
        check(Math.abs((row.top+row.bottom)/2-(icon.top+icon.bottom)/2-2)<.5, "score help icon optically aligned with label");
        check(getComputedStyle(button).display==="grid" && getComputedStyle(button).alignItems==="center", "help glyph centered in circle");
      }
    };
    checkHelpAlignment();
    const english=measure();
    const select=find('dialog select') as HTMLSelectElement;
    flushSync(()=>{select.value="zh-HK";select.dispatchEvent(new Event("change",{bubbles:true}));});
    await tick();
    check(document.documentElement.lang==="zh-HK", "switched language in live settings");
    checkDialogTypography();
    checkHelpAlignment();
    const chinese=measure();
    for(let i=0;i<english.length;i++){
      const a=english[i],b=chinese[i];
      // The little help button follows the translated label horizontally; its dimensions must stay fixed.
      const axis=a.selector.includes("helpTooltipButton")?["width","height"] as const:["x","y","width","height"] as const;
      check(axis.every(k=>Math.abs(a[k]-b[k])<=1), "language layout shift "+JSON.stringify([a,b]));
    }
    document.body.dataset.check="passed";
    return;
  }
  if (location.hash === "#settings-sections" || location.hash === "#settings-radio") {
    await reply(events.SYNC, { games, lobby, room:bigTwo });
    click("Settings");
    checkSettingsSections(["general","room","links"]);
    click("Close");
    click("Room settings");
    const bigTwoActions=Array.from(document.querySelectorAll<HTMLElement>('dialog [class*=modalActions] button'));
    check(bigTwoActions.length===2 && bigTwoActions.every(button=>getComputedStyle(button).fontSize==="14px"), "Big Two room settings footer text size");
    click("Cancel");
    push({...bigTwo, selectedGame:games[1]});
    click("Room settings");
    const radios=Array.from(find('dialog[open]')!.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    check(Array.from(document.querySelectorAll<HTMLElement>('dialog [class*=modalActions] button')).every(button=>getComputedStyle(button).fontSize==="14px"), "Mahjong room settings footer text size");
    check(radios.length>10 && radios.every(input=>getComputedStyle(input).opacity==="0" && getComputedStyle(input).position==="absolute"), "radio dots visually hidden across Mahjong groups");
    const circles=radios.filter(input=>input.name==="Circles");
    check(circles[0].checked && circles[0].parentElement?.dataset.selected==="true", "native radio checked with selected label");
    flushSync(()=>circles[1].parentElement!.click());
    check(circles[1].checked && !circles[0].checked && circles[1].parentElement?.dataset.selected==="true" &&
      getComputedStyle(circles[1].parentElement!).opacity==="1" && getComputedStyle(circles[0].parentElement!).opacity==="0.5", "whole option selects and visually highlights");
    circles[1].focus();
    check(document.activeElement===circles[1] && getComputedStyle(circles[1].parentElement!).outlineStyle==="solid", "native radio remains focusable with visible outline");
    if(location.hash==="#settings-radio") { document.body.dataset.check="passed"; return; }
    click("Cancel");
    click("Settings");
    checkSettingsSections(["general","game","room","links"]);
    check(find('[data-settings-section="game"]')?.textContent.includes("Draw automatically"), "Mahjong preferences remain in game section");
    const dialog=find('dialog[open]')!;
    const track=getComputedStyle(dialog,"::-webkit-scrollbar-track");
    const thumb=getComputedStyle(dialog,"::-webkit-scrollbar-thumb");
    check(track.marginTop==="12px" && track.marginBottom==="12px" && thumb.borderLeftWidth==="4px", "settings scrollbar inset from rounded panel corners");
    check(dialog.scrollHeight>dialog.clientHeight, "settings uses native scrollbar");
    dialog.scrollTop=dialog.scrollHeight;
    await tick();
    check(find('[data-settings-section="links"]')!.getBoundingClientRect().bottom<=dialog.getBoundingClientRect().bottom, "footer accessible at end of settings scroll");
    document.body.dataset.check="passed";
    return;
  }
  if (location.hash === "#score-tooltips") {
    const accountScore = {score:"150",canReset:true,scorePublic:true};
    await reply(events.SYNC, { games, lobby, room:null, accountScore });
    click("Settings");
    await reply(events.GET_SCORE, accountScore, {});
    checkSettingsSections(["general","score","links"]);
    const shared = find('[aria-label="About shared score"]')!;
    const visibility = find('[aria-label="About score visibility"]')!;
    const tooltipFor = (button: HTMLElement) => document.getElementById(button.getAttribute("aria-describedby")!)!;
    check(shared && visibility && tooltipFor(shared).textContent==="Virtual points shared across all games.", "shared score help copy");
    check(tooltipFor(visibility).textContent==="Only members of your waiting room can see your total score.", "score visibility help copy");
    check(getComputedStyle(tooltipFor(shared)).visibility==="hidden" && getComputedStyle(tooltipFor(visibility)).visibility==="hidden", "tooltips hidden by default");
    check(getComputedStyle(shared).borderRadius==="50%" && getComputedStyle(shared).backgroundColor!=="rgba(0, 0, 0, 0)", "solid round help buttons");
    shared.focus();
    check(getComputedStyle(tooltipFor(shared)).visibility==="visible", "keyboard focus opens tooltip");
    shared.blur();
    const checkbox = visibility.parentElement?.parentElement?.querySelector("input");
    click("About score visibility");
    check(getComputedStyle(tooltipFor(visibility)).visibility==="visible" && checkbox?.matches(":checked"), "tap opens tooltip without toggling settings");
    check(tooltipFor(visibility).getBoundingClientRect().bottom < visibility.getBoundingClientRect().top, "visibility tooltip opens above question mark");
    visibility.blur();
    document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
    await tick();
    check(getComputedStyle(tooltipFor(visibility)).visibility==="hidden", "outside tap dismisses");
    shared.focus();
    const bounds=tooltipFor(shared).getBoundingClientRect(), dialog=find('dialog[open]')!.getBoundingClientRect();
    check(bounds.left>=dialog.left && bounds.right<=dialog.right, "tooltip fits dialog");
    check(bounds.bottom < shared.getBoundingClientRect().top, "shared score tooltip opens above question mark");
    document.body.dataset.check = "passed";
    return;
  }
  await reply(events.SYNC, { games, lobby, room: bigTwo });
  click("Room settings");
  flushSync(()=>find("[data-room-game-picker]")!.click());
  const art = Array.from(document.querySelectorAll<HTMLImageElement>('[data-game-artwork]'));
  check(art.length===3, "registered artwork only");
  await tick();
  check(art.every(img=>img.complete && img.naturalWidth>0), "all three photographs load");
  check(art.every(img=>img.offsetWidth === img.parentElement!.clientWidth && img.offsetHeight === img.parentElement!.clientHeight), "photographs fill full artwork width and height");
  check(art.every(img=>img.parentElement!.clientWidth === img.closest("button")!.clientWidth), "artwork reaches card edges at desktop widths");
  const options = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-category] button'));
  check(options.every(b=>b.offsetWidth===144 && b.offsetHeight===112), "fixed game card geometry");
  check(options.every(b=>getComputedStyle(b).userSelect==="none" && getComputedStyle(b.lastElementChild!).userSelect==="none"), "game selector controls do not select text");
  const editable = document.createElement("input");
  document.body.append(editable);
  check(getComputedStyle(editable).userSelect==="text", "text field selection remains enabled");
  editable.remove();
  check(options.filter(b=>b.getAttribute("aria-pressed")==="false").every(b=>getComputedStyle(b).opacity==="0.7"), "unselected alpha");

  flushSync(()=>find('[data-category="casino"] button')!.click());
  check(find('[data-draft-game="blackjack"]') && Number(requests.length)===0, "choosing game does not apply until save");
  click("Save settings");
  await reply(events.CHANGE_SELECTED_GAME, waiting, { roomId: "room", gameId: "blackjack",configuration:{deckCount:6,sideBets:true,insurance:true} });
  const felt = find("[data-phase]");
  check(felt && felt.textContent.includes("123456") && document.body.textContent?.includes("Room settings"), "waiting");
  const waitingBanners = Array.from(felt.querySelectorAll<HTMLElement>("[data-waiting-banner]"));
  check(waitingBanners.length === 6, "waiting banners");
  for (const banner of waitingBanners) {
    const avatar = banner.querySelector("[data-avatar]")!;
    const identity = banner.querySelector("[data-waiting-identity]")!;
    const status = banner.querySelector("[data-waiting-status]")!;
    if (getComputedStyle(banner).display === "none") continue;
    const a = avatar.getBoundingClientRect(), n = identity.getBoundingClientRect(), r = status.getBoundingClientRect();
    check(a.right <= n.left && a.right <= r.left && n.bottom <= r.top, "waiting identity grid");
    check(Math.abs(n.left-r.left) <= 1 && a.top < r.bottom && a.bottom > n.top, "waiting avatar spans rows");
    const score = identity.querySelector("small");
    if (score) check(score.textContent === "(123456)" && score.getBoundingClientRect().right <= banner.getBoundingClientRect().right, "compact score inline");
  }

  const infoPanel=find('[data-blackjack-waiting-layer]')!;
  check(find('[data-shared-room-header] h2')?.textContent===waiting.name,"shared room name header");
  const waitingActionBar=find('[data-blackjack-action-bar]')!.getBoundingClientRect();
  const rightBounds=()=>Array.from(document.querySelectorAll<HTMLElement>('[data-shared-room-header] button')).map(el=>el.getBoundingClientRect());
  const waitingRight=rightBounds();
  const roomMode=find('[data-shared-room-mode]')!;
  const ruleButton=roomMode.querySelector<HTMLElement>('[aria-label="Game rules"]')!;
  const settingsButton=roomMode.querySelector<HTMLElement>('[data-room-settings-trigger]')!;
  const assertRuleButtonCentered = (button: HTMLElement) => {
    const circle=button.getBoundingClientRect(), glyph=button.firstElementChild!.getBoundingClientRect();
    check(Math.abs(circle.width-circle.height)<1 && Math.abs(circle.left+circle.right-glyph.left-glyph.right)<1 && Math.abs(circle.top+circle.bottom-glyph.top-glyph.bottom)<1, "question mark centered in rules circle");
    const row=button.parentElement!.getBoundingClientRect();
    check(Math.abs(row.top+row.bottom-circle.top-circle.bottom)<1, "rules circle centered in game row");
  };
  assertRuleButtonCentered(ruleButton);
  check(Math.abs(settingsButton.getBoundingClientRect().top+settingsButton.getBoundingClientRect().bottom-ruleButton.getBoundingClientRect().top-ruleButton.getBoundingClientRect().bottom)<1,"settings and rules share a row");
  const gradient=getComputedStyle(infoPanel,"::before").backgroundImage;
  check((gradient.match(/0\.95/g)?.length??0)===2 && (gradient.match(/0\.25/g)?.length??0)===2,"waiting gradient stops");
  check(Math.abs(waitingActionBar.left-felt.getBoundingClientRect().left)<1 && Math.abs(waitingActionBar.width-felt.getBoundingClientRect().width)<1,"waiting action bar spans full table");
  click("Game rules");
  check(find('dialog[open]')?.getAttribute("aria-label")==="Blackjack rules" && find('dialog[open]')?.textContent.includes("Side bets") && find('dialog[open]')?.textContent.includes("Rebet"), "Blackjack rules in waiting room");
  click("Close");
  check(Array.from(infoPanel.querySelectorAll("button")).some(b=>b.textContent==="Room settings"), "room settings in left panel");
  check(!Array.from(document.querySelectorAll("header > div:last-child button")).some(b=>b.textContent==="Room settings"), "room settings removed from right actions");
  check(roomMode.getBoundingClientRect().right < width/2, "left controls clear of dealer centre");
  check(Array.from(felt.querySelectorAll("button, button span")).every(el=>getComputedStyle(el).userSelect==="none"), "table controls and labels do not select text");
  checkLayout(felt);
  click("Settings");
  const settings = find('dialog[open]')!;
  checkSettingsSections(["general","room","links"]);
  const scoreHelp = settings.querySelector<HTMLElement>('[aria-label="About score visibility"]');
  check(scoreHelp && getComputedStyle(document.getElementById(scoreHelp.getAttribute("aria-describedby")!)!).visibility==="hidden", "room settings use compact score visibility tooltip");
  check(settings.querySelector('button:last-child') && settings.textContent.includes("Credits"), "credits entry in personal settings");
  click("Credits");
  const credits = find('dialog[open]')!;
  check(credits.getAttribute("aria-label")==="Credits" && credits.textContent.includes("Gaspar Zaldo") && credits.textContent.includes("Kenney Vleugels"), "credits dialog");
  click("Close");
  check(find('dialog[open]')?.getAttribute("aria-label")==="Settings", "credits close returns to personal settings");
  click("Close");
  click("Room settings");
  const deckOptions=Array.from(document.querySelectorAll<HTMLInputElement>('input[name="Number of decks"]'));
  check(deckOptions.length===4 && deckOptions[2].checked, "default six decks");
  const insuranceSetting=find('input[name="insurance"]') as HTMLInputElement;
  check(insuranceSetting.checked,"Insurance enabled by default");
  flushSync(()=>deckOptions[1].click());
  flushSync(()=>insuranceSetting.click());
  click("Save settings");
  await reply(events.CHANGE_SELECTED_GAME,{...waiting,preGameConfiguration:{deckCount:4,sideBets:true,insurance:false}},{roomId:"room",gameId:"blackjack",configuration:{deckCount:4,sideBets:true,insurance:false}});
  click("Room settings");
  check(document.querySelectorAll<HTMLInputElement>('input[name="Number of decks"]')[1].checked, "selected four decks retained");
  check(!(find('input[name="insurance"]') as HTMLInputElement).checked,"disabled Insurance retained");
  click("Cancel");
  push({...waiting,hostUserId:"0"});
  click("Room settings");
  check(Array.from(document.querySelectorAll<HTMLInputElement>('input[name="Number of decks"]')).every(el=>el.matches(":disabled")), "nonhost read only");
  check((find('input[name="insurance"]') as HTMLInputElement).disabled,"nonhost cannot change Insurance");
  click("Close");
  push(waiting);
  click("Room settings");
  flushSync(()=>find("[data-room-game-picker]")!.click());
  check(find('[data-category="cards"] button'), "host switch");
  click("Close");
  click("Cancel");
  const titleRect = () => find('[data-table-countdown="true"]')!.getBoundingClientRect();
  const assertTimerBelow = (before:DOMRect) => {
    const after=titleRect(), timer=find('[role="timer"]')!.getBoundingClientRect();
    check(["x","y","width","height"].every(key=>Math.abs(after[key as "x"|"y"|"width"|"height"]-before[key as "x"|"y"|"width"|"height"])<=1), "countdown does not shift or resize title");
    check(timer.top >= after.bottom && Math.abs(timer.left+timer.right-after.left-after.right)<2, "countdown centered on separate row below title pill");
  };
  const waitingTitle=titleRect();
  click("Ready");
  await reply(events.SET_READY, { ...waiting, serverTime: 1000, startsAt: 6000,
    members: waiting.members.map(m => ({ ...m, ready: true })) }, { roomId: "room", ready: true });
  check(find('[role="timer"]')?.textContent === "5", "countdown");
  assertTimerBelow(waitingTitle);
  checkLayout(felt);
  push(live(betting()));
  const liveInfo = find('[data-blackjack-room-info="playing"]')!;
  const playingPanelSize = liveInfo.getBoundingClientRect();
  assertRuleButtonCentered(liveInfo.querySelector<HTMLElement>('[aria-label="Game rules"]')!);
  const roundText = liveInfo.querySelector<HTMLElement>("[class*=blackjackRound]")!;
  check(roundText.scrollWidth<=roundText.clientWidth+1, "full round label visible even on narrow screen");
  check(liveInfo.firstElementChild?.textContent===waiting.name && liveInfo.textContent.includes("Blackjack") && liveInfo.textContent.includes("Round"), "room name then game and round in play");
  check(Math.abs(playingPanelSize.left-playingPanelSize.top)<1, "live left panel matches top and left margin");
  check(!find('[data-blackjack-waiting-layer]'),"waiting gradient removed");
  const liveActionBar=find('[data-blackjack-action-bar]')!.getBoundingClientRect();
  check(["x","y","width","height"].every(k=>Math.abs(waitingActionBar[k as "x"]-liveActionBar[k as "x"])<1),"action bar unchanged across phases");
  const liveRight=rightBounds();
  check(waitingRight.every((r,i)=>["x","y","width","height"].every(k=>Math.abs(r[k as "x"]-liveRight[i][k as "x"])<1)),"right buttons remain in the same position");
  click("Game rules");
  check(find('dialog[open]')?.getAttribute("aria-label")==="Blackjack rules", "Blackjack rules during play");
  click("Close");
  check(felt === find("[data-phase]") && !find('[role="timer"]') && !felt.textContent.includes("123456") && !document.body.textContent?.includes("Room settings"), "start");
  const bettingTitle=titleRect();
  const betActions = Array.from(felt.querySelectorAll<HTMLButtonElement>("[data-bet-action]"));
  check(betActions.length===4 && betActions.every(b=>b.childElementCount===1 && b.firstElementChild?.getAttribute("aria-hidden")==="true" && !!b.ariaLabel && !!b.title), "icon-only betting controls with accessible labels");
  click("2");
  for (let i = 0; i < 3; i++) { click("Place bet 2"); await tick(); }
  for (const amount of [200,400,600]) {
    if (amount === 400) push(live(betting(amount)));
    await reply(BLACKJACK_ACTION, live(betting(amount === 400 ? 200 : amount)),
      { ...target, kind: "bet", seat: 2, action: { kind: "add", amount: 200 } });
    check(find('[data-seat="3"] [data-wager]')?.dataset.wager === String(amount), "amount " + amount);
  }
  check(find('[role="timer"]')?.textContent === "8", "bet timer");
  assertTimerBelow(bettingTitle);
  checkLayout(felt);
  const lines=Array.from(find('[data-betting="true"]')!.children).map(e=>e.getBoundingClientRect());
  check(lines.length===2 && lines[0].bottom<=lines[1].top,"two betting status rows");
  for (const [label, kind, amount] of [["Double bet","double",1200],["Undo","undo",600],["Clear","clear",0]] as const) {
    click(label);
    await reply(BLACKJACK_ACTION, live(betting(amount)), { ...target, kind: "bet", seat: 2, action: { kind } });
  }
  push(live({...betting(), rebetAmount:600}));
  click("Rebet");
  await reply(BLACKJACK_ACTION,live({...betting(600),rebetAmount:600}),{...target,kind:"bet",seat:2,action:{kind:"rebet"}});
  check(find('[data-seat="3"] [data-wager]')?.dataset.wager === "600", "rebet amount");
  click("Clear");
  await reply(BLACKJACK_ACTION,live(betting()),{...target,kind:"bet",seat:2,action:{kind:"clear"}});
  check(!find('[role="timer"]') && Math.abs(titleRect().y-bettingTitle.y)<1 && Math.abs(titleRect().height-bettingTitle.height)<1, "clearing all bets leaves title in place");
  check(felt.querySelector('[data-blackjack-shoe]')&&felt.querySelector('[data-blackjack-discard]'), "shoe and discard");
  const vacant = {
    ...live(betting()), members: room.members.slice(0, 5),
    seats: room.seats.map(s => s.seatNumber === 6 ? { ...s, userId: null } : s),
  };
  const seat = () => find('[data-seat="6"] button') as HTMLButtonElement;
  push({ ...vacant, game: betting(600) });
  check(!seat().disabled && seat().textContent === "+", "additional seat allowed with wager");
  const zoneTop = seat().getBoundingClientRect().top;
  push({ ...live(betting(600)), members: room.members.map(m => ({ ...m, disconnected: m.userId === "5" })) });
  check(find('[data-seat="6"]')!.getBoundingClientRect().top === zoneTop, "zone moved with badge");
  push(vacant);
  check(seat().ariaLabel?.includes("6") && seat().textContent === "+", "vacant plus");
  seat().click();
  await reply(events.TAKE_SEAT, {
    ...vacant, game: { ...betting(), mySeats: [2,5] },
    seats: vacant.seats.map(s => s.seatNumber === 6 ? { ...s, userId: "2" } : s),
  }, { roomId: "room", seatNumber: 6 });
  check(find('[data-seat="6"] [aria-label="Place bet 2"]') && find('[data-seat="3"] [aria-label="Place bet 2"]'), "multi-seat bettor");
  const multiRoom = {...vacant, seats:vacant.seats.map(s=>s.seatNumber===6?{...s,userId:"2"}:s)};
  const multiGame = {...betting(600),mySeats:[2,5] as (2|5)[],rebetAmounts:{5:1000}};
  push({...multiRoom,game:multiGame});
  flushSync(()=>find('[data-seat="6"] [aria-label="Place bet 2"]')!.click());
  await reply(BLACKJACK_ACTION,{...multiRoom,game:{...multiGame,bets:[...multiGame.bets,{seat:5,userId:"2",amount:200,canUndo:true}]}},{...target,kind:"bet",seat:5,action:{kind:"add",amount:200}});
  check(find('[data-seat="3"] [data-wager]')?.dataset.wager==="600"&&find('[data-seat="6"] [data-wager]')?.dataset.wager==="200","separate seat wagers");
  const insuranceGame:BlackjackGameSnapshot={...playing(),phase:"insurance",activeTurn:null,insuranceDeadline:7000,mySeats:[2,5],
    dealer:{...playing().dealer,cards:[{rank:"A",suit:"♠"}]},
    insurance:[{seat:2,userId:"2",choice:null,amount:0,canEvenMoney:false},{seat:5,userId:"2",choice:null,amount:0,canEvenMoney:true}],
    players:playing().players.map(p=>p.seat===5?{...p,userId:"2",hands:[{...p.hands[0],cards:[{rank:"A",suit:"♠"},{rank:"K",suit:"♥"}],value:{total:21,soft:true,bust:false},status:"blackjack"}]}:p)};
  push({...multiRoom,game:insuranceGame});
  const choose=(seat:number,action:string)=>find('[data-seat="'+seat+'"] [data-insurance-action="'+action+'"]') as HTMLButtonElement;
  check(choose(3,"insurance")&&!choose(3,"evenMoney")&&choose(6,"evenMoney"),"independent eligible offers");
  flushSync(()=>choose(3,"insurance").click());
  check(choose(3,"decline").disabled&&!choose(6,"evenMoney").disabled,"seat-local pending choice lock");
  const decided:BlackjackGameSnapshot={...insuranceGame,insurance:insuranceGame.insurance!.map(o=>o.seat===2?{...o,choice:"insurance",amount:300}:o)};
  await reply(BLACKJACK_ACTION,{...multiRoom,game:decided},{...target,kind:"insurance",seat:2,action:"insurance"});
  check(find('[data-seat="3"] [data-insurance-choice="insurance"]')&&!choose(3,"decline"),"locked authoritative decision");
  flushSync(()=>choose(6,"evenMoney").click());
  await reply(BLACKJACK_ACTION,{...multiRoom,game:{...decided,insurance:decided.insurance!.map(o=>o.seat===5?{...o,choice:"evenMoney"}:o)}},{...target,kind:"insurance",seat:5,action:"evenMoney"});
  check(find('[data-seat="6"] [data-insurance-choice="evenMoney"]'),"even money locked");
  push({...multiRoom,game:multiGame});
  const preMulti:BlackjackGameSnapshot={...playing(),mySeats:[2,5],
    players:playing().players.map(p=>p.seat===2||p.seat===5?{...p,userId:"2",hands:p.hands.map(h=>({...h,status:"pending"}))}:p),
    activeTurn:{...playing().activeTurn!,seat:3,userId:"3",turnId:80}};
  push({...multiRoom,game:preMulti});
  click("Select hand at seat 3 / 1");click("Stand");
  click("Select hand at seat 6 / 1");click("Hit");
  check(!requests.length,"multiple queues stay private");
  const firstTurn:BlackjackGameSnapshot={...preMulti,activeTurn:{...playing().activeTurn!,seat:5,turnId:81},players:preMulti.players.map(p=>p.seat===5?{...p,hands:p.hands.map(h=>({...h,status:"playing"}))}:p)};
  push({...multiRoom,game:firstTurn});await tick();
  const secondTurn:BlackjackGameSnapshot={...preMulti,activeTurn:{...playing().activeTurn!,seat:2,turnId:82},players:preMulti.players.map(p=>p.seat===2||p.seat===5?{...p,hands:p.hands.map(h=>({...h,status:p.seat===2?"playing":"stood"}))}:p)};
  await reply(BLACKJACK_ACTION,{...multiRoom,game:secondTurn},{...target,kind:"act",seat:5,turnId:81,action:"hit"});
  await reply(BLACKJACK_ACTION,{...multiRoom,game:{...secondTurn,activeTurn:null,players:secondTurn.players.map(p=>p.seat===2?{...p,hands:p.hands.map(h=>({...h,status:"stood"}))}:p)}},{...target,kind:"act",seat:2,turnId:82,action:"stand"});
  check(!requests.length,"independent exact-once dispatch");
  push({...multiRoom,game:multiGame});
  find('[data-leave-seat="6"]')!.click();
  await reply(events.LEAVE_SEAT, vacant, { roomId:"room", seatNumber:6 });
  for (const phase of ["dealing", "dealerCheck", "insurance", "playerTurns", "dealerTurn", "settlement", "collecting"]) {
    push({ ...vacant, game: { ...betting(), phase } });
    check(seat().disabled && !seat().textContent, "locked " + phase);
  }
  push(live(betting()));
  click("Spectate");
  const observer = { ...room.members[2], role: "SPECTATOR", seatNumber: null };
  function watching(game: BlackjackGameSnapshot) {
    return { ...live({ ...game, mySeat: null, canBet: false }), spectators: [observer],
      members: room.members.map(m => m.userId === "2" ? observer : m),
      seats: room.seats.map(s => s.userId === "2" ? { ...s, userId: null } : s) };
  }
  await reply(events.BECOME_SPECTATOR, watching(betting()));
  find('[data-seat="3"] button')!.click();
  await reply(events.TAKE_SEAT, live(betting()), { roomId: "room", seatNumber: 3 });
  click("Place bet 2");
  click("Place bet 2");
  push(live({ ...betting(200), phase: "dealing", canBet: false, canChangeSeats: false }));
  await reply(BLACKJACK_ACTION, live(betting(200)));
  check(find('[data-phase="dealing"]'), "late ack");
  // A queued decision remains private until the exact authorised turn.
  const prior = playing();
  prior.players[2].hands[0] = {...prior.players[2].hands[0], status:"pending"};
  prior.players[5].hands[0] = {...prior.players[5].hands[0], status:"stood"};
  prior.activeTurn = {...prior.activeTurn!,seat:3,userId:"3",turnId:6};
  push(live(prior));
  check(find('[data-indicator="stand"]') && find('[data-preselect="true"]'), "stand and preselect available");
  click("Hit");
  check(find('[data-action="hit"][aria-pressed="true"]') && !requests.length, "queue private");
  checkLayout(felt);
  click("Stand");
  check(find('[data-action="stand"][aria-pressed="true"]') && !requests.length, "replace queue");
  click("Stand");
  check(find('[data-action="stand"][aria-pressed="false"]') && !requests.length, "cancel queue");
  click("Split");
  check(!requests.length, "no early request");
  push(live(playing()));
  await tick();
  check(requests.length === 1, "one automatic action on actual turn");
  await reply(BLACKJACK_ACTION, live(split), { ...target, kind: "act", seat: 2, turnId: 7, action: "split" });
  check(!requests.length, "queued action consumed");
  // Fresh snapshot for the existing normal-action fixture.
  push(live(playing()));
  check(find('[aria-label="Hole card"]')?.textContent === "" && find('[role="timer"]')?.textContent === "15", "offer");
  const activeHand = find('[data-seat="3"] [data-active="true"][data-status]')!;
  const activeCards = Array.from(activeHand.querySelectorAll('[data-card-target] > div'));
  const total = activeHand.querySelector('[data-bust]')!;
  check(activeCards.length === 2 && [total, ...activeCards].every(el => getComputedStyle(el).animationDuration === "0.85s" && getComputedStyle(el).animationIterationCount === "infinite"), "own active total and each card breathe together");
  check(Array.from(felt.querySelectorAll('[data-seat]:not([data-self="true"]) [data-card-target] > div')).every(el => getComputedStyle(el).animationName === "none"), "opponent cards do not pulse");
  checkLayout(felt);
  click("Split");
  await reply(BLACKJACK_ACTION, live(split), { ...target, kind: "act", seat: 2, turnId: 7, action: "split" });
  click("Hit");
  await reply(BLACKJACK_ACTION, live(settled), { ...target, kind: "act", seat: 2, turnId: 8, action: "hit" });
  check(felt.textContent.includes("Lose -6") && felt.textContent.includes("Win +6") && !find('[aria-label="Hole card"]'), "results");
  push(watching({ ...playing(), players: playing().players.filter(p => p.seat !== 2) }));
  check(find('[data-seat="3"] button:disabled') && !find('[role="progressbar"]'), "spectator");
  // Stress both outer seats against the header and the centre seats against the dealer.
  const six = settled.players[2].hands[0];
  const seven = { ...six, cards: [...six.cards, six.cards[1]], value: { ...six.value, total: 20 } };
  const longHands = {
    ...settled,
    dealer: { ...settled.dealer, cards: [six.cards[0], ...six.cards.slice(1, 4), { rank: "5" as const, suit: "♦" as const }] },
    players: settled.players.map(player => ({ ...player, hands: [six, seven] })),
  };
  push(live(longHands));
  check(felt.querySelectorAll("[data-stack]").length === 12, "six split pairs");
  checkLayout(felt);
  const pairs = split.players.map(player => ({
    ...player, hands: [0,1].map(() => ({
      ...six, cards: [{ rank: "10" as const, suit: "♦" as const }, six.cards[1]],
    })),
  }));
  push(live({ ...split, players: pairs }));
  checkLayout(felt);
  push(live(betting(49800)));
  checkLayout(felt);
  const stage = location.hash.slice(1);
  push(stage === "insurance" ? {...multiRoom,game:insuranceGame} : stage==="multi" ? {...multiRoom,game:multiGame} : stage === "vacant" ? { ...vacant, game: betting() } :
    stage === "long" ? live(longHands) : stage === "actions" ? live(playing()) :
    stage === "chips" ? live(betting(13800)) : stage === "waiting" ? waiting : live(stage === "betting" ? betting(600) : stage === "split" ? split : settled));
  check(felt.querySelectorAll("[data-seat]").length === 6 && felt.isConnected, "remount");
  for (const el of document.querySelectorAll("button,[data-seat]")) {
    const b = el.getBoundingClientRect();
    check(b.left >= 0 && b.top >= 0 && b.right <= width && b.bottom <= height, "overflow " + el.textContent + JSON.stringify(b));
  }
  checkLayout(felt);
  if (stage === "selector" || stage === "selector-scroll" || stage === "credits") {
    push(waiting);
    if (stage === "selector" || stage === "selector-scroll") {
      click("Room settings");
      flushSync(()=>find("[data-room-game-picker]")!.click());
      check(find('dialog[open]')?.getAttribute("aria-label")==="Choose game", "selector screenshot");
      if(stage==="selector-scroll"){
        const modal=find('dialog[open]')!,header=modal.querySelector('header')!,inner=modal.querySelector('[class*=gameSelectorScroll]')!;
        check(modal.scrollHeight>modal.clientHeight && inner.scrollHeight===inner.clientHeight,"one native scroller");
        const top=header.getBoundingClientRect().top, height=modal.getBoundingClientRect().height;
        modal.scrollTop=modal.scrollHeight;
        await tick();
        check(modal.scrollTop>0 && Math.abs(top-header.getBoundingClientRect().top)<1 && Math.abs(height-modal.getBoundingClientRect().height)<1,"sticky header and fixed dialog height");
      }

    } else {
      click("Settings"); click("Credits");
      check(find('dialog[open]')?.getAttribute("aria-label")==="Credits", "credits screenshot");
    }
  }
  document.body.dataset.check = "passed";
}
verify().catch(error => { document.body.dataset.check = String(error); });
