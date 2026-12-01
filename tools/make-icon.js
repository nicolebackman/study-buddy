// Renders tools/icon.html to build/icon-1024.png and build/icon.icns.  Run: npm run icon
const { app, BrowserWindow } = require("electron");
const path = require("path"); const fs = require("fs"); const { execFileSync } = require("child_process");
const root = path.join(__dirname, ".."), out = path.join(root, "build");
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, backgroundColor: "#00000000", webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, "icon.html"));
  await new Promise((r) => setTimeout(r, 600));
  fs.mkdirSync(out, { recursive: true });
  const png = path.join(out, "icon-1024.png");
  fs.writeFileSync(png, (await win.webContents.capturePage()).resize({ width: 1024, height: 1024 }).toPNG());
  const set = path.join(out, "icon.iconset"); fs.rmSync(set, { recursive: true, force: true }); fs.mkdirSync(set);
  for (const s of [16, 32, 128, 256, 512]) for (const k of [1, 2]) {
    execFileSync("sips", ["-z", String(s * k), String(s * k), png, "--out", path.join(set, `icon_${s}x${s}${k === 2 ? "@2x" : ""}.png`)], { stdio: "ignore" });
  }
  execFileSync("iconutil", ["-c", "icns", set, "-o", path.join(out, "icon.icns")]);
  fs.rmSync(set, { recursive: true, force: true });
  console.log("Wrote build/icon-1024.png and build/icon.icns"); app.quit();
});
