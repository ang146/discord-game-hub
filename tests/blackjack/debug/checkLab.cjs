
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blackjack-lab-cdp-"));
const browser = spawn(process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--mute-audio", "--disable-background-networking", "--disable-sync", "--disable-extensions",
  "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0",
  "--user-data-dir="+path.join(dir,"profile"), "--window-size=1280,800", "about:blank"
], {windowsHide:true,stdio:"ignore"});
const wait = ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=10000) {
  const end=Date.now()+timeout;
  do { try{const v=await fn();if(v)return v;}catch{} await wait(75); } while(Date.now()<end);
  throw Error("Timed out: "+label);
}
let socket;
(async()=>{
  const port=await until(()=>fs.readFileSync(path.join(dir,"profile","DevToolsActivePort"),"utf8").split("\n")[0],"debug port");
  const target=await until(async()=> (await (await fetch("http://127.0.0.1:"+port+"/json")).json()).find(t=>t.type==="page"),"tab");
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;const pending=new Map();
  socket.onmessage=event=>{
    const r=JSON.parse(event.data),p=pending.get(r.id);if(p){pending.delete(r.id);r.error?p.reject(Error(JSON.stringify(r.error))):p.resolve(r.result);}
  };
  const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});
  const evalJs=async expression=>{const result=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
  const evalCheck=expression=>until(()=>evalJs(expression),expression);
  await call("Page.enable");
  await call("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.audioStarts=[];window.decodedClips=0;
    const decode=AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData=function(...args){return decode.apply(this,args).then(b=>{window.decodedClips++;return b;});};
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){let signature=2166136261;if(this.buffer)for(const v of this.buffer.getChannelData(0))signature=Math.imul(signature^(Math.round(v*32767)&65535),16777619);window.audioStarts.push({seconds:this.buffer?.duration,at:performance.now(),signature});return start.apply(this,args);};
  `});
  await call("Page.navigate",{url:"http://127.0.0.1:5174/tests/blackjack/debug/"});
  await evalCheck('document.querySelector("[data-phase=betting]") !== null');
  await evalCheck('document.querySelector("[data-blackjack-shoe]") !== null');
  const click=async selector=>evalJs('document.querySelector('+JSON.stringify(selector)+').click()');
  const screen=async name=>{const r=await call("Page.captureScreenshot",{format:"png"});fs.writeFileSync(path.join(dir,name+".png"),Buffer.from(r.data,"base64"));};
  const button=async name=>evalJs('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==='+JSON.stringify(name)+'||b.textContent==='+JSON.stringify(name)+').click()');
  const select=async(id,value)=>evalJs('(()=>{const e=document.getElementById('+JSON.stringify(id)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change"));})()');
  // Use a real trusted pointer gesture to unlock Web Audio in headless Chrome.
  const {x,y}=await evalJs('(()=>{const b=document.getElementById("sfx-play").getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()');
  await call("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button:"left",clickCount:1});
  await call("Input.dispatchMouseEvent",{type:"mouseReleased",x,y,button:"left",clickCount:1});
  await evalCheck("window.decodedClips===45");
  const near=(duration)=>'Math.abs(s.seconds-'+duration+')<0.002';
  const soundCount=duration=>evalJs('window.audioStarts.filter(s=>'+near(duration)+').length');
  await evalCheck('window.audioStarts.some(s=>'+near(.21)+')');
  await wait(250);
  for (const [name,duration,count] of [["blackjack-deal",.21,8],["blackjack-collect",.49,4],["blackjack-shuffle",.74,3],["blackjack-chip",.24,7],["blackjack-chip-clear",.30,6],["blackjack-flip",.26,4],["blackjack-tick",.10,1],["dice-shake",1.45,3],["dice-throw",.56,3]]) {
    const signatures=[];
    for(let i=0;i<(count>1?2:1);i++){
      const before=await soundCount(duration);
      await select("sfx-sample",name);await click("#sfx-play");
      await evalCheck('window.audioStarts.filter(s=>'+near(duration)+').length==='+ (before+1));
      signatures.push(await evalJs('window.audioStarts.filter(s=>'+near(duration)+').at(-1).signature'));
      await wait((duration+.07)*1000);
    }
    if(count>1 && signatures[0]===signatures[1])throw Error("Adjacent repeated audio variant: "+name);
  }
  await click("#sfx-mute");
  const muted=await evalJs("window.audioStarts.length");
  await click("#sfx-play");await wait(150);
  if(await evalJs("window.audioStarts.length")!==muted)throw Error("Muted sample produced audio");
  await click("#sfx-mute");
  await evalJs("window.audioStarts=[]");
  for(const [shoe,discard] of [["75","25"],["50","50"],["25","75"],["100","0"]]){
    await select("shoe-stage",shoe);
    await evalCheck('document.querySelector("[data-blackjack-shoe]").dataset.pileLevel==='+JSON.stringify(shoe)+' && document.querySelector("[data-blackjack-discard]").dataset.pileLevel==='+JSON.stringify(discard));
    await screen("shoe-"+shoe);
  }
  await screen("betting");
  await button("Rebet");
  await evalCheck('window.audioStarts.some(s=>'+near(.24)+')');
  await evalCheck(`document.querySelector('[data-wager="600"]') !== null`);
  await click('[data-mode="deal"]');
  await evalCheck('document.querySelector("[data-phase=dealing]") !== null');
  await evalCheck('document.querySelector("[data-animation=deal]") !== null');
  await evalCheck('window.audioStarts.some(s=>'+near(.21)+')'); await screen("dealing");
  await evalCheck('document.querySelector("[data-phase=playerTurns]") !== null && document.querySelector("[data-action=stand]") !== null');
  await evalCheck('document.querySelector("[data-preselect=true]") !== null');
  await click('[data-action="stand"]');
  await evalCheck('document.querySelector("[data-action=stand][aria-pressed=true]") !== null');
  await click('[data-action="stand"]');
  await evalCheck('document.querySelector("[data-action=stand][aria-pressed=false]") !== null');
  await click('[data-action="hit"]');
  await evalCheck('document.querySelector("[data-action=hit][aria-pressed=true]") !== null');
  await evalCheck('document.querySelector("[data-indicator=hit]") !== null');
  await screen("opponent-hit");
  await evalCheck('document.querySelector("[data-indicator=stand]") !== null');
  await screen("preselect");
  await until(()=>evalJs('document.querySelectorAll("[data-seat=\\\"3\\\"] [data-card-target]").length===3 && document.querySelector("[data-preselect=false]") !== null'),"queued hit executes once",18000);
  await screen("actions");
  await click('[data-mode="reconnect"]'); await wait(60); if(await evalJs('document.querySelector("[data-animation]") !== null')) throw Error("Reconnection replayed old animation");
  await evalCheck('document.querySelector("[data-phase=playerTurns]") !== null && document.querySelector("[data-action=stand]") !== null');
  await click('[data-mode="win"]');
  await evalCheck('document.querySelector("[data-phase=settlement]") !== null');
  await screen("settlement");
  await click('[data-mode="collect"]');
  await evalCheck('document.querySelector("[data-phase=collecting]") !== null && document.querySelector("[data-animation=collect]") !== null');
  await evalCheck('document.querySelector("[data-phase=betting]") !== null');
  await click('[data-mode="split"]');
  await evalCheck('document.querySelector("[data-action=split]") !== null');
  await click('[data-action="split"]');
  await evalCheck(`document.querySelectorAll('[data-seat="3"] [data-stack]').length===2`);
  await screen("split");
  await click('[data-mode="long"]');
  await evalCheck('document.querySelectorAll("[data-stack]").length===7 && document.querySelectorAll("[data-stack] [data-card-target]").length>=45');
  await screen("long-hands");
  for (const size of ["844x390", "500x500", "640x320"]) {
    await evalJs('(()=>{const v=document.getElementById("viewport");v.value='+JSON.stringify(size)+';v.dispatchEvent(new Event("change"));})()');
    await wait(100);
    await screen("long-"+size);
  }
  const count=await evalJs('document.querySelectorAll("[data-card-target]").length');
  if(count!==55)throw Error("Expected 55 cards in long scenario, got "+count);
  await click('[data-mode="collect"]');
  await evalCheck('document.querySelector("[data-phase=collecting]") !== null && document.querySelectorAll("[data-animation=collect]").length===55');
  await screen("long-collect");
  await evalCheck('document.querySelector("[data-phase=betting]") !== null && document.querySelectorAll("[data-card-target], [data-animation=collect]").length===0');
  await select("deck-count","2");
  await evalCheck('document.querySelector("[data-phase=waiting]")!==null');
  await select("shoe-stage","near-cut");
  await click('[data-mode="natural"]');
  await evalCheck('document.querySelector("[data-cut-card]")!==null && document.querySelector("[data-phase=dealing]")!==null');
  await screen("cut-card");
  await evalCheck('document.querySelector("[data-phase=insurance]")!==null && document.querySelector("[data-insurance-action=insurance]")!==null');
  // Dealer Ace is visible, its Blackjack hole card must remain concealed.
  await evalCheck('document.querySelector("[data-dealer-cards] [aria-label=\\"Hole card\\"]")!==null');
  await click('[data-insurance-action=insurance]');
  await evalCheck('document.querySelector("[data-phase=settlement]")!==null && document.querySelector("[data-cut-card]")!==null && document.querySelector("[data-insurance-result=insurance]")!==null');
  await click('[data-mode="collect"]');
  await evalCheck('document.querySelector("[data-phase=betting]")!==null && document.querySelector("[data-blackjack-shoe]").dataset.pileLevel==="100" && document.querySelector("[data-blackjack-discard]").dataset.pileLevel==="0" && document.querySelector("[data-cut-card]")===null');
  await click('[data-mode="multi"]');
  await evalCheck('document.querySelectorAll("[data-seat-tools]").length===3');
  await click('[data-seat="3"] [data-bet-action="rebet"]');
  await evalCheck(`document.querySelector('[data-seat="3"] [data-wager="600"]')!==null`);
  await click('[data-seat="6"] [data-bet-action="rebet"]');
  await evalCheck(`document.querySelector('[data-seat="6"] [data-wager="200"]')!==null`);
  await click('[data-leave-seat="6"]');
  await evalCheck(`document.querySelector('[data-seat="6"] [data-seat-tools]')===null`);
  // Reproduce the owner's manual multi-seat wager order; capture actual
  // card arrivals in the DOM, not just the static seat arrangement.
  await click('[data-mode="multi"]');
  for (const seat of [2,4]) {
    await click('[data-seat="'+seat+'"] button');
    await evalCheck('document.querySelector("[data-seat-tools=\\"'+seat+'\\"]")!==null');
  }
  await evalJs('window.dealArrivals=[]; window.dealSeen=new Set(); window.dealWatch=setInterval(()=>{for(const el of document.querySelectorAll("[data-card-target]")){const key=el.dataset.cardTarget;if(!window.dealSeen.has(key)){window.dealSeen.add(key);window.dealArrivals.push(key);}}},25); true');
  for (const seat of [2,4,6,3,5]) {
    await click('[data-seat="'+seat+'"] button[aria-label^="Place bet"]');
    await evalCheck('document.querySelector("[data-seat=\\"'+seat+'\\"] [data-wager]")!==null');
  }
  await until(()=>evalJs('window.dealArrivals.length===12'),"five-seat initial deal",16000);
  const arrivals=await evalJs('clearInterval(window.dealWatch);window.dealArrivals');
  const expected=[0,1].flatMap(pass=>[5,3,1,2,4].map(seat=>seat+":0:"+pass).concat("dealer:"+pass));
  if(JSON.stringify(arrivals)!==JSON.stringify(expected))throw Error("Wrong multi-seat deal order: "+JSON.stringify(arrivals));
  await click('[data-mode="insurance"]');
  await evalCheck('document.querySelectorAll("[data-insurance-action]").length===7');
  await screen("insurance-multi");
  await click('[data-seat="3"] [data-insurance-action="insurance"]');
  await click('[data-seat="5"] [data-insurance-action="evenMoney"]');
  await click('[data-seat="6"] [data-insurance-action="decline"]');
  await evalCheck('document.querySelector("[data-phase=playerTurns]")!==null');
  await click('[data-action="stand"]');
  await evalCheck(`document.querySelector('[data-seat="3"][data-active=true]')!==null`);
  await click('[data-action="stand"]');
  await evalCheck('document.querySelector("[data-phase=settlement]")!==null && document.querySelector("[data-insurance-result=evenMoney]")!==null && document.querySelector("[data-insurance-result=insurance]")!==null');
  await screen("insurance-settlement");
  await click('[data-mode="split"]');
  await evalCheck('document.querySelector("[data-preselect=false]")!==null');
  await evalJs("window.audioStarts=[]");
  await until(()=>evalJs('window.audioStarts.filter(s=>'+near(.10)+').length===3'),"final three warning ticks",16000);
  const times=await evalJs('window.audioStarts.filter(s=>'+near(.10)+').map(s=>s.at)');
  if(times.slice(1).some((t,i)=>t-times[i]<750||t-times[i]>1250))throw Error("Warning ticks not spaced roughly one second apart: "+times);
  await wait(1500);
  if(await soundCount(.10)!==3)throw Error("Unexpected warning replay");
  // Actual interactive side-bet lab, including atomic controls and winning
  // pair/21+3/Buster settlement. Decline no-main side wager at the UI.
  await click('[data-mode="side"]');
  await evalCheck('document.querySelector("[data-seat=\\"3\\"] [data-bet-area=playerPair]").disabled');
  const area=kind=>'[data-seat="3"] [data-bet-area="'+kind+'"]';
  for(const kind of ["main","playerPair","twentyOnePlusThree","buster"]){
    await click(area(kind));
    await evalCheck('document.querySelector('+JSON.stringify(area(kind)+' [data-wager="100"]')+')!==null');
  }
  await screen("side-bets");
  await click('[data-seat="3"] [data-bet-action="double"]');
  await evalCheck('document.querySelectorAll("[data-seat=\\"3\\"] [data-wager=\\"200\\"]").length===4');
  await click('[data-seat="3"] [data-bet-action="clear"]');
  await evalCheck('document.querySelectorAll("[data-seat=\\"3\\"] [data-wager]").length===0');
  await click('[data-seat="3"] [data-bet-action="undo"]');
  await evalCheck('document.querySelectorAll("[data-seat=\\"3\\"] [data-wager=\\"200\\"]").length===4');
  await until(()=>evalJs('document.querySelectorAll("[data-seat=\\"3\\"] [data-side-result]").length===2 && document.querySelector("[data-action=stand]")!==null'),"opening side bet results",16000);
  await screen("side-opening");
  await click('[data-action=stand]');
  await evalCheck('document.querySelector("[data-phase=settlement]")!==null && document.querySelectorAll("[data-seat=\\"3\\"] [data-side-result]").length===3');
  const contained = `(()=>{const seat=document.querySelector('[data-seat="3"]');const zone=seat.querySelector('[data-side-bet-zone]');if(!zone)return false;
    const outer=zone.getBoundingClientRect(),areas=[...zone.querySelectorAll('[data-bet-area]')];
    for(let i=0;i<areas.length;i++){const a=areas[i].getBoundingClientRect();for(const bEl of areas.slice(i+1)){const b=bEl.getBoundingClientRect();if(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)return false;}}
    for(const result of zone.querySelectorAll('[data-side-result]')){const a=result.getBoundingClientRect(); if(a.left<outer.left||a.right>outer.right||a.top<outer.top||a.bottom>outer.bottom)return false;}
    const main=zone.querySelector('[data-bet-area=main]');const label=main.querySelector('span').getBoundingClientRect(),chip=main.querySelector('[data-wager]').getBoundingClientRect();
    return label.top>=chip.top+chip.height/2&&label.bottom<=outer.bottom;})()`;
  await evalCheck(contained);
  await screen("side-settlement");
  await select("viewport","auto");await evalCheck(contained);await screen("side-settlement-desktop");
  await click('[data-mode=collect]');
  await evalCheck('document.querySelector("[data-phase=betting]")!==null');
  await click('[data-seat="3"] [data-bet-action="rebet"]');
  await evalCheck('document.querySelectorAll("[data-seat=\\"3\\"] [data-wager=\\"200\\"]").length===4');
  await select("side-bets","off");
  await evalCheck('document.querySelector("[data-side-bet-zone]")===null');
  // Compact layouts hide banners; at all sizes, every owned seat has a
  // visual-only pulse and all other seats remain static.
  await select("side-bets","on");
  await click('[data-mode=multi]');
  await select("viewport","640x320");
  const compact='(()=>{const banners=[...document.querySelectorAll("[data-player-banner]")];const zones=[...document.querySelectorAll("[data-self=true] > [data-side-bet-zone]")];const others=[...document.querySelectorAll("[data-self=false] > [data-side-bet-zone]")];return banners.length>0&&banners.every(b=>getComputedStyle(b).display==="none")&&zones.length===3&&zones.every(z=>getComputedStyle(z,"::after").animationName!=="none")&&others.every(z=>getComputedStyle(z,"::after").animationName==="none");})()';
  await evalCheck(compact);
  // Fixed mirrored betting ring positions: a previously vacant seat becomes
  // owned and gains the control row, without moving its betting target.
  const rectFor=(seat)=>evalJs('(()=>{const seat=document.querySelector("[data-seat=\\"'+seat+'\\"]");const r=(seat.querySelector(":scope > [data-side-bet-zone]")??seat.querySelector(":scope > button")).getBoundingClientRect();return [r.top,r.width,r.height];})()');
  const left=await rectFor(3),right=await rectFor(4);
  if(left.some((v,i)=>Math.abs(v-right[i])>1))throw Error("Symmetric rings not aligned: "+JSON.stringify([left,right]));
  await click('[data-seat="4"] button');
  await evalCheck('document.querySelector("[data-seat-tools=\\"4\\"]")!==null');
  const ownedRight=await rectFor(4);
  if(right.some((v,i)=>Math.abs(v-ownedRight[i])>1))throw Error("Adding seat tools moved the wager target: "+JSON.stringify([right,ownedRight]));
  await click('[data-leave-seat="4"]');
  await evalCheck('document.querySelector("[data-seat-tools=\\"4\\"]")===null');
  await screen("compact-owned-seats");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await evalCheck('(()=>{const z=document.querySelector("[data-self=true] > [data-side-bet-zone]");return getComputedStyle(z,"::after").animationName==="none" && getComputedStyle(z,"::after").borderTopWidth==="2px";})()');
  await call("Emulation.setEmulatedMedia",{features:[]});
  await select("viewport","auto");
  await evalCheck('[...document.querySelectorAll("[data-player-banner]")].every(b=>getComputedStyle(b).display!=="none")');
  await evalCheck('(()=>{const zones=[...document.querySelectorAll("[data-self=true] > [data-side-bet-zone]")];const others=[...document.querySelectorAll("[data-self=false] > [data-side-bet-zone], [data-self=false] > [class*=betRing]")];return zones.length===3&&zones.every(z=>getComputedStyle(z,"::after").animationName!=="none")&&others.length>0&&others.every(z=>getComputedStyle(z,"::after").animationName==="none");})()');
  await screen("desktop-owned-seats");
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await evalCheck('(()=>{const z=document.querySelector("[data-self=true] > [data-side-bet-zone]");return getComputedStyle(z,"::after").animationName==="none" && getComputedStyle(z,"::after").borderTopWidth==="2px";})()');
  await call("Emulation.setEmulatedMedia",{features:[]});
  await select("side-bets","off");
  await click('[data-mode=multi]');
  await evalCheck('(()=>{const rings=[...document.querySelectorAll("[data-self=true] > [class*=betRing]")];return rings.length===3&&rings.every(z=>getComputedStyle(z,"::after").animationName!=="none");})()');
  await select("side-bets","on");
  // Footer content changes must not shrink or shift the table at any size.
  for(const size of ["500x500","640x320"]){
    await select("viewport",size);
    await click('[data-mode="side"]');
    await evalCheck('document.querySelector("[data-phase=betting]")!==null');
    await button("Spectate");
    await evalCheck('[...document.querySelectorAll("[data-self=true]")].length===0');
    const dimensions=()=>evalJs('(()=>{const t=document.querySelector("[data-phase]").getBoundingClientRect();return [t.left,t.top,t.width,t.height];})()');
    const before=await dimensions();
    await click('[data-seat="3"] button');
    await evalCheck('document.querySelector("[data-seat-tools=\\"3\\"]")!==null');
    const seated=await dimensions();
    if(before.some((v,i)=>Math.abs(v-seated[i])>.5))throw Error("Taking a seat resized table: "+JSON.stringify([size,before,seated]));
    await click('[data-mode=split]');
    await evalCheck('document.querySelector("[data-phase=playerTurns]")!==null');
    const action=await dimensions();
    if(before.some((v,i)=>Math.abs(v-action[i])>.5))throw Error("Action footer resized table: "+JSON.stringify([size,before,action]));
    await screen("fixed-footer-"+size);
  }
  console.log("Audio checks: all 45 clips decoded, eight randomized pools without adjacent duplicates, mute, live deal/bet and three timed ticks passed.");
  console.log("Local UI lab checks passed:",dir);
  await call("Browser.close").catch(()=>{});
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(socket)socket.close();browser.kill();});
setTimeout(()=>{browser.kill();if(socket)socket.close();process.exit(2);},150000).unref();
