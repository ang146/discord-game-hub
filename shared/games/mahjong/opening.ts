// Physical offsets are measured clockwise from the cut. Seats advance counterclockwise.
export function openingPackets(dealer: number) {
  const packets: { seat: number; offsets: number[] }[] = [];
  for (let group = 0; group < 12; group++) {
    packets.push({ seat: (dealer + group % 4) % 4, offsets: [0,1,2,3].map(tile => group * 4 + tile) });
  }
  packets.push({ seat: dealer, offsets: [48,52] });
  for (let seat = 1; seat <= 3; seat++) {
    packets.push({ seat: (dealer + seat) % 4, offsets: [48+seat] });
  }
  return packets;
}

export function wallOffset(stack: number, start: number, total: number) {
  return (stack * 2 - start + total) % total;
}

export const MAHJONG_OPENING_MS = 3400;
export const MAHJONG_DEAL_AT_MS = 760;
export const MAHJONG_PACKET_MS = 125;
