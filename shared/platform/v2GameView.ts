import type { BigTwoSnapshot } from "../games/big-two/v2BigTwo";
import type { BlackjackGameSnapshot } from "../games/blackjack/types";
import type { MahjongSnapshot } from "../games/mahjong/v2Mahjong";

export type V2GameView = BigTwoSnapshot | MahjongSnapshot | BlackjackGameSnapshot;
