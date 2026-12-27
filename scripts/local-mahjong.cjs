// Personal loopback fixture. Never mount this identity issuer on the Activity server.
const {buildSync} = require("esbuild");
const {createServer} = require("node:http");
const {Server} = require("socket.io");
const {readFileSync} = require("node:fs");
const base = "../server/dist/server/src/";
const {PlatformApplication} = require(base+"platform/application");
const {PlayerPresenceManager} = require(base+"platform/application/playerPresenceManager");
const {registerV2SocketSessionAuthentication,resolveV2SocketContext,V2SessionStore} = require(base+"auth/session");
const {registerV2SocketAdapter} = require(base+"platform/transport/socket");
const {registerAvatarInteractions} = require(base+"platform/transport/socket/avatarInteractions");
const {bigTwoRegistration} = require(base+"games/big-two/runtime/bigTwoGame");
const {mahjongTestRegistration} = require(base+"games/mahjong/runtime/mahjongGame");
const {loadLocalChampion} = require(base+"games/mahjong/bot/localChampion");
const strategy = loadLocalChampion(process.env.MAHJONG_MODEL_ROOT);
const app = new PlatformApplication([bigTwoRegistration,mahjongTestRegistration(Math.random,6000,{strategy,delayMs:550},false,true)]);
const presence = new PlayerPresenceManager(60000,(id,state)=>app.presenceChanged(id,state));
const sessions = new V2SessionStore();
const files = new Map();
const bundle = buildSync({entryPoints:["client/src/games/mahjong/local.tsx"],bundle:true,write:false,
  jsx:"automatic",outfile:"app.js",loader:{".module.css":"local-css"},define:{"process.env.NODE_ENV":'"production"',"import.meta.env":"{}"}});
for(const file of bundle.outputFiles) files.set(file.path.endsWith(".css")?"/app.css":"/app.js",file.contents);
for(const name of ["deal.wav","egg.wav","play.wav","select.wav","turn.wav","win.wav","puzzle-casual.mp3"]) {
  files.set("/audio/"+name,readFileSync("client/public/audio/"+name));
}
const port = Number(process.env.MAHJONG_LOCAL_PORT || 48731);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid local port");
const host="127.0.0.1:"+port, origin="http://"+host;
const http=createServer((req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Security-Policy","default-src 'self'; connect-src 'self' ws://"+host+"; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  if(req.headers.host!==host || req.method!=="GET")return res.writeHead(403).end();
  const url=new URL(req.url,origin);
  if(url.pathname==="/")return res.end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel=stylesheet href=/app.css><div id=root></div><script src=/app.js></script>');
  if(url.pathname==="/session" && req.headers["x-local-table"]==="1"){
    const userId=url.searchParams.get("player");
    if(!/^[1-8]$/.test(userId))return res.writeHead(400).end();
    return res.end(sessions.create({guildId:"local",userId,displayName:"Player "+userId}));
  }
  if(!files.has(url.pathname))return res.writeHead(404).end();
  res.setHeader("Content-Type",url.pathname.endsWith(".css")?"text/css":url.pathname.endsWith(".js")?"text/javascript":url.pathname.endsWith(".mp3")?"audio/mpeg":"audio/wav");
  res.end(files.get(url.pathname));
});
const io=new Server(http,{allowRequest:(req,cb)=>cb(null,req.headers.origin===origin && req.headers.host===host)});
registerV2SocketSessionAuthentication(io,sessions);
registerV2SocketAdapter(io,app,{presence,resolveTrustedContext:resolveV2SocketContext,enableMahjong:true});
registerAvatarInteractions(io,app,resolveV2SocketContext);
http.listen(port,"127.0.0.1",()=>console.log("Local champion ready",origin+"/?player=1"));
