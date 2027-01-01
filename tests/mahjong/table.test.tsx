import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { zhHK } from "../../client/src/shared/i18n/messages";
import { MahjongSettings } from "../../client/src/games/mahjong/MahjongSettings";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { displayHand } from "../../client/src/games/mahjong/handDisplay";
import { MahjongTable } from "../../client/src/games/mahjong/MahjongTable";
import { SpeakingUsers } from "../../client/src/platform/useVoiceState";
import { EggTargets } from "../../client/src/platform/eggThrows";
import { tableRoom } from "./tableFixture";

test("viewer sits at bottom, sees own tiles, all four avatars, dealer, turn and public flowers", () => {
  const room = tableRoom();
  room.game.hand.concealed = [33];
  room.game.hand.counts[2] = 1;
  const markup = renderToStaticMarkup(
    <SpeakingUsers.Provider value={new Set(["1"])}>
      <EggTargets.Provider value={{ canTarget:id => id !== "2", send:() => {} }}>
        <MahjongTable room={room} userId="2"/>
      </EggTargets.Provider>
    </SpeakingUsers.Provider>);
  expect(markup).toContain('data-position="bottom" data-seat="2"');
  expect(markup.match(/data-avatar=/g)).toHaveLength(4);
  expect(markup.match(/<button/g)).toHaveLength(3);
  expect(markup).toContain('data-speaking="true"');
  expect(markup).toContain('data-active="true"');
  for (const text of ["E · D","East round","Discard","Spring","White dragon","46"]) expect(markup).toContain(text);
});

test("the table hub names the active discarding player for any viewer", () => {
  const room = tableRoom();
  room.game.hand.seat = 1;
  const render = () => renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  expect(render()).toContain("Suki · Discard");
  room.game.hand.phase = "claims";
  expect(render()).not.toContain("Suki · Discard");
});

test("wide tables fit 36 discards per seat before scrolling", () => {
  vi.stubGlobal("window", {innerWidth: 1941, innerHeight: 807});
  try {
    const room = tableRoom();
    room.game.hand.river = Array.from({length:144}, (_,i) => ({seat:i%4, tile:i%34}));
    const markup = renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
    expect(markup.match(/data-river-overflow="false"/g)).toHaveLength(4);
    expect(markup.match(/grid-row:2;grid-column:18/g)).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("discard zones all fill left-to-right, top-to-bottom and preserve every discard", () => {
  const room = tableRoom();
  room.game.hand.river = [0,1,2,3].flatMap(seat => Array.from({length:40}, (_,i) => ({seat,tile:i%34})));
  const markup = renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  const coords = (d:string) => [...markup.split(`data-river="${d}"`)[1].split("</section>")[0].matchAll(/grid-row:(\d+);grid-column:(\d+)/g)].map(m=>[Number(m[1]),Number(m[2])]);
  expect(coords("top").slice(0,13).filter((_,i)=>[0,11,12].includes(i))).toEqual([[1,1],[1,12],[2,1]]);
  expect(coords("bottom").slice(0,13).filter((_,i)=>[0,11,12].includes(i))).toEqual([[1,1],[1,12],[2,1]]);
  expect(coords("left").slice(0,7).filter((_,i)=>[0,5,6].includes(i))).toEqual([[1,1],[1,6],[2,1]]);
  expect(coords("right").slice(0,7).filter((_,i)=>[0,5,6].includes(i))).toEqual([[1,1],[1,6],[2,1]]);
  expect(markup.match(/data-river-overflow="true"/g)).toHaveLength(4);
  expect(markup.match(/data-latest=/g)).toHaveLength(160);
  expect(markup.match(/data-latest="true"/g)).toHaveLength(1);
});

test("declared concealed kong is visible to other seats", () => {
  const room = tableRoom();
  room.game.hand.melds[3][0].tiles = [33,33,33,33];
  const render = (id: string) => renderToStaticMarkup(<MahjongTable room={room} userId={id}/>);
  expect(render("0").match(/aria-label="White dragon"/g)).toHaveLength(4);
  expect(render("3").match(/aria-label="White dragon"/g)).toHaveLength(4);
});

test("only a spectator sees the projected hand and loses access on revocation or role change", () => {
  const room = tableRoom();
  const render = () => renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  room.game.sharedHands = [{seat:1,tiles:[33]}];
  expect(render()).not.toContain('aria-label="White dragon"');
  const observer = { ...room.members[0], role:"SPECTATOR" as const, seatNumber:null };
  const watching = { ...room, members:[...room.members.slice(1),observer],
    seats:room.seats.map(s => s.userId === "0" ? {...s,userId:null} : s) };
  const watch = () => renderToStaticMarkup(<MahjongTable room={watching} userId="0"/>);
  expect(watch()).toContain('aria-label="White dragon"');
  room.game.sharedHands = [];
  expect(watch()).not.toContain('aria-label="White dragon"');
});

test("claims, score strings and results render without private response options", () => {
  const room = tableRoom();
  const render = () => renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  room.game.hand.phase = "claims";
  room.game.hand.seat = null;
  room.game.hand.options = [{kind:"win"}];
  const pending = render();
  expect(pending).toContain("Claims");
  room.game.hand.options = [];
  expect(render()).toBe(pending);
  room.game.result = {kind:"discard",winner:1,from:0,deltas:["-8","16","-4","-4"],fan:2,intrinsic:2,awards:[{name:"平糊",fan:1},{name:"門前清",fan:1}],revealedHands:[]};
  expect(render()).toContain("Win by discard");
  expect(render()).toContain('data-winner="1"');
  expect(render().match(/data-confetti/g)).toHaveLength(1);
  expect(render().match(/data-particle=/g)).toHaveLength(32);
  const winner=render().split('data-seat="1"')[1].split("</section>")[0];
  expect(winner).toContain("data-confetti");
  expect(winner).toContain("data-particle");
  expect(render()).toContain("Result");
});

test("only an authorized viewer gets buttons for issued actions, with distinct chow choices", () => {
  const room = tableRoom();
  let serverTime = 100;
  const render = (id: string, busy = false) =>
    renderToStaticMarkup(<MahjongTable room={{...room, serverTime}} userId={id} busy={busy} send={async () => {}}/>);
  expect(render("0")).not.toContain("<button");
  room.game.actions = [{kind:"discard",tile:5},{kind:"selfDraw"}];
  expect(render("0").match(/<button/g)).toHaveLength(3);
  expect(render("0",true).match(/disabled=""/g)).toHaveLength(3);
  expect(render("observer")).not.toContain("<button");
  room.game.hand.phase = "claims";

  room.game.hand.deadline = 6100;
  room.game.actions = [{kind:"chow",first:3},{kind:"chow",first:4},{kind:"pung"},{kind:"win"},{kind:"pass"}];
  const menu = render("0");
  expect(menu.match(/<button/g)).toHaveLength(5);
  const bottom = menu.split("data-position=\"bottom\"")[1].split("</section>")[0];
  expect(bottom).toContain("data-hand-actions=\"true\"");
  expect(bottom).toContain("data-action-rows=\"true\"");
  expect(menu).toContain("6.0s");
  serverTime = 6100;
  expect(render("0").match(/disabled=""/g)).toHaveLength(5);
});

test("room defaults are visible as radio groups, nonhost cannot submit", () => {
  const render = (disabled:boolean) => renderToStaticMarkup(
    <MahjongSettings config={{}} save={async()=>{}} disabled={disabled} cancel={()=>{}}/>);
  expect(render(false)).toContain("Save settings");
  expect(render(false)).toContain('name="Minimum fan" checked=""');
  expect(render(false)).toContain('name="Fan cap" checked=""/>13</label>');
  expect(render(false)).toContain('name="Discard payment" checked=""/>Full</label>');
  expect(render(false)).toContain('name="Ladder" checked=""/>Half</label>');
  expect(render(false)).not.toContain("First dealer");
  expect(render(false)).not.toContain("Fan profile");
  expect(render(true)).not.toContain("Save settings");
  expect(render(true).match(/disabled=""/g)).toHaveLength(6);
});

test("HK action names and tile labels follow the platform locale", () => {
  const room = tableRoom();
  room.game.actions = [{kind:"selfDraw"}];
  const view = renderToStaticMarkup(
    <LocaleContext.Provider value={{t:zhHK,preference:"zh-HK",change:()=>{}}}>
      <MahjongTable room={room} userId="0" send={async()=>{}}/>
    </LocaleContext.Provider>);
  for (const label of ["香港麻雀","東莊","東圈","打牌","自摸","一萬"]) expect(view).toContain(label);
});

test("sort characters, bamboo, dots, honours ascending, then exactly one drawn duplicate", () => {
  const tiles = [33,17,26,27,9,0,18,4,31,28,32,30,29,0];
  const display = displayHand(tiles, 13);
  expect(display.map(x=>x.tile)).toEqual([0,4,18,26,9,17,27,28,29,30,31,32,33,0]);
  expect(display.filter(x=>x.drawn)).toEqual([{tile:0,drawn:true}]);
  expect(displayHand(tiles.slice(1),null).map(x=>x.tile)).toEqual([0,0,4,18,26,9,17,27,28,29,30,31,32]);
  expect(tiles[0]).toBe(33);
  const room = tableRoom();
  room.game.hand.concealed = tiles;
  room.game.hand.drawnTileIndex = 13;
  room.game.actions = [{kind:"discard",tile:0}];
  const markup = renderToStaticMarkup(<MahjongTable room={room} userId="0" send={async()=>{}}/>);
  const bottom = markup.split('data-position="bottom"')[1].split('</section>')[0];
  expect([...bottom.matchAll(/data-drawn="(true|false)" data-tile="(\d+)"/g)].map(m=>[m[1],Number(m[2])]))
    .toEqual(display.map(item=>[String(item.drawn),item.tile]));
  expect(bottom.match(/<button[^>]+class="[^"]*discard/g)).toHaveLength(2);
});


test("settled table displays the complete four-player reveal, including concealed melds, once", () => {
  const room = tableRoom();
  const reveal = [0,1,2,3].map(seat=>({seat,tiles:[seat,seat+9,seat+18],winningTileIndex:seat===1?2:null,
    flowers:[34+seat],melds:seat===3?[{kind:"kong" as const,from:3,concealed:true,tiles:[33,33,33,33]}]:[]}));
  room.game.hand.river = [{seat:0,tile:19}];
  room.game.hand.phase="win";
  room.game.result={kind:"discard",winner:1,from:0,fan:3,intrinsic:3,awards:[{name:"混一色",fan:3}],deltas:["-1","3","-1","-1"],revealedHands:reveal};
  const markup=renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  expect(markup.match(/data-settled="true"/g)).toHaveLength(4);
  expect(markup.match(/data-tile="19"/g)).toHaveLength(1);
  expect(markup.match(/aria-label="White dragon"/g)).toHaveLength(4);
  expect(markup.match(/data-drawn="true"/g)).toHaveLength(1);
  expect(markup).not.toContain('data-latest="true"');
  room.game.result={kind:"exhausted",winner:null,from:null,fan:null,intrinsic:null,awards:[],deltas:["0","0","0","0"],revealedHands:reveal};
  expect(renderToStaticMarkup(<MahjongTable room={room} userId="0"/>).match(/data-settled="true"/g)).toHaveLength(4);
  room.game.result=null;
  expect(renderToStaticMarkup(<MahjongTable room={room} userId="0"/>)).not.toContain('data-settled="true"');
});


test("flower face numerals follow season and plant seat-wind order in both locales", () => {
  const room = tableRoom();
  room.game.hand.flowers = [[34,35,36,37],[38,39,40,41],[],[]];
  const english = renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  const chinese = renderToStaticMarkup(
    <LocaleContext.Provider value={{t:zhHK,preference:"zh-HK",change:()=>{}}}>
      <MahjongTable room={room} userId="0"/>
    </LocaleContext.Provider>);
  const faces = [["Spring","一","春"],["Summer","二","夏"],["Autumn","三","秋"],["Winter","四","冬"],
    ["Plum","1","梅"],["Orchid","2","蘭"],["Bamboo flower","3","竹"],["Chrysanthemum","4","菊"]];
  for (const [englishName, numeral, face] of faces) {
    expect(english).toMatch(new RegExp(`aria-label="${englishName}"[^>]*><strong[^>]*><small>${numeral}</small>${face}</strong>`));
    expect(chinese).toMatch(new RegExp(`aria-label="${face}"[^>]*><strong[^>]*><small>${numeral}</small>${face}</strong>`));
  }
});


test("Mahjong bot seats reuse the existing Big Two avatar without replacing human avatars", () => {
  const base = tableRoom();
  const room = {...base, members:[{...base.members[0],avatarUrl:"/human-avatar.png"}],
    seats:base.seats.map((seat,index) => index === 0 ? seat : {...seat,userId:null})};
  room.game.botSeats = [1,2,3];
  const markup = renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  expect(markup.match(/<img src="\/bot\.png"/g)).toHaveLength(3);
  expect(markup).toContain('<img src="/human-avatar.png"');
  expect(markup).toContain('data-avatar="0"');
  expect(markup.match(/data-avatar=/g)).toHaveLength(1);
  for (const name of ["Bot Bob","Bot Carol","Bot Dave"]) expect(markup).toContain(name);
  room.game.hand.seat = 2;
  room.game.hand.phase = "discard";
  expect(renderToStaticMarkup(<MahjongTable room={room} userId="0"/>)).toContain("Bot Carol · Discard");
  room.game.result = {kind:"selfDraw",winner:3,from:null,fan:1,intrinsic:1,awards:[{name:"自摸",fan:1}],deltas:["-1","-1","-1","3"],revealedHands:[]};
  expect(renderToStaticMarkup(<MahjongTable room={room} userId="0"/>)).toMatch(/data-winner="3"[^]*?src="\/bot.png"[^]*?Bot Dave[^]*?Self-draw/);
});

test("claim buttons show the specific discard, robbed kong and drawn win tiles",()=>{
  const room=tableRoom();
  const render=()=>renderToStaticMarkup(<MahjongTable room={room} userId="0" send={async()=>{}}/>);
  const button=(markup:string,kind:string)=>markup.split('data-action-kind="'+kind+'"')[1].split("</button>")[0];
  const images=(markup:string,kind:string)=>[...button(markup,kind).matchAll(/role="img" aria-label="([^"]+)"/g)].map(m=>m[1]);
  room.game.hand.phase="claims";
  room.game.hand.river=[{seat:3,tile:4}];
  room.game.actions=[{kind:"chow",first:3},{kind:"pung"},{kind:"kong"},{kind:"win"},{kind:"pass"}];
  const claim=render();
  expect(images(claim,"chow")).toEqual(["4 Characters","6 Characters","5 Characters"]);
  for(const kind of ["pung","kong","win"]) expect(images(claim,kind)).toEqual(["5 Characters"]);
  expect(images(claim,"pass")).toEqual([]);
  room.game.hand.robbing={from:2,tile:33};
  room.game.actions=[{kind:"win"},{kind:"pass"}];
  expect(images(render(),"win")).toEqual(["White dragon"]);
  room.game.hand.phase="discard";room.game.hand.robbing=null;
  room.game.hand.concealed=[0,32,8];room.game.hand.drawnTileIndex=1;
  room.game.actions=[{kind:"selfDraw"},{kind:"declareKong",tile:32,kongType:"concealed"}];
  const draw=render();
  expect(images(draw,"selfDraw")).toEqual(["Green dragon"]);
  expect(images(draw,"declareKong")).toEqual(["Green dragon"]);
});

test("winner card uses the public tiles, individual awards and exact delta without a second avatar target", () => {
  const base = tableRoom();
  const room = {...base, members:base.members.map((m,i) => i === 1 ? {...m, avatarUrl:"/suki.png"} : m)};
  room.game.result = {
    kind:"discard", winner:1, from:0, intrinsic:5, fan:5,
    awards:[{name:"中",fan:1},{name:"發",fan:1},{name:"對對糊",fan:3}],
    deltas:["-48","96","-24","-24"],
    revealedHands:[{seat:1, tiles:[11,7,7,7,11], winningTileIndex:0, flowers:[34,39],
      melds:[{kind:"pung",from:2,tiles:[31,31,31]},{kind:"pung",from:0,tiles:[32,32,32]},
        {kind:"kong",from:3,tiles:[9,9,9,9]}]}],
  };
  const table = <SpeakingUsers.Provider value={new Set(["1"])}>
    <EggTargets.Provider value={{canTarget:()=>true,send:()=>{}}}>
      <MahjongTable room={room} userId="0"/>
    </EggTargets.Provider>
  </SpeakingUsers.Provider>;
  const card = (node: React.ReactNode) => renderToStaticMarkup(node).split('data-winner="1"')[1].split("</article>")[0];
  const english = card(table);
  expect(english).toContain('src="/suki.png"');
  expect(english).not.toMatch(/data-avatar|data-speaking|<button/);
  expect(english.replace(/<[^>]+>/g,"")).toContain("SukiWin by discard (Angus discarded)+96 pts");
  expect(english.replace(/<[^>]+>/g,"")).toContain("Red dragon1 fanGreen dragon1 fanAll pungs3 fanTotal 5 fan");
  expect([...english.matchAll(/role="img" aria-label="([^"]+)"/g)].map(m=>m[1])).toEqual([
    "8 Characters","8 Characters","8 Characters","3 Dots","3 Dots",
    "Red dragon","Red dragon","Red dragon","Green dragon","Green dragon","Green dragon",
    "1 Dots","1 Dots","1 Dots","1 Dots","Spring","Orchid",
  ]);
  expect(english.match(/data-winning-tile=/g)).toHaveLength(1);
  expect(english).toMatch(/data-winning-tile="true"><span[^>]*aria-label="3 Dots"/);
  expect([...english.matchAll(/data-meld="(\w+)"/g)].map(m=>m[1])).toEqual(["pung","pung","kong"]);
  const hk = card(<LocaleContext.Provider value={{t:zhHK,preference:"zh-HK",change:()=>{}}}>{table}</LocaleContext.Provider>);
  expect(hk).toContain("食糊（Angus 出銃）");
  expect(hk.replace(/<[^>]+>/g,"")).toContain("中1 番發1 番對對糊3 番合計 5 番");
});

test("winner card distinguishes capped, zero, flower and robbed kong outcomes from a draw", () => {
  const room = tableRoom();
  const result = room.game.result = {
    kind:"robKong" as const,winner:0,from:2,fan:8,intrinsic:13,awards:[{name:"十三么",fan:13}],
    deltas:["384","0","-384","0"],revealedHands:[{seat:0,tiles:[0,8],winningTileIndex:1,flowers:[],melds:[]}],
  };
  const render = () => renderToStaticMarkup(<MahjongTable room={room} userId="0"/>);
  const text = () => render().split('data-winner="0"')[1].split("</article>")[0].replace(/<[^>]+>/g,"");
  expect(text()).toContain("Robbing a kong (Marcus)+384 pts");
  expect(text()).toContain("Thirteen orphans13 fanTotal 13 fanCapped at 8 fan");
  room.game.result = {...result,kind:"discard",fan:0,intrinsic:0,awards:[],deltas:["4","-1","-2","-1"]};
  expect(text()).toContain("Chicken handTotal 0 fan");
  room.game.hand.flowerScore = {intrinsic:8,payable:8};
  room.game.result = {...result,kind:"selfDraw",from:null,intrinsic:8,awards:[{name:"八大花糊",fan:8}],
    revealedHands:[{seat:0,tiles:[0],winningTileIndex:null,flowers:[34,35,36,37,38,39,40,41],melds:[]}]};
  expect(text()).toContain("Flower win");
  expect(render()).not.toContain("Flower win (Marcus");
  expect(text()).toContain("Eight flowers8 fan");
  expect(render()).not.toContain("data-winning-tile=");
  room.game.result = {kind:"exhausted",winner:null,from:null,fan:null,intrinsic:null,awards:[],deltas:[],revealedHands:[]};
  expect(render()).not.toContain("data-winner=");
  expect(render()).toContain("Drawn");
});

test("private shortfall shows a disabled bilingual tile preview independently of playable actions", () => {
  const room = {...tableRoom(), serverTime:100};
  room.game.fanHint = {kind:"win",tile:33,actual:0,required:3,expiresAt:4100};
  room.game.hand.phase = "claims";
  room.game.hand.deadline = 4100;
  room.game.actionWindowMs = 4000;
  room.game.actions = [{kind:"pass"}];
  const table = <MahjongTable room={room} userId="0" send={async()=>{}}/>;
  const render = () => renderToStaticMarkup(table);
  expect(render()).toContain("Insufficient fan (0 of 3)");
  expect(render()).toMatch(/disabled="" data-fan-hint="win">Win .*aria-label="White dragon"/);
  expect(render()).toContain('data-action-kind="pass"');
  expect(render()).toContain('role="progressbar"');
  expect(render()).toContain('aria-valuemax="4"');
  expect(render()).toContain('aria-valuetext="4.0s"');
  expect(render()).not.toContain("<time");
  expect(render()).toContain("scaleX(1)");
  room.serverTime=2100;
  expect(render()).toContain("scaleX(0.5)");
  expect(render()).toContain('aria-valuenow="2"');
  room.serverTime=100;
  room.game.fanHint.kind = "selfDraw";
  room.game.hand.phase = "discard";
  room.game.hand.deadline = null;
  delete room.game.actionWindowMs;
  room.game.actions = [{kind:"discard",tile:0}];
  const hk = renderToStaticMarkup(<LocaleContext.Provider value={{t:zhHK,preference:"zh-HK",change:()=>{}}}>
    {table}
  </LocaleContext.Provider>);
  expect(hk).toContain("番數不足（0 番，需 3 番）");
  expect(hk).toContain('disabled="" data-fan-hint="selfDraw">自摸');
  expect(hk).toContain('data-dismiss-hint="true"');
  expect(hk).toContain("4.0s");
  room.serverTime = 4100;
  expect(render()).not.toContain("data-fan-hint");
});

test("live seat badges show each authoritative cumulative score alongside the hand count", () => {
  const room = tableRoom();
  room.game.progress.totals = ["96", "-48", "0", "-48"];
  const render = () => renderToStaticMarkup(<MahjongTable room={room} userId="2" />);
  const markup = render();
  for (const [seat, total, signed] of [[0,"96","+96"],[1,"-48","-48"],[2,"0","0"],[3,"-48","-48"]] as const) {
    const section = markup.split('data-seat="'+seat+'"')[1].split("</section>")[0];
    expect(section).toContain('data-player-score="'+total+'"');
    expect(section).toContain(signed);
    expect(section).toContain('aria-label="'+room.game.hand.counts[seat]+' tiles"');
  }
  const chinese = renderToStaticMarkup(<LocaleContext.Provider value={{t:zhHK,preference:"zh-HK",change:()=>{}}}>
    <MahjongTable room={room} userId="0"/>
  </LocaleContext.Provider>);
  expect(chinese).toContain('aria-label="+96 分"');
  room.game.result={kind:"exhausted",winner:null,from:null,fan:null,intrinsic:null,awards:[],deltas:["0","0","0","0"],revealedHands:[]};
  expect(render()).not.toContain("data-player-score");
});

test.each([3,4,5])("chow preview places the claimed tile %i after both owned tiles", (claimed) => {
  const room = tableRoom();
  room.game.hand.phase = "claims";
  room.game.hand.river = [{seat:3,tile:claimed}];
  room.game.actions = [{kind:"chow",first:3},{kind:"pass"}];
  const markup = renderToStaticMarkup(<MahjongTable room={room} userId="0" send={async()=>{}}/>);
  const button = markup.split('data-action-kind="chow"')[1].split("</button>")[0];
  const labels = [...button.matchAll(/role="img" aria-label="([^"]+)"/g)].map(m=>m[1]);
  expect(labels).toEqual([...([3,4,5].filter(tile=>tile!==claimed)),claimed].map(tile=>`${tile+1} Characters`));
  expect(button.split("data-claimed-preview")[1]).toContain(`aria-label="${claimed+1} Characters"`);
  expect(button.match(/data-claimed-preview/g)).toHaveLength(1);
});

test("final standings follow exact cumulative scores, not the last hand result", () => {
  const base = tableRoom();
  const room = {...base, members:base.members.slice(0,1).map(m=>({...m,avatarUrl:"/human.png"})),
    seats:base.seats.map((s,i)=>i===0?s:{...s,userId:null})};
  room.game.botSeats=[1,2,3];
  room.game.progress={dealer:null,roundWind:null,completedCircles:1,finished:true,
    totals:["9007199254740992","9007199254740993","-18014398509481985","0"]};
  room.game.result={kind:"exhausted",winner:null,from:null,fan:null,intrinsic:null,awards:[],deltas:["0","0","0","0"],revealedHands:[]};
  const table=<MahjongTable room={room} userId="0"/>;
  expect(renderToStaticMarkup(table)).not.toContain("data-final-ranking");
  room.game.finalRankingUntil=Date.now()+10000;
  const markup=renderToStaticMarkup(table);
  const card=markup.split("data-final-ranking")[1].split("</article>")[0];
  expect([...card.matchAll(/data-ranking-seat="(\d+)"/g)].map(m=>m[1])).toEqual(["1","0","3","2"]);
  expect(card).toContain("+9007199254740993 pts");
  expect(card).toContain("-18014398509481985 pts");
  expect(card).toContain("Angus");
  expect(card).toContain('src="/human.png"');
  expect(card.match(/src="\/bot\.png"/g)).toHaveLength(3);
  expect(card).not.toContain("data-avatar=");
  expect(markup).not.toContain("data-winner=");
  const hk=renderToStaticMarkup(<LocaleContext.Provider value={{t:zhHK,preference:"zh-HK",change:()=>{}}}>{table}</LocaleContext.Provider>);
  expect(hk).toContain("全場結算");
  room.game.progress.totals=["5","5","-5","-5"];
  expect([...renderToStaticMarkup(table).matchAll(/data-ranking-seat="(\d+)"/g)].map(m=>m[1])).toEqual(["0","1","2","3"]);
});

test("only an eligible seated player gets the final ranking skip button, disabled after voting", () => {
  const room = tableRoom();
  room.game.finalRankingUntil=Date.now()+15000;
  room.game.finalRankingCanSkip=true;
  const view=()=>renderToStaticMarkup(<MahjongTable room={room} userId="0" send={async()=>{}}/>);
  expect(view()).toMatch(/data-final-skip="true">Skip<\/button>/);
  room.game.finalRankingCanSkip=false;
  expect(view()).toMatch(/data-final-skip="true" disabled="">Skip<\/button>/);
  delete room.game.finalRankingCanSkip;
  expect(view()).not.toContain("data-final-skip");
});
