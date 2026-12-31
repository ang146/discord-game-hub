import type { BlackjackCard, BlackjackSideBets, BlackjackSideBetKind, BlackjackSideOutcome, BlackjackSideResult } from "./types";

function result(kind: BlackjackSideBetKind, amount: number, outcome: BlackjackSideOutcome, multiplier: number, dealerCards?: number): BlackjackSideResult {
  const net = BigInt(amount) * BigInt(multiplier || -1);
  return { kind, amount, outcome, multiplier, netPoints: net.toString(), ...(dealerCards !== undefined ? {dealerCards} : {}) };
}

export function evaluatePlayerPair(cards: readonly BlackjackCard[], amount: number): BlackjackSideResult {
  const [a,b] = cards;
  if (!a || !b || a.rank !== b.rank) return result("playerPair",amount,"loss",0);
  if (a.suit === b.suit) return result("playerPair",amount,"perfectPair",25);
  const red = (card: BlackjackCard) => card.suit === "♥" || card.suit === "♦";
  return red(a) === red(b) ? result("playerPair",amount,"coloredPair",12) : result("playerPair",amount,"mixedPair",6);
}

export function evaluateTwentyOnePlusThree(cards: readonly BlackjackCard[], dealerUp: BlackjackCard, amount: number): BlackjackSideResult {
  const [a,b] = cards;
  if (!a || !b || !dealerUp) return result("twentyOnePlusThree",amount,"loss",0);
  const ranks = [a,b,dealerUp].map(c=>c.rank==="A"?1:c.rank==="J"?11:c.rank==="Q"?12:c.rank==="K"?13:Number(c.rank)).sort((x,y)=>x-y);
  const flush = a.suit === b.suit && b.suit === dealerUp.suit;
  const three = ranks[0] === ranks[1] && ranks[1] === ranks[2];
  const straight = ranks[1]===ranks[0]+1 && ranks[2]===ranks[1]+1 || ranks.join(",")==="1,12,13";
  if (flush && three) return result("twentyOnePlusThree",amount,"suitedThree",100);
  if (flush && straight) return result("twentyOnePlusThree",amount,"straightFlush",40);
  if (three) return result("twentyOnePlusThree",amount,"threeKind",30);
  if (straight) return result("twentyOnePlusThree",amount,"straight",10);
  if (flush) return result("twentyOnePlusThree",amount,"flush",5);
  return result("twentyOnePlusThree",amount,"loss",0);
}

export function evaluateBuster(bust: boolean, numberOfCards: number, amount: number): BlackjackSideResult {
  const multiplier = !bust || numberOfCards < 3 ? 0 : numberOfCards <= 4 ? 2 : numberOfCards === 5 ? 4 :
    numberOfCards === 6 ? 18 : numberOfCards === 7 ? 50 : 250;
  return result("buster",amount,multiplier ? "dealerBust" : "loss",multiplier,numberOfCards);
}

export function evaluateOpeningSides(cards: readonly BlackjackCard[], dealerUp: BlackjackCard, sideBets: BlackjackSideBets): BlackjackSideResult[] {
  const results: BlackjackSideResult[] = [];
  if (sideBets.playerPair > 0) results.push(evaluatePlayerPair(cards,sideBets.playerPair));
  if (sideBets.twentyOnePlusThree > 0) results.push(evaluateTwentyOnePlusThree(cards,dealerUp,sideBets.twentyOnePlusThree));
  return results;
}
