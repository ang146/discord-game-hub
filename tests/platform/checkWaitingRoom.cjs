// Silent real-browser waiting-room layout regression. Run at the repository root.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(),"waiting-room-cdp-"));
const wait = ms => new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=15000) {
  const end=Date.now()+timeout;
  do {try{const v=await fn(); if(v)return v;}catch{} await wait(80);} while(Date.now()<end);
  throw Error("Timed out: "+label);
}
let browser, socket;
(async()=>{
  // The fixture is entirely local. Bundle it like the Blackjack Activity checks
  // rather than waiting for Vite dependency pre-bundling or external fonts.
  require("esbuild").buildSync({entryPoints:["tests/platform/waiting-room.browser.tsx"],bundle:true,
    jsx:"automatic",loader:{".png":"dataurl",".jpg":"dataurl"},outfile:path.join(dir,"fixture.js"),
    define:{"process.env.NODE_ENV":'"production"'}});
  const cssPath=path.join(dir,"fixture.css");
  fs.writeFileSync(cssPath,fs.readFileSync(cssPath,"utf8").replace(/^@import[^\r\n]*$/gm,""));
  fs.writeFileSync(path.join(dir,"fixture.html"),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><div id="root"></div><script src="fixture.js"></script>');
  browser=spawn(process.env.CHROME_BIN||"C:/Program Files/Google/Chrome/Application/chrome.exe",[
    "--headless=new","--mute-audio","--disable-background-networking","--disable-sync","--disable-extensions",
    "--no-first-run","--no-default-browser-check","--remote-debugging-port=0",
    "--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND",
    "--user-data-dir="+path.join(dir,"profile"),"about:blank"],{windowsHide:true,stdio:"ignore"});
  const port=await until(()=>fs.readFileSync(path.join(dir,"profile","DevToolsActivePort"),"utf8").split("\n")[0],"Chrome port");
  const target=await until(async()=> (await (await fetch("http://127.0.0.1:"+port+"/json")).json()).find(t=>t.type==="page"),"tab");
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;const pending=new Map();
  socket.onmessage=e=>{const r=JSON.parse(e.data),p=pending.get(r.id);if(r.method==="Runtime.exceptionThrown") console.error(r.params.exceptionDetails);if(r.method==="Log.entryAdded"&&r.params.entry.level==="error")console.error(r.params.entry.text);if(p){pending.delete(r.id);r.error?p.reject(Error(JSON.stringify(r.error))):p.resolve(r.result);}};
  const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>{const result=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
  await call("Page.enable");
  await call("Runtime.enable");
  await call("Log.enable");
  await call("Page.navigate",{url:require("node:url").pathToFileURL(path.join(dir,"fixture.html")).href});
  await until(()=>evaluate('document.querySelector("[data-waiting-table]")!==null'),"room").catch(async e=>{console.error(await evaluate("document.body.innerText")); throw e;});
  const scenario=async options=>{await evaluate("window.dispatchEvent(new CustomEvent('waiting-fixture',{detail:"+JSON.stringify(options)+"}));");await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");};
  const rects=()=>evaluate(`(()=>{
    const rect=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
    const table=document.querySelector("[data-waiting-table]");
    const seats=[...document.querySelectorAll("[data-waiting-seat]")].map(e=>rect(e.firstElementChild));
    const own=document.querySelector("[data-waiting-seat] [data-self=true]");
    const avatar=own?.querySelector("[data-avatar]"), name=own?.querySelector("[class*=memberName]"), status=own?.querySelector("[class*=memberStatus]");
    const actions=own?.querySelector("[class*=seatActions]");
    return {table:rect(table),seats,preview:rect(table.parentElement),own:own?{avatar:rect(avatar),name:rect(name),status:rect(status),actions:rect(actions),tile:rect(own)}:null};
  })()`);
  const approx=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<.6);
  let count=0, previous;
  for(const [width,height] of [[1609,715],[1200,612],[844,390],[500,500],[640,320]]){
    await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
    for(const gameId of ["mahjong","big-two"]){
      await scenario({gameId,seat:1});
      const baseline=await rects();
      if(baseline.table[3]<30||baseline.table[2]<60) throw Error("Collapsed table "+JSON.stringify({width,height,baseline}));
      if(previous&&gameId==="mahjong"&&approx(previous,baseline.table))throw Error("Resize did not affect table");
      if(gameId==="mahjong")previous=baseline.table;
      for(const options of [{seat:2},{seat:3},{seat:4},{seat:0},{seat:2,ready:true},{seat:3,others:true},{seat:1,long:true,hk:false}]){
        await scenario({gameId,...options});
        const actual=await rects();
        if(!approx(baseline.table,actual.table)||actual.seats.some((r,i)=>!approx(r,baseline.seats[i])))throw Error("Seat altered geometry "+JSON.stringify({width,height,gameId,options,baseline,actual}));
        if(actual.seats.some(r=>Math.abs(r[3]-actual.seats[0][3])>.6))throw Error("Unequal tile heights");
        if(actual.own){
          const {avatar,name,status,actions,tile}=actual.own;
          if(avatar[0]+avatar[2]>name[0]+.6||name[1]+name[3]>status[1]+.6||actions[1]+actions[3]>tile[1]+tile[3]+.6)throw Error("Overlapping seat contents "+JSON.stringify({width,height,options,actual}));
        }
        count++;
      }
      await scenario({gameId,seat:3,others:true});
      if(gameId==="mahjong"){
        const shot=await call("Page.captureScreenshot",{format:"png"});
        fs.writeFileSync(path.join(dir,width+"x"+height+".png"),Buffer.from(shot.data,"base64"));
      }
    }
  }
  console.log(count+" waiting-room geometry checks passed; screenshots: "+dir);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{socket?.close();browser?.kill();});
