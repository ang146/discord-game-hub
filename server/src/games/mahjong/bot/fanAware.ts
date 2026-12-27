import type { MahjongAction } from "../../../../../shared/games/mahjong/v2Mahjong";
import { winningShapes } from "../rules/hand";
import { evaluateWin } from "../rules/scoring";
import { seats, tileCounts, type Tile } from "../rules/tiles";
import { callTiles, forbiddenAfterCall } from "../runtime/hand";
import type { BotTurn } from "./strategy";

type Meld = BotTurn["hand"]["melds"][number][number];
type Waits = {structural:number; discard:number; selfDrawOnly:number};
type State = {concealed:Tile[]; melds:Meld[]};
const empty:Waits = {structural:0,discard:0,selfDrawOnly:0};
const without = (tiles: readonly Tile[], remove: readonly Tile[]): Tile[] | null => {
  const result=[...tiles];
  for(const tile of remove){const i=result.indexOf(tile);if(i<0)return null;result.splice(i,1);}
  return result;
};

// Only the actor's hand, public discards, and public declared sets count as known.
// The exact scorer checks every structurally winning tile against the room's
// minimum using the actor's actual wind/flower context (not a guessed fan table).
export function qualifyingWaits(turn: BotTurn, state: State, known?: Uint8Array): Waits {
  if(!turn.rules || state.concealed.length!==13-3*state.melds.length)return {...empty};
  const counts=known ?? tileCounts([...turn.hand.concealed,...turn.hand.river.map(r=>r.tile),
    ...turn.hand.melds.flatMap(ms=>ms.flatMap(m=>m.tiles))]);
  const local=tileCounts([...state.concealed,...state.melds.flatMap(m=>m.tiles)]);
  const {scoring,flowersEnabled}=turn.rules;
  const facts={concealed:state.concealed,melds:state.melds,
    seatWind:seats[(turn.seat-turn.dealer+4)%4],roundWind:seats[turn.roundWind],
    flowers:flowersEnabled?turn.hand.flowers[turn.seat]:undefined};
  const waits={...empty};
  for(let tile=0;tile<34;tile++){
    const remaining=4-counts[tile];
    if(remaining<=0||local[tile]>=4||!winningShapes([...state.concealed,tile],state.melds.length,scoring.pairs).length)continue;
    waits.structural+=remaining;
    if(evaluateWin({...facts,tile,source:"discard"},scoring))waits.discard+=remaining;
    else if(evaluateWin({...facts,tile,source:"draw"},scoring))waits.selfDrawOnly+=remaining;
  }
  return waits;
}

function statesAfter(turn:BotTurn, action:MahjongAction):State[]{
  const concealed=turn.hand.concealed, melds=turn.hand.melds[turn.seat];
  const add=(remove:Tile[],meld:Meld):State[]=>{
    const after=without(concealed,remove);return after?[{concealed:after,melds:[...melds,meld]}]:[];
  };
  const claimed=turn.hand.river.at(-1);
  switch(action.kind){
    case "discard": {
      const after=without(concealed,[action.tile]);return after?[{concealed:after,melds}]:[];
    }
    case "pass": return [{concealed,melds}];
    case "chow": case "pung": case "kong": {
      if(!claimed)return [];
      const tiles=callTiles(action,claimed.tile);
      const consumed=[...tiles];consumed.splice(consumed.indexOf(claimed.tile),1);
      const initial=add(consumed,{kind:action.kind,tiles,from:claimed.seat});
      if(action.kind==="kong")return initial;
      const state=initial[0];if(!state)return [];
      const forbidden=forbiddenAfterCall(action,claimed.tile);
      return [...new Set(state.concealed)].filter(t=>!forbidden.includes(t)).map(t=>({
        concealed:without(state.concealed,[t])!,melds:state.melds,
      }));
    }
    case "declareKong": {
      if(action.kongType==="concealed"||concealed.filter(t=>t===action.tile).length===4){
        return add(Array(4).fill(action.tile),{kind:"kong",from:turn.seat,concealed:true,tiles:Array(4).fill(action.tile)});
      }
      const i=melds.findIndex(m=>m.kind==="pung"&&m.tiles[0]===action.tile);
      const after=without(concealed,[action.tile]);
      if(i<0||!after)return [];
      return [{concealed:after,melds:melds.map((m,j)=>j===i?{...m,kind:"kong",added:true,tiles:Array(4).fill(action.tile)}:m)}];
    }
    default:return [];
  }
}

// Soft bias, not a replacement for the model: qualified waits beat fast but
// legally unwinnable chicken waits, while non-ready hand directions remain
// free for the champion's speed, safety and fan-potential evaluation.
export function minimumFanAdjustments(turn:BotTurn):number[]{
  const minimum=turn.rules?.scoring.minimum??0;
  if(minimum===0)return turn.actions.map(()=>0);
  const known=tileCounts([...turn.hand.concealed,...turn.hand.river.map(r=>r.tile),
    ...turn.hand.melds.flatMap(ms=>ms.flatMap(m=>m.tiles))]);
  const cache=new Map<string,number>();
  const value=(state:State)=>{
    const key=state.concealed.slice().sort((a,b)=>a-b).join(",")+"|"+state.melds.map(m=>m.kind+":"+m.tiles.join(",")).join(";");
    const cached=cache.get(key);if(cached!==undefined)return cached;
    const wait=qualifyingWaits(turn,state,known);
    const legal=wait.discard+.4*wait.selfDrawOnly;
    const result=legal>0 ? 5+minimum*1.5+Math.min(9,legal*.8) : wait.structural>0 ? -(6+minimum*2) : 0;
    cache.set(key,result);return result;
  };
  return turn.actions.map(action=>{
    const states=statesAfter(turn,action);
    return states.length?Math.max(...states.map(value)):0;
  });
}
