export const MAHJONG_GAME_ID = "mahjong";
export const MAHJONG_ACTION = "v2:mahjong:action";
export const MAHJONG_CLAIM_WINDOW_MS = 6000;
export const MAHJONG_FAN_HINT_MS = 4000;
export const MAHJONG_COLLECTION_MS = 650;
export const MAHJONG_REVEAL_HOLD_MS = 2000;
export const MAHJONG_FINAL_RANKING_MS = 15000;

type Claim = { kind: "chow"; first: number } | { kind: "pung" | "kong" | "win" };
export type MahjongAction = Claim
  | { kind: "discard"; tile: number }
  | { kind: "declareKong"; tile: number; kongType?: "concealed" | "added" }
  | { kind: "draw" | "selfDraw" | "pass" | "takeSeven" | "replaceSeven" };

export type MahjongRequest = {
  roomId: string;
  runtimeId: string;
  handNumber: number;
  revision: number;
  action: MahjongAction | { kind: "skipFinalRanking" };
};

type KongTile = { from: number; tile: number };
export type MahjongRevealedHand = {
  seat: number;
  tiles: number[];
  winningTileIndex: number | null;
  melds: { kind: "chow" | "pung" | "kong"; from: number; tiles: number[]; concealed?: boolean; added?: boolean }[];
  flowers: number[];
};
export type MahjongSnapshot = {
  runtimeId: string;
  handNumber: number;
  revision: number;
  nextAt: number | null;
  collectingUntil?: number;
  finalRankingUntil?: number;
  // Viewer-specific vote eligibility; absent for spectators.
  finalRankingCanSkip?: boolean;
  actions: MahjongAction[];
  // Private duration of the viewer's current timed prompt.
  actionWindowMs?: number;
  fanHint?: { kind: "win" | "selfDraw"; tile: number; actual: number; required: number; expiresAt: number };
  botSeats?: number[];
  sharedHands: { seat: number; tiles: number[] }[];
  wall?: {
    dice: number[];
    start: number;
    dealer: number;
    total: number;
    front: number;
    back: number;
    replacementSeats?: number[];
    readyAt: number | null;
  };
  hand: {
    phase: "draw" | "discard" | "claims" | "seven" | "win" | "exhausted";
    seat: number | null;
    remaining: number;
    flowers: number[][];
    flowerScore: { intrinsic: number; payable: number } | null;
    counts: number[];
    river: { seat: number; tile: number }[];
    melds: { kind: "chow" | "pung" | "kong"; from: number; tiles: number[]; concealed?: boolean; added?: boolean }[][];
    robbing: KongTile | null;
    robbed: KongTile | null;
    concealed: number[];
    // Private index in concealed, not a tile ID; null when no separate draw.
    drawnTileIndex: number | null;
    deadline: number | null;
    options: Claim[];
  };
  progress: {
    dealer: number | null;
    roundWind: number | null;
    completedCircles: number;
    finished: boolean;
    totals: string[];
  };
  result: {
    kind: "selfDraw" | "discard" | "robKong" | "exhausted";
    deltas: string[];
    winner: number | null;
    from: number | null;
    /** Payable fan after the room cap. */
    fan: number | null;
    intrinsic: number | null;
    awards: { name: string; fan: number }[];
    revealedHands: MahjongRevealedHand[];
  } | null;
};
