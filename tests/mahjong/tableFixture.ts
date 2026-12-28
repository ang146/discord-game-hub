import type { V2RoomSnapshot } from "../../client/src/platform/types";
import type { MahjongSnapshot } from "../../shared/games/mahjong/v2Mahjong";

export function tableRoom() {
  const members = ["Angus", "Suki", "Marcus", "Faye"].map((displayName,i) => ({
    displayName, userId: String(i), role: "SEATED_PLAYER" as const, seatNumber:i+1, ready:false,
  }));
  const room: V2RoomSnapshot<MahjongSnapshot> & { game: MahjongSnapshot } = {
    name: "Happy Valley", roomId: "test", status: "IN_PLAY", hostUserId:"0",
    selectedGame: {gameId:"mahjong",displayName:"香港麻雀",minHumanPlayers:4,maxPlayers:4},
    preGameConfiguration:{}, members, spectators:[], readyUserIds:[], canStart:false,
    seats: members.map(({seatNumber,userId}) => ({seatNumber,userId})),
    hasActiveGame:true, activeGameGameId:"mahjong",
    game:{
      runtimeId:"fixture",handNumber:3,revision:20,nextAt:null,actions:[],sharedHands:[],result:null,
      progress:{dealer:1,roundWind:0,completedCircles:0,finished:false,totals:["0","0","0","0"]},
      hand:{
        phase:"discard",seat:0,remaining:46,counts:[14,10,10,10],flowerScore:null,
        flowers:[[34],[35,39],[],[40]],robbing:null,robbed:null,deadline:null,options:[],
        river:[27,12,7,9,19,10,4,28,1,24,16,29,13,21,26,3,30,2,23,17,22,15,20,11,31,8,6,0,5,32,14,25,9,18,2,28,30,27,4,13]
          .map((tile,i) => ({seat:i%4,tile})),
        melds:[[],[{kind:"pung",from:0,tiles:[31,31,31]}],
          [{kind:"chow",from:1,tiles:[3,4,5]}],[{kind:"kong",from:3,concealed:true,tiles:[]}]],
        concealed:[0,1,2,5,5,10,11,12,19,20,21,27,27,32], drawnTileIndex:13,
      },
    },
  };
  return room;
}
