import { createRoot } from "react-dom/client";
import { BlackjackTable, type BlackjackTableSnapshot } from "../../../client/src/games/blackjack/BlackjackTable";
import { LocaleContext } from "../../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../../client/src/shared/i18n/messages";
import { blackjackPileLevel, isBlackjackDeckCount, defaultBlackjackDeckCount, type BlackjackAction, type BlackjackBetAction, type BlackjackCard, type BlackjackPublicHand, type BlackjackSeat, type BlackjackDeckCount } from "../../../shared/games/blackjack/types";
import { SUITS } from "../../../shared/games/big-two/types";
import { room, betting, playing } from "../tableFixture";

// Deliberately fake, deterministic scenarios for visual tuning ONLY. The server
// and engine tests verify actual Blackjack legality/settlement, not this lab.
const root = createRoot(document.getElementById("game")!);
const order = [5,3,1,0,2,4] as const;
const card = (rank: BlackjackCard["rank"], suit = 0): BlackjackCard => ({ rank, suit: SUITS[suit % 4] });

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let state: BlackjackTableSnapshot | undefined;
let viewRoom = room;
let seat: BlackjackSeat | null = 2;
let locale = en;
let key = 0;
let generation = 0;
let roundNum = 0;
let sequence = 0;
let history: number[] = [];
let initialBet = 0;
let busy = false;
let rebet = 0;
let turnId = 0;
let decks: BlackjackDeckCount = defaultBlackjackDeckCount;
let remaining = decks*52;
let discarded = 0;
let mockCutReached = false;
function resetShoe(){
  remaining=decks*52;discarded=0;mockCutReached=false;
  (document.getElementById("shoe-stage") as HTMLSelectElement).value="100";
}

function value(cards: BlackjackCard[]) {
  let total = cards.reduce((sum, c) => sum + (c.rank === "A" ? 1 : ["J","Q","K"].includes(c.rank) ? 10 : Number(c.rank)), 0);
  const soft = cards.some(c => c.rank === "A") && total + 10 <= 21;
  if (soft) total += 10;
  return { total, soft, bust: total > 21 };
}
function hand(cards: BlackjackCard[], amount: number, status: BlackjackPublicHand["status"] = "playing", split = false): BlackjackPublicHand {
  return { cards, bet: amount, status, split, value: value(cards) };
}
function render() {
  root.render(<LocaleContext.Provider value={{ t: locale, preference: locale === en ? "en" : "zh-HK", change: () => {} }}>
    <BlackjackTable key={key} room={state ? {...viewRoom, preGameConfiguration:{deckCount:decks},status:"IN_PLAY", hasActiveGame:true, activeGameGameId:"blackjack"} : {...viewRoom,preGameConfiguration:{deckCount:decks}}}
      game={state} userId="2" busy={busy} addingChips={false} onTakeSeat={takeSeat} onSpectate={spectate}
      onReady={async () => enterBetting(0)} onBet={bet} onAct={act} />
  </LocaleContext.Provider>);
}
function set(next: BlackjackTableSnapshot) {
  state = {...next,serverTime:Date.now(),mySeat:seat,deckCount:decks,
    equipment:{shoe:blackjackPileLevel(remaining,decks*52)||25,discard:blackjackPileLevel(discarded,decks*52),cutReached:mockCutReached}};
  render();
}
function withSnapshot(amount = 0): BlackjackTableSnapshot {
  return {...betting(0),roundId:"demo-"+roundNum,roundNumber:roundNum,serverTime:Date.now(),mySeat:seat,
    bets: amount && seat !== null ? [{seat,userId:"2",amount,canUndo:true}] : [],
    bettingDeadline:amount ? Date.now()+8000 : null, rebetAmount:rebet};
}
function enterBetting(previous: number) {
  ++generation; ++roundNum; busy = false; history = []; initialBet = 0; rebet = previous;
  if(mockCutReached)resetShoe();else discarded=decks*52-remaining;
  set({...withSnapshot(),lastDeal:null});
}
function setSeat(next: BlackjackSeat | null) {
  const current = viewRoom.members.find(m=>m.userId==="2")!;
  viewRoom = {...viewRoom,members:viewRoom.members.map(m=>m.userId==="2"?{...current,seatNumber:next===null?null:next+1,role:next===null?"SPECTATOR":"SEATED_PLAYER"}:m),
    seats:viewRoom.seats.map(s=>s.userId==="2"?{...s,userId:null}:s).map(s=>s.seatNumber=== (next===null?-1:next+1)?{...s,userId:"2"}:s)};
  seat = next; rebet=0; history=[];
  if(state) set({...state,bets:[],bettingDeadline:null,rebetAmount:0}); else render();
}
async function takeSeat(number: number) { setSeat((number-1) as BlackjackSeat); }
async function spectate(){ setSeat(null); }
async function bet(action: BlackjackBetAction) {
  if (!state || seat===null || state.phase!=="betting") return;
  const current=state.bets.find(b=>b.userId==="2")?.amount??0;
  let next=current;
  if(action.kind==="undo") next=history.pop()??0;
  else {
    next=action.kind==="add"? current+action.amount : action.kind==="double"?current*2 : action.kind==="rebet"?rebet:0;
    if(next<0||next>50000) return;
    history.push(current);
  }
  const first=next>0&&current===0;
  const deadline=next>0?(state.bettingDeadline??Date.now()+8000):null;
  set({...state,bets:next?[{seat,userId:"2",amount:next,canUndo:history.length>0}]:[],bettingDeadline:deadline});
  if(first && deadline!==null){
    const g=generation;
    setTimeout(()=>{if(g===generation&&state?.phase==="betting"&&state.bettingDeadline===deadline) void deal(false,false);},Math.max(0,deadline-Date.now()));
  }
}

function dealEvent(target: BlackjackSeat|null, handIndex: number, cardIndex:number, faceUp:boolean) {
  remaining=Math.max(0,remaining-1);
  if(remaining<=Math.floor(decks*52/4))mockCutReached=true;
  return {sequence:++sequence,seat:target,handIndex,cardIndex,faceUp};
}
async function deal(natural=false, all=true) {
  const g=++generation; busy=false;
  if(!state || state.phase!=="betting") { ++roundNum; state=withSnapshot(600); }
  const mine=state.bets.find(b=>b.userId==="2")?.amount??600;
  initialBet=seat===null?0:mine;
  const wagers=(all?order.filter(s=>viewRoom.seats.some(v=>v.seatNumber===s+1&&v.userId!=null)):seat===null?[]:[seat]).map(s=>({
    seat:s,userId:viewRoom.seats.find(v=>v.seatNumber===s+1)?.userId??String(s),amount:s===seat?mine:1000,canUndo:false,
  }));
  const latest=state.lastDeal;
  set({...withSnapshot(),phase:"dealing",bets:wagers,canBet:false,canChangeSeats:false,players:wagers.map(w=>({seat:w.seat,userId:w.userId,departed:false,hands:[hand([],w.amount,"pending")]})),lastDeal:latest});
  await pause(100);
  for(let pass=0;pass<2;pass++){
    for(const w of wagers){
      if(g!==generation||!state)return;
      const c=card(w.seat===seat?"8":pass===0?"9":"7",w.seat+pass);
      const players=state.players.map(p=>p.seat===w.seat?{...p,hands:[hand([...p.hands[0].cards,c],w.amount,"pending")]}:p);
      set({...state,players,lastDeal:dealEvent(w.seat,0,pass,true)});
      await pause(250);
    }
    if(g!==generation||!state)return;
    const dealer=pass===0?{cards:[card(natural?"A":"K",1)],hiddenCards:0,value:null}:{...state.dealer,hiddenCards:1};
    set({...state,dealer,lastDeal:dealEvent(null,0,pass,pass===0)});
    await pause(250);
  }
  if(g!==generation||!state)return;
  set({...state,phase:"dealerCheck"}); await pause(250);
  if(g!==generation||!state)return;
  if(natural){void dealerRound(true);return;}
  if(seat===null||!state.players.some(p=>p.seat===seat)){void dealerRound(false);return;}
  await otherTurns(true);
  if(g===generation)turn(0);
}
// Mock opponents only: real server still controls all turns and decisions.
async function otherTurns(before: boolean) {
  if(!state || seat===null)return;
  const g=generation;
  const i=order.indexOf(seat);
  const recipients=before ? order.slice(0,i) : order.slice(i+1);
  for (const target of recipients) {
    if(g!==generation || !state)return;
    const player=state.players.find(p=>p.seat===target);
    if(!player || player.hands[0].status!== "pending")continue;
    let current=player.hands[0];
    const offer=()=>set({...state!,phase:"playerTurns",players:state!.players.map(p=>p.seat===target?{...p,hands:[{...current,status:"playing"}]}:p),
      activeTurn:{seat:target,userId:player.userId,handIndex:0,turnId:++turnId,deadline:Date.now()+15000,actions:["hit","stand","double"]}});
    offer();
    await pause(1700);
    if(g!==generation || !state)return;
    if(target===5 || target===1) {
      const c=[...current.cards,card("3",target)];
      current={...hand(c,current.bet,"playing"),lastAction:{action:"hit",at:Date.now()}};
      set({...state,players:state.players.map(p=>p.seat===target?{...p,hands:[current]}:p),activeTurn:null,lastDeal:dealEvent(target,0,c.length-1,true)});
      await pause(250);
      if(g!==generation || !state)return;
      offer();
      await pause(1700);
      if(g!==generation || !state)return;
    }
    current={...current,status:"stood",lastAction:{action:"stand",at:Date.now()}};
    set({...state,players:state.players.map(p=>p.seat===target?{...p,hands:[current]}:p),activeTurn:null});
  }
}
async function endPlayerTurns() {
  const g=generation;
  await otherTurns(false);
  if(g===generation)void dealerRound(false);
}
function turn(index:number){
  if(!state||seat===null)return;
  const self=state.players.find(p=>p.seat===seat);
  const target=self?.hands[index];
  if(!target){void dealerRound(false);return;}
  if(target.status==="bust"||target.status==="stood"){if(self&&index+1<self.hands.length)turn(index+1);else void endPlayerTurns();return;}
  const actions:BlackjackAction[]=["hit","stand"];
  if(target.cards.length===2){actions.unshift("double");if(!target.split&&target.cards[0].rank===target.cards[1].rank)actions.push("split");}
  const id=++turnId;
  set({...state,phase:"playerTurns",players:state.players.map(p=>p.seat===seat?{...p,hands:p.hands.map((h,i)=>i===index?{...h,status:"playing"}:h)}:p),
    activeTurn:{seat,userId:"2",handIndex:index,turnId:id,deadline:Date.now()+15000,actions}});
  const g=generation;
  setTimeout(()=>{if(g===generation&&state?.activeTurn?.turnId===id)void act(id,"stand");},15000);
}
async function act(id:number,action:BlackjackAction){
  if(!state||seat===null||state.activeTurn?.turnId!==id)return;
  const g=generation,index=state.activeTurn.handIndex;
  const self=state.players.find(p=>p.seat===seat)!;
  const current=self.hands[index];
  let hands=[...self.hands];
  let lastDeal=state.lastDeal;
  if(action==="split"){
    hands=[hand([current.cards[0],card("3",2)],current.bet,"playing",true),hand([current.cards[1]],current.bet,"pending",true)];
    lastDeal=dealEvent(seat,0,1,true);
  } else if(action==="hit"||action==="double"){
    const cards=[...current.cards,card(current.value.total<17?"4":"K",2)];
    hands[index]=hand(cards,action==="double"?current.bet*2:current.bet,value(cards).bust?"bust":action==="double"||value(cards).total===21?"stood":"playing",current.split);
    lastDeal=dealEvent(seat,index,cards.length-1,true);
  } else hands[index]={...current,status:"stood"};
  hands[index]={...hands[index],lastAction:{action,at:Date.now()}};
  set({...state,players:state.players.map(p=>p.seat===seat?{...p,hands}:p),activeTurn:null,lastDeal});
  if(action!=="stand")await pause(250);
  if(g!==generation||!state)return;
  if(hands[index].status==="stood"||hands[index].status==="bust"){
    if(index+1<hands.length){
      const second=hands[index+1];
      if(second.cards.length===1){
        hands[index+1]=hand([...second.cards,card("10",3)],second.bet,"playing",true);
        set({...state,players:state.players.map(p=>p.seat===seat?{...p,hands}:p),lastDeal:dealEvent(seat,index+1,1,true)});
        await pause(250);
        if(g!==generation)return;
      }
      turn(index+1);
    }else void endPlayerTurns();
  }else turn(index);
}
async function dealerRound(natural:boolean){
  if(!state)return;
  const g=generation;
  const cards=[...state.dealer.cards,card(natural?"K":"6",2)];
  set({...state,phase:"dealerTurn",activeTurn:null,dealer:{cards,hiddenCards:0,value:value(cards)}});
  await pause(650); if(g!==generation||!state)return;
  if(!natural){
    cards.push(card("5",3));set({...state,dealer:{cards:[...cards],hiddenCards:0,value:value(cards)},lastDeal:dealEvent(null,0,cards.length-1,true)});
    await pause(650);if(g!==generation||!state)return;
  }
  showSettlement(natural);
}
function showSettlement(natural=false){
  if(!state)return;
  const g=generation;
  const entries=state.players.map(p=>{
    const hands=p.hands.map((h,index)=>{
      const dealerValue=state!.dealer.value?.total??18; const outcome=h.value.bust?"bust":natural?"loss":dealerValue>21||h.value.total>dealerValue?"win":h.value.total===dealerValue?"push":"loss";
      return {handIndex:index,outcome:outcome as "bust"|"loss"|"push"|"win",bet:h.bet,netPoints:String(outcome==="win"?h.bet:outcome==="push"?0:-h.bet)};
    });
    return {seat:p.seat,userId:p.userId,netPoints:String(hands.reduce((n,h)=>n+Number(h.netPoints),0)),hands};
  });
  set({...state,phase:"settlement",activeTurn:null,settlement:{roundId:state.roundId,entries}});
  setTimeout(()=>{if(g===generation&&state?.phase==="settlement")void collect();},4000);
}
async function collect(){
  if(!state || state.phase==="collecting")return;
  // The lab can manually collect from a static scenario or a mid-round
  // snapshot. Mirror the real settlement -> collecting transition first.
  const g=++generation;
  if(state.phase!=="settlement"){
    set({...state,phase:"settlement",activeTurn:null});
    await pause(80);
    if(g!==generation || !state)return;
  }
  set({...state,phase:"collecting",activeTurn:null});
  await pause(500);
  if(g===generation)enterBetting(initialBet);
}
function scenario(mode:string){
  if(mode==="reconnect"){key++;render();return;}
  if(mode==="locale"){locale=locale===en?zhHK:en;render();return;}
  if(mode==="collect"){void collect();return;}
  ++generation;busy=false;seat=2;viewRoom=room;rebet=600;initialBet=600;history=[];roundNum++;
  if(mode==="waiting"){resetShoe();state=undefined;render();return;}
  if(mode==="vacant"){
    viewRoom={...room,members:room.members.filter(m=>m.userId==="2"||m.userId==="0"),seats:room.seats.map(s=>s.userId==="2"||s.userId==="0"?s:{...s,userId:null})};
  }
  if(mode==="betting"||mode==="vacant"){set({...withSnapshot(),lastDeal:null});return;}
  if(mode==="deal"||mode==="natural"){set(withSnapshot(600));void deal(mode==="natural");return;}
  const base=playing(false);
  if(mode==="long") {
    // Deliberate, static layout stress: six crowded hands and a split pair
    // with legal low-card totals. No auto-advance so every corner can be inspected.
    const ranks: BlackjackCard["rank"][][] = [
      ["2","3","A","2","3","2","4"],
      ["A","2","2","3","A","3","2","3"],
      ["2","A","2","3","A","2","4"],
      ["2","2","A","3","2","4","3"],
      ["A","2","3","2","3","4"],
      ["2","A","2","3","3","2","2","4"],
    ];
    const low=(rs: BlackjackCard["rank"][],target:number)=>rs.map((r,i)=>card(r,target+i));
    const dealerCards=low(["2","3","4","3","2","5"],0);
    set({...base,roundNumber:roundNum,roundId:"demo-"+roundNum,phase:"dealerTurn",mySeat:seat,activeTurn:null,
      dealer:{cards:dealerCards,hiddenCards:0,value:value(dealerCards)},
      players:base.players.map(p=>({...p,hands:p.seat===seat
        ? [hand(low(ranks[p.seat],p.seat),600,"stood",true),hand(low(["2","3","A","2","3","4"],p.seat+1),600,"stood",true)]
        : [hand(low(ranks[p.seat],p.seat),1000,"stood")]}))});
    return;
  }
  set({...base,roundNumber:roundNum,roundId:"demo-"+roundNum,mySeat:seat,serverTime:Date.now(),activeTurn:null,players:base.players.map(p=>p.seat===seat?{...p,hands:[hand([card("8"),card("8",1)],600)]}:p)});
  if(mode==="win"){ set({...state!,dealer:{cards:[card("K",0),card("8",1)],hiddenCards:0,value:value([card("K",0),card("8",1)])},players:state!.players.map(p=>({...p,hands:[hand(p.seat===seat?[card("K"),card("Q",2)]:p.seat===0?[card("K"),card("8",1)]:p.seat===5?[card("K"),card("9"),card("5",3)]:[card("8"),card("8",1)],600,"stood")]}))});showSettlement(); }else turn(0);
}
document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach(button=>button.onclick=()=>scenario(button.dataset.mode!));
document.getElementById("viewport")!.addEventListener("change",event=>{
  const f=document.getElementById("frame")!;
  const v=(event.target as HTMLSelectElement).value;
  const [w,h]=v.split("x");
  f.style.width=v==="auto"?"100%":w+"px";f.style.height=v==="auto"?"":h+"px";f.style.flex=v==="auto"?"1":"0 0 auto";
});

document.getElementById("deck-count")!.addEventListener("change",event=>{
  const count=Number((event.target as HTMLSelectElement).value);
  if(isBlackjackDeckCount(count)){decks=count;scenario("waiting");}
});
document.getElementById("shoe-stage")!.addEventListener("change",event=>{
  const level=(event.target as HTMLSelectElement).value;
  remaining=level==="near-cut"?Math.floor(decks*52/4)+2:Math.round(decks*52*Number(level)/100);
  discarded=decks*52-remaining;mockCutReached=false;
  scenario("betting");
});
scenario("betting");
