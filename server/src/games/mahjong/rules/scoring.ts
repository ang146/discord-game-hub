import { winningShapes, type HandShape, type QuadPolicy } from "./hand";
import type { fanCaps, minimumFan } from "./match";
import { bonusFan, canStartSequence, matchingFlowers, seats, tileCounts, type Seat, type Tile } from "./tiles";

// Explicit alternatives until the table is locked. Neither profile is a runtime default.
export const fixedFan = {
  research: { bigWinds: 13, fourKongs: 13, nineGates: 13, opening: 13 },
  house: { bigWinds: 13, fourKongs: 13, nineGates: 10, opening: 13 },
} as const;

export type ScoringRules = {
  minimum: typeof minimumFan[number];
  cap: typeof fanCaps[number];
  profile: keyof typeof fixedFan;
  pairs: QuadPolicy;
  smallWinds: "ordinary6" | "fixed10" | "off";
  fourConcealed: boolean;
  fullFlowerSet?: 1 | 2; // Inclusive of the matching flower.
};

type Meld = { kind: "chow" | "pung" | "kong"; tiles: readonly Tile[] };
export type Win = {
  concealed: readonly Tile[]; // Before the winning tile.
  tile: Tile;
  melds: readonly Meld[];
  seatWind: Seat;
  roundWind: Seat;
  flowers?: readonly Tile[]; // Absent for a flowerless table.
  last?: boolean;
  source: "draw" | "discard" | "robKong" | "kongDraw" | "doubleKongDraw";
  // Assigned by the server only once the corresponding timing rule is met.
  opening?: "天糊" | "地糊" | "人糊";
};

type Award = { name: string; fan: number };
export type Score = { shape: HandShape | { kind: "flowers"; count: 7 | 8 }; awards: Award[]; fixed: boolean; intrinsic: number; payable: number };

export type FlowerRules = Pick<ScoringRules, "minimum" | "cap"> & { sevenBypassesMinimum: boolean };

export function evaluateFlowers(flowers: readonly Tile[], rules: FlowerRules): Score | null {
  matchingFlowers(flowers, 0); // Validate physical flowers even for a non-winning collection.
  const count = flowers.length;
  if (count !== 7 && count !== 8) return null;
  const intrinsic = count === 7 ? bonusFan.sevenFlowers : bonusFan.eightFlowers;
  if (count === 7 && !rules.sevenBypassesMinimum && intrinsic < rules.minimum) return null;
  return {
    shape: { kind: "flowers", count }, fixed: true, intrinsic,
    payable: rules.cap === "unlimited" ? intrinsic : Math.min(intrinsic, rules.cap),
    awards: [{ name: count === 7 ? "七花糊" : "八大花糊", fan: intrinsic }],
  };
}

function validMeld({ kind, tiles }: Meld) {
  if (kind === "chow") {
    const [a,b,c] = [...tiles].sort((x,y) => x-y);
    return tiles.length === 3 && canStartSequence(a) && b === a+1 && c === a+2;
  }
  return tiles.length === (kind === "kong" ? 4 : 3) && tiles.every(t => t === tiles[0]);
}

// Only the winner's tiles and server facts enter the evaluator. Never sum alternate shapes.
export function evaluateWin(win: Win, rules: ScoringRules): Score | null {
  const { concealed, tile, melds, source, flowers, seatWind, roundWind } = win;
  if (!melds.every(validMeld)) return null;
  const closed = [...concealed, tile];
  const tiles = closed.concat(melds.flatMap(m => m.tiles));
  const counts = tileCounts(tiles);
  const shapes = winningShapes(closed, melds.length, rules.pairs);
  const values = fixedFan[rules.profile];
  const self = source === "draw" || source === "kongDraw" || source === "doubleKongDraw";
  const suits = new Set(tiles.filter(t => t < 27).map(t => Math.floor(t / 9)));
  const honours = tiles.some(t => t >= 27);
  const ends = tiles.every(t => t >= 27 || t % 9 === 0 || t % 9 === 8);
  const common: Award[] = [];
  const special: Award[] = [];
  const heavenly = win.opening === "天糊" && seatWind === 0 && source === "draw";
  const earthly = win.opening === "地糊" && seatWind !== 0 && source === "discard";
  const human = win.opening === "人糊" && seatWind !== 0 && source === "draw";
  if (win.opening && !melds.length && (heavenly || earthly || human)) {
    special.push({ name: win.opening, fan: values.opening });
  }
  if (!suits.size) special.push({ name: "字一色", fan: 10 });
  else if (ends && !honours) special.push({ name: "清么九", fan: rules.profile === "house" ? 10 : 13 });
  if (suits.size === 1) {
    common.push(honours ? { name: "混一色", fan: 3 } : { name: "清一色", fan: 7 });
    const start = Math.floor(tile / 9) * 9;
    if (!honours && !melds.length && [3,1,1,1,1,1,1,1,3].every((n,i) => counts[start+i] >= n && (self || counts[start+i] - Number(tile === start+i) === n))) {
      special.push({ name: "九子連環", fan: values.nineGates });
    }
  }
  if (melds.filter(m => m.kind === "kong").length === 4) {
    special.push({ name: "十八羅漢", fan: values.fourKongs });
  }
  if (flowers) {
    const matching = matchingFlowers(flowers, seatWind);
    if (!flowers.length) common.push({ name: "無花", fan: bonusFan.noFlowers });
    const groups = rules.fullFlowerSet
      ? [34,38].filter(first => seats.every(i => flowers.includes(first+i))).length : 0;
    if (groups && rules.fullFlowerSet) common.push({ name: "一台花", fan: rules.fullFlowerSet * groups });
    if (matching > groups) common.push({ name: "靚花", fan: (matching-groups) * bonusFan.matchingFlower });
  }
  if (rules.profile === "house" && !melds.length) common.push({name:"門前清",fan:1});
  if (source === "doubleKongDraw") {
    common.push({ name: "槓上槓自摸", fan: rules.profile === "house" ? 8 : 5 });
  }
  else if (self) {
    common.push({ name: "自摸", fan: 1 });
    if (source === "kongDraw") common.push({ name: "槓上自摸", fan: 1 });
  }
  if (source === "robKong") common.push({ name: "搶槓", fan: bonusFan.robKong });
  else if (win.last) common.push({ name: self ? "海底撈月" : "河底撈魚", fan: 1 });

  let best: Score | null = null;
  for (const shape of shapes) {
    const ordinary = [...common];
    const limits = [...special];
    if (shape.kind === "orphans") limits.push({ name: "十三么", fan: 13 });
    if (shape.kind === "sevenPairs") {
      if (rules.profile === "house") {
        const index=ordinary.findIndex(a=>a.name==="門前清");
        if(index>=0) ordinary.splice(index,1);
      }
      ordinary.push({ name: "七對子", fan: rules.profile === "house" ? 4 : 7 });
    }
    if (shape.kind === "standard") {
      const sets = shape.sets.filter(s => s.kind === "triplet").map(s => s.first)
        .concat(melds.filter(m => m.kind !== "chow").map(m => m.tiles[0]));
      if (!sets.length) ordinary.push({ name: "平糊", fan: 1 });
      if (sets.length === 4) {
        const concealedFour = rules.fourConcealed && !melds.length && (self || shape.pair === tile);
        if (concealedFour) {
          if (rules.profile === "house") {
            const index=ordinary.findIndex(a=>a.name==="門前清"); if(index>=0) ordinary.splice(index,1);
          }
          ordinary.push({name:"坎坎糊",fan:8});
          if (ends && honours && suits.size) {
            // Both include all-pungs (3 fan). Add only the independent terminal bonus.
            ordinary.push({name:rules.profile==="house"?"花么九":"混么九",fan:1});
          }
        } else if (ends && honours && suits.size && rules.profile==="house") ordinary.push({name:"花么九",fan:4});
        else {
          ordinary.push({name:"對對糊",fan:3});
          if (ends && honours && suits.size && rules.profile==="research") ordinary.push({name:"混么九",fan:1});
        }
      }
      const dragons = sets.filter(t => t >= 31);
      if (dragons.length === 3) ordinary.push({ name: "大三元", fan: 8 });
      else if (dragons.length === 2 && shape.pair >= 31) ordinary.push({ name: "小三元", fan: 5 });
      else for (const t of dragons) ordinary.push({ name: ["中","發","白"][t-31], fan: 1 });

      const winds = sets.filter(t => t >= 27 && t <= 30);
      const small = winds.length === 3 && shape.pair >= 27 && shape.pair <= 30;
      if (winds.length === 4) limits.push({ name: "大四喜", fan: values.bigWinds });
      else if (small && rules.smallWinds === "fixed10") limits.push({ name: "小四喜", fan: 10 });
      else {
        if(small && rules.smallWinds==="ordinary6"){
          ordinary.push({name:"小四喜",fan:6});
          if(rules.profile==="house"){
            const index=ordinary.findIndex(a=>a.name==="混一色"); if(index>=0) ordinary.splice(index,1);
          }
        }
        if ((!small || rules.profile==="house" || rules.smallWinds!=="ordinary6") && winds.includes(27 + seatWind)) ordinary.push({ name: "門風", fan: 1 });
        if ((!small || rules.profile==="house" || rules.smallWinds!=="ordinary6") && winds.includes(27 + roundWind)) ordinary.push({ name: "圈風", fan: 1 });
      }
    }
    const fixed = limits.length > 0;
    const awards = fixed ? [limits.reduce((a,b) => a.fan >= b.fan ? a : b)] : ordinary;
    const intrinsic = awards.reduce((sum, award) => sum + award.fan, 0);
    if (!best || (fixed !== best.fixed ? fixed : intrinsic > best.intrinsic)) {
      const payable = rules.cap === "unlimited" ? intrinsic : Math.min(intrinsic, rules.cap);
      best = { shape, awards, fixed, intrinsic, payable };
    }
  }
  return best && best.intrinsic >= rules.minimum ? best : null;
}
