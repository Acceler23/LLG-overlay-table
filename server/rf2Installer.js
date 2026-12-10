// server/rf2Installer.js
// Instala e liga o rF2SharedMemoryMapPlugin (de The Iron Wolf, licenca MIT; ver
// plugins/rf2/LEIA-ME.txt) no rFactor 2: e por ele que a overlay le os dados do
// jogo. So roda quando pedido pelo botao do painel (POST /api/rf2/plugin).
//
// Cuidado com o jogo de quem usa:
//   - com o rFactor 2 aberto, nada e feito (a DLL fica presa pelo jogo, e ele
//     regrava a configuracao dos plugins ao fechar, desfazendo a mudanca);
//   - uma DLL do plugin que ja esta na pasta nunca e substituida;
//   - no CustomPluginVariables.JSON so a entrada deste plugin muda (" Enabled": 1),
//     e o arquivo original e copiado antes (CustomPluginVariables.JSON.llg-bak);
//   - JSON que nao da para ler: nada e gravado;
//   - quem nao tem o jogo nao e afetado: nada e criado.

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { findSteamLibraries } = require("./acInstaller");

const PLUGIN_FILE = "rFactor2SharedMemoryMapPlugin64.dll";
const PLUGIN_SOURCE = path.join(__dirname, "..", "plugins", "rf2", PLUGIN_FILE);
const ENABLED_KEY = " Enabled"; // o rF2 grava a chave assim, com o espaco na frente

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: "utf8", windowsHide: true, timeout: 10000 }, (err, stdout) => resolve(err ? "" : String(stdout || "")));
  });
}

async function findGameDir() {
  for (const lib of await findSteamLibraries()) {
    const dir = path.join(lib, "steamapps", "common", "rFactor 2");
    if (fs.existsSync(path.join(dir, "Bin64", "rFactor2.exe"))) return dir;
  }
  return null;
}

async function isGameRunning() {
  const out = await run("powershell.exe", ["-NoProfile", "-Command", "[bool](Get-Process rFactor2 -ErrorAction SilentlyContinue)"]);
  return /true/i.test(out);
}

// versao do arquivo (ex: "3.7.15.1"), ou "" se nao der para ler
async function fileVersion(file) {
  const out = await run("powershell.exe", ["-NoProfile", "-Command", `(Get-Item -LiteralPath '${file.replace(/'/g, "''")}').VersionInfo.FileVersion`]);
  return out.trim();
}

const configFile = (gameDir) => path.join(gameDir, "UserData", "player", "CustomPluginVariables.JSON");

// Le a configuracao dos plugins: { exists, ok, data, text }
function readConfig(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (_) {
    return { exists: false, ok: true, data: null, text: null };
  }
  try {
    const data = JSON.parse(text.replace(/^﻿/, ""));
    return { exists: true, ok: !!data && typeof data === "object" && !Array.isArray(data), data, text };
  } catch (_) {
    return { exists: true, ok: false, data: null, text };
  }
}

// Liga o plugin na configuracao. Devolve o objeto novo, ou null se ja estava ligado.
// So a entrada deste plugin muda; as outras (e as outras opcoes dele) ficam como estao.
function enableInConfig(data) {
  const entry = data[PLUGIN_FILE];
  if (entry && Number(entry[ENABLED_KEY]) === 1) return null;
  const next = Object.assign({}, data);
  next[PLUGIN_FILE] = Object.assign({}, entry || {}, { [ENABLED_KEY]: 1 });
  return next;
}

// Estado (so leitura): o painel mostra antes de alguem clicar
async function status(options) {
  const opts = options || {};
  const gameDir = opts.gameDir || (await findGameDir());
  if (!gameDir) return { found: false };
  const dll = path.join(gameDir, "Bin64", "Plugins", PLUGIN_FILE);
  const installed = fs.existsSync(dll);
  const cfg = readConfig(configFile(gameDir));
  const entry = cfg.ok && cfg.data ? cfg.data[PLUGIN_FILE] : null;
  return {
    found: true,
    gameDir,
    installed,
    version: installed ? await (opts.fileVersion || fileVersion)(dll) : "",
    enabled: !!entry && Number(entry[ENABLED_KEY]) === 1,
    configExists: cfg.exists,
    running: await (opts.isRunning || isGameRunning)(),
  };
}

// options (so para testes): { gameDir, sourceFile, isRunning, fileVersion }
async function install(options) {
  const opts = options || {};
  const sourceFile = opts.sourceFile || PLUGIN_SOURCE;
  if (!fs.existsSync(sourceFile)) return { ok: false, reason: "sem-plugin" };
  const gameDir = opts.gameDir || (await findGameDir());
  if (!gameDir) return { ok: false, reason: "sem-jogo" };
  if (await (opts.isRunning || isGameRunning)()) return { ok: false, reason: "jogo-aberto", gameDir };

  const cfgFile = configFile(gameDir);
  const cfg = readConfig(cfgFile);
  if (!cfg.ok) return { ok: false, reason: "config-ilegivel", gameDir };

  // DLL: so copia se nao existir (uma que ja esta la, de qualquer versao, fica)
  const pluginsDir = path.join(gameDir, "Bin64", "Plugins");
  const dll = path.join(pluginsDir, PLUGIN_FILE);
  let copied = false;
  if (!fs.existsSync(dll)) {
    fs.mkdirSync(pluginsDir, { recursive: true });
    fs.copyFileSync(sourceFile, dll, fs.constants.COPYFILE_EXCL);
    copied = true;
  }

  // Configuracao: so liga o plugin. Sem o arquivo (jogo nunca aberto), ele e
  // criado so com esta entrada; o rF2 acrescenta o resto ao abrir.
  let enabled = false;
  let backup = null;
  const next = enableInConfig(cfg.data || {});
  if (next) {
    if (cfg.exists) {
      backup = cfgFile + ".llg-bak";
      fs.writeFileSync(backup, cfg.text);
    } else {
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
    }
    fs.writeFileSync(cfgFile, JSON.stringify(next, null, 2));
    enabled = true;
  }
  if (copied || enabled) console.log(`rFactor 2: plugin da memoria compartilhada ${copied ? "instalado" : "ligado"} em ${gameDir}.`);
  return { ok: true, gameDir, copied, enabled, backup };
}

module.exports = { install, status, enableInConfig, readConfig, PLUGIN_FILE };
