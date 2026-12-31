import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { V2RoomView } from "../../client/src/platform/V2RoomView";
import type { V2RoomSnapshot } from "../../client/src/platform/types";
import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import styles from "../../client/src/platform/V2Platform.module.css";
import "../../client/src/shared/styles/global.css";

type Scenario = { seat: number; ready: boolean; others: boolean; hk: boolean; gameId: "mahjong" | "big-two"; long: boolean };
const initial: Scenario = {seat:1, ready:false, others:false, hk:true, gameId:"mahjong", long:false};
const noop = async () => {};
function Preview() {
  const [s, set] = useState(initial);
  useEffect(() => {
    const change = (event: Event) => set({...initial, ...(event as CustomEvent<Partial<Scenario>>).detail});
    window.addEventListener("waiting-fixture", change);
    return () => window.removeEventListener("waiting-fixture", change);
  }, []);
  const own: V2RoomSnapshot["members"][number] = {
    userId:"host", displayName:s.long?"A very long display name without a short name":"shienact",
    role:s.seat ? "SEATED_PLAYER" : "SPECTATOR", seatNumber:s.seat || null, ready:s.ready,
    permanentScore:s.long?"-12345678901234567":"123"
  };
  const seats = [1,2,3,4].map(seatNumber => ({seatNumber,userId: s.seat===seatNumber?"host":s.others?"other-"+seatNumber:null}));
  const otherMembers: V2RoomSnapshot["members"] = seats.filter(x=>x.userId?.startsWith("other")).map(x=>({
    userId:x.userId!, displayName:"Player "+x.seatNumber, role:"SEATED_PLAYER",seatNumber:x.seatNumber,ready:true,permanentScore:"-12"
  }));
  const room: V2RoomSnapshot = {
    roomId:"fixture",name:"Test room",status:"WAITING",hostUserId:"host",
    selectedGame:{gameId:s.gameId,displayName:s.gameId==="mahjong"?"Hong Kong Mahjong":"Big Two",minHumanPlayers:1,maxPlayers:4},
    preGameConfiguration:{},members:[own,...otherMembers],seats,spectators:s.seat?[]:[own],
    readyUserIds:s.ready?["host"]:[],canStart:false,hasActiveGame:false,activeGameGameId:null,
  };
  const common = {room,userId:"host",isBusy:false,onChangeGame:noop,onLeave:noop,
    onTakeSeat:async (seatNumber?:number)=>set(old=>({...old,seat:seatNumber??1,ready:false})),
    onBecomeSpectator:async ()=>set(old=>({...old,seat:0,ready:false})),
    onSetReady:async (ready:boolean)=>set(old=>({...old,ready})),onSetSpectatorSharing:noop,onTransferHost:noop};
  return <LocaleContext.Provider value={{t:s.hk?zhHK:en,preference:"auto",change:()=>{}}}>
    <div className={styles.page}><div className={styles.contentArea}>
      {s.gameId==="mahjong"?<V2RoomView {...common} room={{...room,game:undefined}} mahjong
        mahjongClient={{mahjong:async()=>({} as never),updatePreGameConfig:async()=>({} as never)}}/>:
        <V2RoomView {...common} onPlay={noop} onSetBotLevel={noop}/>}
    </div></div>
  </LocaleContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<Preview/>);
