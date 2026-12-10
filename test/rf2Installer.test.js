const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { install, status, enableInConfig, PLUGIN_FILE } = require("../server/rf2Installer");

// rFactor 2 de mentira numa pasta temporaria (o jogo de verdade nunca e tocado)
function fakeGame() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "llg-rf2-"));
  const gameDir = path.join(root, "rFactor 2");
  fs.mkdirSync(path.join(gameDir, "Bin64"), { recursive: true });
  fs.writeFileSync(path.join(gameDir, "Bin64", "rFactor2.exe"), "");
  const sourceFile = path.join(root, PLUGIN_FILE);
  fs.writeFileSync(sourceFile, "plugin novo");
  const cfgFile = path.join(gameDir, "UserData", "player", "CustomPluginVariables.JSON");
  return { root, gameDir, sourceFile, cfgFile, dll: path.join(gameDir, "Bin64", "Plugins", PLUGIN_FILE) };
}

const closed = { isRunning: async () => false, fileVersion: async () => "3.7.15.1" };

function writeCfg(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

test("liga so a entrada do plugin, sem mexer nas outras opcoes nem nos outros plugins", () => {
  const cfg = {
    "TrackIR_rF2_Plugin.dll": { " Enabled": 1 },
    [PLUGIN_FILE]: { " Enabled": 0, UnsubscribedBuffersMask: 160, EnableDirectMemoryAccess: 0 },
  };
  const next = enableInConfig(cfg);
  assert.deepEqual(next[PLUGIN_FILE], { " Enabled": 1, UnsubscribedBuffersMask: 160, EnableDirectMemoryAccess: 0 });
  assert.deepEqual(next["TrackIR_rF2_Plugin.dll"], { " Enabled": 1 });
  assert.equal(cfg[PLUGIN_FILE][" Enabled"], 0, "o original nao muda");
  assert.equal(enableInConfig(next), null, "ja ligado: nada a fazer");
});

test("instala a DLL, liga o plugin e guarda a configuracao original", async () => {
  const g = fakeGame();
  writeCfg(g.cfgFile, { "TrackIR_rF2_Plugin.dll": { " Enabled": 1 } });
  const original = fs.readFileSync(g.cfgFile, "utf8");
  const r = await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, ...closed });
  assert.equal(r.ok, true);
  assert.equal(r.copied, true);
  assert.equal(r.enabled, true);
  assert.equal(fs.readFileSync(g.dll, "utf8"), "plugin novo");
  const cfg = JSON.parse(fs.readFileSync(g.cfgFile, "utf8"));
  assert.equal(cfg[PLUGIN_FILE][" Enabled"], 1);
  assert.deepEqual(cfg["TrackIR_rF2_Plugin.dll"], { " Enabled": 1 });
  assert.equal(fs.readFileSync(r.backup, "utf8"), original, "copia do arquivo original");
  // de novo: nada muda
  const again = await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, ...closed });
  assert.equal(again.copied, false);
  assert.equal(again.enabled, false);
});

test("com o jogo aberto, nada e feito", async () => {
  const g = fakeGame();
  writeCfg(g.cfgFile, {});
  const before = fs.readFileSync(g.cfgFile, "utf8");
  const r = await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, isRunning: async () => true });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "jogo-aberto");
  assert.equal(fs.existsSync(g.dll), false);
  assert.equal(fs.readFileSync(g.cfgFile, "utf8"), before);
});

test("uma DLL do plugin que ja esta no jogo nunca e substituida", async () => {
  const g = fakeGame();
  fs.mkdirSync(path.dirname(g.dll), { recursive: true });
  fs.writeFileSync(g.dll, "plugin do usuario");
  writeCfg(g.cfgFile, { [PLUGIN_FILE]: { " Enabled": 1 } });
  const r = await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, ...closed });
  assert.equal(r.ok, true);
  assert.equal(r.copied, false);
  assert.equal(r.enabled, false);
  assert.equal(r.backup, null, "nada gravado: sem copia");
  assert.equal(fs.readFileSync(g.dll, "utf8"), "plugin do usuario");
});

test("configuracao que nao da para ler: nada e gravado", async () => {
  const g = fakeGame();
  fs.mkdirSync(path.dirname(g.cfgFile), { recursive: true });
  fs.writeFileSync(g.cfgFile, "{ quebrado");
  const r = await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, ...closed });
  assert.equal(r.reason, "config-ilegivel");
  assert.equal(fs.existsSync(g.dll), false);
  assert.equal(fs.readFileSync(g.cfgFile, "utf8"), "{ quebrado");
});

test("jogo nunca aberto: cria a configuracao so com o plugin ligado", async () => {
  const g = fakeGame();
  const r = await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, ...closed });
  assert.equal(r.ok, true);
  assert.equal(r.backup, null);
  assert.deepEqual(JSON.parse(fs.readFileSync(g.cfgFile, "utf8")), { [PLUGIN_FILE]: { " Enabled": 1 } });
});

test("estado: instalado, versao, ligado e jogo aberto", async () => {
  const g = fakeGame();
  let st = await status({ gameDir: g.gameDir, ...closed });
  assert.deepEqual([st.installed, st.enabled, st.configExists], [false, false, false]);
  await install({ gameDir: g.gameDir, sourceFile: g.sourceFile, ...closed });
  st = await status({ gameDir: g.gameDir, isRunning: async () => true, fileVersion: async () => "3.7.15.1" });
  assert.deepEqual([st.found, st.installed, st.version, st.enabled, st.running], [true, true, "3.7.15.1", true, true]);
});
