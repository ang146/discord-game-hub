import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LanguageProvider } from "../../shared/i18n/Language";
import { getSocket, setV2SocketSessionToken } from "../../shared/lib/socket";
import "../../shared/styles/global.css";
import { PlatformAudio, usePlatformAudio } from "../../platform/audio/audio";
import { EggTargets, useEggThrows } from "../../platform/eggThrows";
import { V2LobbyView } from "../../platform/V2LobbyView";
import { V2RoomView } from "../../platform/V2RoomView";
import { createMahjongSocketClient, createV2SocketClient, type V2Snapshot } from "../../platform/v2SocketClient";
import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import type { BigTwoSnapshot } from "../../../../shared/games/big-two/v2BigTwo";
import styles from "../../platform/V2Platform.module.css";

const userId = new URLSearchParams(location.search).get("player") ?? "1";
type View = MahjongSnapshot | BigTwoSnapshot;

export function LocalTable() {
  const [client] = useState(()=>createV2SocketClient<View>(getSocket()));
  const [mahjong] = useState(()=>createMahjongSocketClient(getSocket()));
  const [snapshot,setSnapshot] = useState<V2Snapshot<View>>();
  const [error,setError] = useState("");
  const [name,setName] = useState("Table " + userId);
  const [gameId,setGameId] = useState("mahjong");
  const [busy,setBusy] = useState(false);
  const audio = usePlatformAudio(userId);
  const room = snapshot?.room;
  const eggs = useEggThrows(userId,room ?? null,!!snapshot,audio.player.cue);
  useEffect(()=>{
    const socket = getSocket();
    const sync = ()=>void client.sync().then(setSnapshot).catch(e=>setError(String(e)));
    const offline = ()=>setSnapshot(undefined);
    const unsubscribe = client.subscribe(setSnapshot);
    socket.on("connect",sync).on("disconnect",offline);
    if(socket.connected) sync();
    return ()=>{unsubscribe();socket.off("connect",sync).off("disconnect",offline);};
  },[client]);

  async function run(request: Promise<unknown>) {
    setBusy(true);
    setError("");
    try { await request; } catch(e) { setError(String(e)); } finally { setBusy(false); }
  }
  function content() {
    if (!room) return <V2LobbyView people={eggs.people} lobby={snapshot?.lobby ?? null}
      connectionState={snapshot ? "READY":"CONNECTING"} isBusy={busy} hasError={!!error}
      games={snapshot?.games} gameId={gameId} onGameChange={setGameId} roomName={name} onRoomNameChange={setName}
      onCreateRoom={()=>void run(client.createRoom({roomId:crypto.randomUUID(),roomName:name.trim(),gameId}))}
      onJoin={id=>run(client.joinRoom(id,"AUTO_SEAT"))} onSpectate={id=>run(client.joinRoom(id,"SPECTATE"))}/>;
    const id = room.roomId;
    const common = {userId,isBusy:busy,games:snapshot?.games,onChangeGame:(game:string)=>run(client.changeSelectedGame(id,game)),onLeave:()=>run(client.leaveRoom(id)),
      onTakeSeat:(seat?:number)=>run(client.takeSeat(id,seat)),onBecomeSpectator:()=>run(client.becomeSpectator(id)),
      onSetReady:(ready:boolean)=>run(client.setReady(id,ready)),
      onSetSpectatorSharing:(enabled:boolean)=>run(client.setSpectatorSharing(id,enabled)),
      onTransferHost:(target:string)=>run(client.transferHost(id,target))};
    const game = room.game;
    if (room.selectedGame.gameId==="mahjong" && (!game || "handNumber" in game))
      return <V2RoomView {...common} mahjong room={{...room,game}} mahjongClient={mahjong}/>;
    if (room.selectedGame.gameId==="big-two" && (!game || "round" in game))
      return <V2RoomView {...common} room={{...room,game}}
        onSetBotLevel={botLevel=>run(client.updatePreGameConfig(id,{botLevel}))}
        onPlay={action=>game ? run(client.bigTwo({roomId:id,runtimeId:game.runtimeId,round:game.round,turn:game.turn,...action})) : Promise.resolve()}/>;
    return null;
  }
  return <main className={styles.page}>
    {error && <div role="alert">{error}</div>}
    <PlatformAudio value={audio}><EggTargets value={eggs}>
      <div className={styles.contentArea}>{content()}</div>
    </EggTargets></PlatformAudio>
  </main>;
}

async function start() {
  const response = await fetch("/session?player="+encodeURIComponent(userId),{headers:{"X-Local-Table":"1"}});
  if (!response.ok) throw new Error("Choose ?player=1 through ?player=8");
  setV2SocketSessionToken(await response.text());
  createRoot(document.getElementById("root")!).render(<LanguageProvider userId={userId}><LocalTable/></LanguageProvider>);
}
void start().catch(error=>{document.body.textContent=String(error);});
