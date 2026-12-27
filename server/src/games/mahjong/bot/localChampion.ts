import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { minimumFanAdjustments } from "./fanAware";
import type { BotTurn, MahjongStrategy } from "./strategy";

const winds = ["east","south","west","north"];
const honors = [...winds,"red","green","white","spring","summer","autumn","winter","mei","lan","ju","zhu"];
export function tileId(id: number) {
  return id < 27 ? ["wan","bing","tiao"][Math.floor(id/9)] + "-" + (id%9+1) : honors[id-27];
}

export function championPrompt({seat,hand,actions,roundWind,dealer,handNumber}: BotTurn) {
  const phase = hand.phase === "claims" ? "claim_window" : hand.phase === "discard" ? "turn_discard" : "turn_draw";
  const hands = Object.fromEntries(winds.map((wind,i) => [wind,{
    seat:wind, concealed: i === seat ? hand.concealed.map((t,j)=>({instanceId:String(j),tileId:tileId(t)})) : [],
    melds:hand.melds[i].map(m=>({kind:m.kind,open:!m.concealed,tiles:m.tiles.map(tileId)})),
    revealedBonus:hand.flowers[i].map(tileId),
  }]));
  const discards = hand.river.map(({seat,tile},i)=>({seat:winds[seat],tile:{instanceId:"r"+i,tileId:tileId(tile)}}));
  const claim = discards.at(-1)?.tile.tileId;
  const view = {phase,hands,discards,rulesetId:"hong-kong",handIndex:handNumber,
    dealer:{dealer:winds[dealer],roundWind:winds[roundWind]},wall:{live:{length:hand.remaining}}};
  const commands = actions.map(a=>{
    switch(a.kind) {
      case "draw": case "replaceSeven": return {type:"draw"};
      case "discard": return {type:"discard",instanceId:String(hand.concealed.indexOf(a.tile))};
      case "win": case "selfDraw": return {type:"hu"};
      case "pass": return {type:"pass_claim"};
      case "takeSeven": return {type:"flower_win"};
      case "pung": return {type:"pung",tileId:claim};
      case "kong": return {type:"kong",tileId:claim,concealed:false};
      case "declareKong": return {type:"kong",tileId:tileId(a.tile),concealed:hand.concealed.filter(t=>t===a.tile).length===4};
      case "chow": return {type:"chow",meld:{kind:"chow",open:true,claimedTile:claim,tiles:[0,1,2].map(n=>tileId(a.first+n))}};
    }
  });
  return {seat:winds[seat],phase,view,actions:commands.map((command,i)=>({command,label:actions[i].kind}))};
}

type Prompt = ReturnType<typeof championPrompt>;
type Action = Prompt["actions"][number];
type EvaluationWeights = {shanten:number;fan:number;draw:number;danger:number;winRate:number};
export type ChampionRoomTuning = {fanWeightPerMinimum:number;waitScale:number};
const defaultTuning:ChampionRoomTuning = {fanWeightPerMinimum:.55,waitScale:1};
export function roomFanWeights(base: EvaluationWeights, minimum:number, tuning:ChampionRoomTuning|false=defaultTuning):EvaluationWeights {
  return tuning && minimum>0 ? {...base,fan:base.fan*(1+tuning.fanWeightPerMinimum*minimum)} : base;
}
type ModelModules = {
  champion: {CHAMPION_CONFIG:{profile:string;neuralScale:number;blendMode:string}};
  features: {stateFeaturesFromPrompt(p:Prompt):Float32Array;actionFeaturesFromPrompt(p:Prompt,a:Action):Float32Array};
  mlp: {PolicyValueNet:new(weights:unknown)=>{forward(state:Float32Array,actions:Float32Array[]):Float32Array}};
  context: {resolveWeights(profile:string,view:Prompt["view"],seat:string):EvaluationWeights};
  scorer: {scoreAllActions(p:Prompt,weights:unknown):{action:Action;ev:number}[]};
};

// Local only. Load the pinned upstream modules with Node 22.12+ require(esm).
// Use the champion components directly because its convenience wrapper catches
// inference failures and silently drops the neural term.
export function loadLocalChampion(root: string, measured?: (ms:number)=>void, tuning:ChampionRoomTuning|false=defaultTuning): MahjongStrategy {
  if (!root || !isAbsolute(root)) throw new Error("Set MAHJONG_MODEL_ROOT to the absolute local mahjong-bot path");
  const data = readFileSync(join(root,"models/policy-value.v1.json"));
  if (createHash("sha256").update(data).digest("hex") !== "40151ffc1f2efcc2cb82bfffd1e16746a47666f60c0651af9f054853be90be33")
    throw new Error("Unexpected champion weights");
  const load = (name:string) => require(join(root,"dist",name+".js"));
  const modules: ModelModules = {champion:load("champion"),features:load("neural/features"),mlp:load("neural/mlp"),
    context:load("eval/match-context"),scorer:load("eval/ev-scorer")};
  const {profile,neuralScale,blendMode} = modules.champion.CHAMPION_CONFIG;
  if (blendMode !== "all" || profile !== "aggressive" || neuralScale !== 0.55) throw new Error("Unexpected champion profile");
  const net = new modules.mlp.PolicyValueNet(JSON.parse(data.toString()));
  return turn=>{
    const {runtimeId,revision,handNumber,seat} = turn;
    const prompt = championPrompt(turn);
    const pick = (index:number)=>({runtimeId,revision,handNumber,seat,index});
    const win = prompt.actions.findIndex(a=>["hu","flower_win"].includes(a.command.type));
    if (win >= 0) return pick(win);
    const start = performance.now();
    const baseWeights = modules.context.resolveWeights(profile,prompt.view,prompt.seat);
    const minimum=turn.rules?.scoring.minimum??0;
    const weights=roomFanWeights(baseWeights,minimum,tuning);
    const adjustments=tuning && minimum>0 ? minimumFanAdjustments(turn).map(v=>v*tuning.waitScale) : turn.actions.map(()=>0);
    const scores = modules.scorer.scoreAllActions(prompt,weights);
    const logits = net.forward(modules.features.stateFeaturesFromPrompt(prompt),
      prompt.actions.map(a=>modules.features.actionFeaturesFromPrompt(prompt,a)));
    if (!scores.length || scores.length !== logits.length || scores.length !== prompt.actions.length)
      throw new Error("Invalid champion output");
    let best = -Infinity, index = -1;
    scores.forEach(({action,ev},i)=>{
      const value = ev + neuralScale * logits[i] + adjustments[i];
      if (!Number.isFinite(value) || action !== prompt.actions[i]) throw new Error("Invalid champion score");
      if (value > best) { best = value; index = i; }
    });
    measured?.(performance.now()-start);
    return pick(index);
  };
}
