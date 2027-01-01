// Run from the repository root with node tests/blackjack/checkTable.cjs.
// Add --activity to exercise V2PlatformPage with the offline socket.
// Set CHROME_BIN to use a different local Chrome installation.
const fs = require("fs"),
  path = require("path"),
  cp = require("child_process");
const activity = process.argv.includes("--activity");
const stageFilter = process.argv.find(arg=>arg.startsWith("--stage="))?.slice(8);
const dir = fs.mkdtempSync(path.resolve(require("os").tmpdir(), "blackjack-table-"));
console.log("Offline fixture and screenshots", dir);
require("esbuild").buildSync({
  entryPoints: [activity ? "tests/blackjack/activity.browser.tsx" : "tests/blackjack/table.browser.tsx"],
  alias: activity ? { "socket.io-client": "./tests/blackjack/activity.browser.tsx" } : {},
  bundle: true,
  loader: { ".png": "dataurl", ".jpg": "dataurl" },
  jsx: "automatic",
  outfile: path.join(dir, "ui.js"),
  define: { "process.env.NODE_ENV": '"production"' },
});
const reset = fs.readFileSync("client/src/shared/styles/global.css", "utf8").replace(/@import url.*;/, "");
fs.writeFileSync(
  path.join(dir, "ui.html"),
  "<!doctype html><meta charset=utf-8><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'\"><style>" +
    reset +
    "</style><link rel=stylesheet href=ui.css><div id=root></div><script src=ui.js></script>",
);
for (const [w, h, stage] of [
  ...(activity ? [[1280,720,"room-config"],[500,500,"room-config"],[844,390,"room-config"],[1280,720,"egg-impact"],[500,500,"egg-impact"],[320,640,"egg-impact"],[900,700,"side-bet-rules"],[500,500,"side-bet-rules"],[844,390,"side-bet-rules"],[900,700,"settings-radio"],[500,500,"settings-radio"],[900,700,"settings-sections"],[500,500,"settings-sections"],[1469,900,"locale-layout"],[844,390,"locale-layout"],[500,500,"locale-layout"],[900,700,"score-tooltips"],[500,500,"score-tooltips"],[1411,949,"selector-scroll"],[500,500,"selector-scroll"],[900,700,"selector"],[500,500,"selector"],[900,700,"credits"],[1280,720,"insurance"],[500,500,"insurance"],[640,320,"insurance"],[844,390,"multi"],[568,320,"actions"], [1024,576,"split"], [640,320,"long"], [500,500,"chips"], [1280,720,"actions"], [844,390,"vacant"], [640,320,"split"], [500,500,"waiting"], [844,390,"waiting"], [500,500,"settlement"], [844,390,"settlement"]] : []),
  [640, 320, "betting"],
  [844, 390, "split"],
  [500, 500, "betting"],
  [1280, 720, "waiting"],
  [500, 500, "split"],
  [844, 390, "betting"],
  [1280, 720, "split"],
].filter(([, , stage])=>!stageFilter || stage===stageFilter)) {
  const dest = path.join(dir, stage + w + ".png");
  const r = cp.spawnSync(
    process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless=new",
      "--mute-audio",
      ...(activity ? ["--virtual-time-budget=1500"] : []),
      "--disable-background-networking",
      "--disable-sync",
      "--disable-extensions",
      "--disable-component-update",
      "--no-first-run",
      "--no-default-browser-check",
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--user-data-dir=" + path.join(dir, "profile"),
      "--window-size=" + w + "," + h,
      "--screenshot=" + dest,
      "--dump-dom",
      require("url").pathToFileURL(path.join(dir, "ui.html")).href + `?${w}x${h}#${stage}`,
    ],
    { encoding: "utf8", timeout: 15000, windowsHide: true },
  );
  console.log(
    stage,
    w,
    r.status,
    r.stdout?.match(/<body[^>]*>/)?.[0],
    r.error || (r.status ? r.stderr?.slice(-300) : ""),
  );
  if (r.status !== 0 || !fs.existsSync(dest) || !r.stdout?.includes('data-check="passed"')) { process.exitCode = 1; break; }
}
