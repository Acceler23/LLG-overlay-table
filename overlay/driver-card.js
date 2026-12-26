const WS_URL = `ws://${location.hostname}:${location.port || 8080}/ws`;

// ?base=12: o card (com a barra de informacoes) encosta embaixo, a 12 px do fim
// da fonte (a margem no OBS fica certa). Sem o parametro: no alto, como sempre.
const BASE_PX = Number(new URLSearchParams(location.search).get("base"));
if (BASE_PX > 0) {
  Object.assign(document.body.style, { boxSizing: "border-box", height: "100vh", display: "flex", flexDirection: "column", justifyContent: "flex-end", paddingTop: "0", paddingBottom: `${BASE_PX}px` });
  document.getElementById("card").style.flexShrink = "0";
}

let rltConfig = null;
let latestStandings = [];
let latestSessionState = null; // 1 treino, 2 teste, 3 classificacao, 5 corrida, 6 time attack
let standingsView = false;
let standingsColumnIndex = 0;
const STANDINGS_COLUMN_MODES = ["Pts", "Pts proj.", "Gap líder"];

let stablePlayerName = null;
let pendingPlayerName = null;
let pendingPlayerSince = 0;
// Troca de piloto em foco: vale assim que duas leituras seguidas do jogo
// concordam (~0,13 s cada). Uma leitura isolada e ignorada, para a camera
// passando por outro carro nao fazer o destaque piscar.
const PLAYER_STABLE_MS = 100;

// Fonte online primeiro, pasta local overlay/assets como reserva.
const logoLoader = LLGLogos.createLoader("assets");
let teamLogoOverrides = {};
try {
  const saved = localStorage.getItem("teamLogoOverrides");
  if (saved) teamLogoOverrides = JSON.parse(saved) || {};
} catch (_) {}

const normalizeDriverName = LLGNames.normalizeName;
const nameCandidates = LLGNames.nameCandidates;

// Mesmo casador da tabela (shared/names.js), para o card e a tabela
// mostrarem sempre o mesmo piloto.
let rltMatcher = null;

function rebuildRltMatcher() {
  const hasDrivers =
    rltConfig &&
    ((rltConfig.drivers && rltConfig.drivers.length) || (rltConfig.standingsRows && rltConfig.standingsRows.length));
  rltMatcher = hasDrivers
    ? LLGNames.createMatcher(LLGNames.buildPool(rltConfig), {
        // ligacoes feitas a mao no painel (aba Pilotos) valem junto com o RLT_INGAME_MAP
        explicitMap: Object.assign({}, typeof RLT_INGAME_MAP !== "undefined" ? RLT_INGAME_MAP : {}, (rltConfig && rltConfig.manualLinks) || {}),
      })
    : null;
  if (rltMatcher) rltMatcher.prime(latestStandings.map((e) => e.name));
}

function rltLookup(entry) {
  if (!rltMatcher || !entry) return null;
  return rltMatcher.lookup(entry.name || "");
}

function ordinal(n) {
  const x = Number(n);
  if (!Number.isFinite(x) || x <= 0) return "";
  const j = x % 10;
  const k = x % 100;
  if (j === 1 && k !== 11) return "st";
  if (j === 2 && k !== 12) return "nd";
  if (j === 3 && k !== 13) return "rd";
  return "th";
}

function formatTime(ms) {
  if (!ms || ms <= 0) return "—";
  const total = ms / 1000;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  if (m > 0) return `${m}:${s.toFixed(3).padStart(6, "0")}`;
  return s.toFixed(3);
}

// Logo da equipe ("team") ou do carro ("car"), escolhido no painel (igual a tabela)
let logoPrefer = "team";
try {
  if (localStorage.getItem("logoPrefer") === "car") logoPrefer = "car";
} catch (_) {}

function rltDisplayName(entry) {
  const fallback = (entry && entry.name) || "";
  const info = rltLookup(entry);
  if (!info) return fallback;
  if (info.firstName && info.lastName) {
    const full = `${info.firstName} ${info.lastName}`.trim();
    if (full) return full;
  }
  if (info.displayName && String(info.displayName).trim()) return info.displayName;
  if (info.inGameName && String(info.inGameName).trim()) return info.inGameName;
  return fallback;
}

// ---- foto do piloto (shared/avatars.js) ----
let avatarIndex = [];
let avatarVersion = ""; // muda quando uma foto da pasta muda (recarrega)

// nomes do piloto no RLT, para achar o arquivo "<nome no RLT>__<nome no jogo>"
function rltNamesFor(entry) {
  const info = rltLookup(entry);
  if (!info) return [];
  return [info.displayName, [info.firstName, info.lastName].filter(Boolean).join(" "), info.driverName].filter((n) => n && String(n).trim());
}

function setPhoto(entry) {
  const card = document.getElementById("card");
  const img = document.getElementById("photo");
  const file = LLGAvatars.find(avatarIndex, rltNamesFor(entry), String(entry.name || "").replace(/\u200B+$/, ""));
  card.classList.toggle("has-photo", !!file);
  if (!file) {
    img.removeAttribute("src");
    img.dataset.file = "";
    return;
  }
  // pasta das fotos escolhida no painel, servida em /overlay/avatars/. A foto
  // ocupa a largura da caixa (120 px) e e cortada embaixo, no fim do centro azul.
  const src = `avatars/${encodeURIComponent(file)}?v=${encodeURIComponent(avatarVersion)}`;
  if (img.dataset.file === src) return;
  img.dataset.file = src;
  img.onerror = () => card.classList.remove("has-photo"); // arquivo sumiu ou nao abre
  img.src = src;
}

function rltTeamName(entry) {
  const info = rltLookup(entry);
  if (info && info.teamName) return info.teamName;
  // a equipe do proprio jogo (LMU) so vale sem temporada do RLT aplicada
  if (!rltConfig && entry.teamName) return entry.teamName;
  return entry.carName || "";
}

// Nome completo da equipe (so para exibir; os logos usam o nome curto).
function rltTeamFullName(entry) {
  const info = rltLookup(entry);
  return (info && info.teamFullName) || rltTeamName(entry);
}

// Equipe de verdade (sem cair no nome do carro): a do RLT ou, sem temporada, a do jogo (LMU)
function realTeam(entry) {
  const info = rltLookup(entry);
  if (info && info.teamName) return { name: info.teamName, full: info.teamFullName || info.teamName, color: info.teamPrimaryColor };
  if (!rltConfig && entry.teamName) return { name: entry.teamName, full: entry.teamName, color: null };
  return null;
}

// Nome da classe, igual ao cabecalho da tabela: classe do RLT quando ha
// temporada, modelo do carro em classe dividida por carro, senao a classe do
// jogo ja formatada (CLASS_NAME_OVERRIDES, sem sufixos tecnicos).
function classLabel(entry) {
  const key = grouper.key(entry, latestStandings);
  if (rltEnabled()) {
    const c = rltConfig.classes.find((x) => x.uniqueName === key || x.name === key);
    if (c) return LLGDisplay.formatClassName(c.name || c.uniqueName);
  }
  return LLGDisplay.formatClassName(key);
}

function rltRaceNumber(entry) {
  const info = rltLookup(entry);
  if (info && info.raceNumber != null && String(info.raceNumber).trim() !== "") return String(info.raceNumber);
  // o LMU informa o numero do carro (entry.carNumber)
  if (entry && entry.carNumber != null && String(entry.carNumber).trim() !== "") return String(entry.carNumber);
  return "";
}

// Mesma cor de classe da tabela (RLT, CLASS_COLORS ou cor derivada do nome).
function classColor(entry) {
  return LLGDisplay.classColor(grouper.key(entry, latestStandings), rltEnabled() ? rltConfig.classes : null);
}

function updateStablePlayer(standings) {
  const viewed = (standings || []).find((e) => e.isPlayer);
  const name = viewed ? viewed.name : null;
  const now = Date.now();
  if (!stablePlayerName && name) {
    stablePlayerName = name;
    pendingPlayerName = null;
    return;
  }
  if (name && name === stablePlayerName) {
    pendingPlayerName = null;
    return;
  }
  if (!name) {
    pendingPlayerName = null;
    return;
  }
  if (name === pendingPlayerName) {
    if (now - pendingPlayerSince >= PLAYER_STABLE_MS) {
      stablePlayerName = name;
      pendingPlayerName = null;
    }
    return;
  }
  pendingPlayerName = name;
  pendingPlayerSince = now;
}

function rltEnabled() {
  return !!(rltConfig && rltConfig.classes && rltConfig.classes.length > 0);
}

// Mesma regra de classe da tabela (shared/groups.js), incluindo as classes
// divididas por modelo de carro (SPLIT_BY_CAR_CLASSES em drivers-config.js).
const grouper = LLGGroups.createGrouper({
  rltEnabled: () => rltEnabled(),
  lookup: (entry) => rltLookup(entry),
  splitClasses: typeof SPLIT_BY_CAR_CLASSES !== "undefined" ? SPLIT_BY_CAR_CLASSES : [],
});

function classPosition(entry, standings) {
  return grouper.position(entry, standings);
}

// ---- pagina de disputas: pedais ----
// Quando a tabela esta na pagina de disputas (ela avisa pelo WebSocket, ver
// announceBattleState em timing-table.js), a barra de informacoes do card vira
// a dos pedais: o acelerador enche da esquerda e o freio da direita, com a
// marcha no meio e a velocidade ao lado. So aparece se o jogo informa os pedais
// do carro em foco (por enquanto, o Le Mans Ultimate).
const BATTLE_STATE_MAX_AGE_MS = 6000; // a tabela repete o aviso a cada 2 s
let battlePage = { active: false, standings: null, at: 0 };

// O aviso da tabela vale enquanto ela continua mandando (a cada 2 s)
function tableAnnounced() {
  return Date.now() - battlePage.at <= BATTLE_STATE_MAX_AGE_MS;
}

// Pontuacao na tela: segue o que a TABELA mostra (ela avisa). Sem a tabela
// aberta, vale o que as teclas pediram aqui mesmo.
function showingStandings() {
  if (tableAnnounced() && typeof battlePage.standings === "boolean") return battlePage.standings;
  return standingsView;
}

function showPedals(entry) {
  if (!battlePage.active || !tableAnnounced()) return false;
  if (latestSessionState !== 5) return false; // a tabela ja nao liga disputas com a pontuacao na tela
  return typeof entry.throttle === "number" && typeof entry.brake === "number";
}

function renderPedals(page, entry) {
  if (page.dataset.mode !== "inputs") {
    // monta uma vez; depois so muda as larguras e os textos
    page.dataset.mode = "inputs";
    page.className = "info-page inputs";
    page.innerHTML = `
      <div class="pedal-track">
        <div class="pedal-fill throttle"></div>
        <div class="pedal-fill brake"></div>
        <div class="pedal-gear"><span class="sk"></span></div>
      </div>
      <div class="pedal-speed"><span class="sk"></span></div>`;
  }
  const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  page.querySelector(".pedal-fill.throttle").style.width = pct(entry.throttle);
  page.querySelector(".pedal-fill.brake").style.width = pct(entry.brake);
  const gear = entry.gear;
  page.querySelector(".pedal-gear span").textContent = gear == null ? "—" : gear < 0 ? "R" : gear === 0 ? "N" : String(gear);
  page.querySelector(".pedal-speed span").textContent = typeof entry.speedKmh === "number" ? `${Math.round(entry.speedKmh)} km/h` : "—";
}

// ---- LMU: energia virtual e disputa ----
// Corrida no LMU, carro com energia virtual (nao LMP2/LMP3): fora de disputa a
// barra mostra so a energia, numa barra degrade com a %, e a estimativa de
// voltas que ela ainda da (e o gasto por volta), pela media das ultimas voltas
// completas. Em disputa (o carro da frente ou o de tras da mesma classe a menos
// de CARD_BATTLE_GAP_S, com o filtro de tempo de shared/battles.js): os pedais e a marcha.
const CARD_BATTLE_GAP_S = 1.0;
const VE_LAPS_AVG = 3; // media das ultimas voltas
const VE_REFILL = 0.02; // subiu mais que isso: reabasteceu no box
let latestGame = "";
let latestCamera = null; // LMU: camera atual do jogo (session.camera)
// LMU com a camera no painel do carro (Dashcam): a barra vira a dos pedais, em qualquer sessao
const onDashcam = () => latestGame === "lmu" && !!latestCamera && latestCamera.view === "Dashcam";
let latestTrackLength = 0;
const cardGaps = LLGGaps.createGapTracker();
const cardBattles = LLGBattles.createBattleDetector({ gap: CARD_BATTLE_GAP_S });
const veLaps = new Map(); // nome -> { lap, ve, uses: [] }

function hasVirtualEnergy(entry) {
  return latestGame === "lmu" && typeof entry.virtualEnergy === "number" && !/LMP\s*[23]/i.test(String(entry.carClass || ""));
}

// gasto de energia por volta de cada carro (fracao 0 a 1)
function noteEnergy(list) {
  list.forEach((e) => {
    if (!e || !e.name || typeof e.virtualEnergy !== "number") return;
    const lap = Number(e.lapsCompleted) || 0;
    const ve = e.virtualEnergy;
    const st = veLaps.get(e.name);
    if (!st) {
      veLaps.set(e.name, { lap, ve, uses: [] });
      return;
    }
    if (ve > st.ve + VE_REFILL) {
      // reabasteceu: a volta de agora nao serve de medida
      st.lap = lap;
      st.ve = ve;
      return;
    }
    if (lap === st.lap) return;
    const used = st.ve - ve;
    if (lap === st.lap + 1 && used > 0 && used < 0.5 && (e.pitMode || 0) === 0) {
      st.uses.push(used);
      if (st.uses.length > VE_LAPS_AVG) st.uses.shift();
    }
    st.lap = lap;
    st.ve = ve;
  });
}

function energyUsePerLap(entry) {
  const st = veLaps.get(entry.name);
  if (!st || !st.uses.length) return null;
  return st.uses.reduce((a, b) => a + b, 0) / st.uses.length;
}

// disputas da corrida por classe (o ultimo de uma classe nao forma par com o primeiro da outra)
let cardBattleNames = new Set();
function noteBattles(list) {
  if (latestSessionState !== 5) {
    cardBattles.reset();
    cardBattleNames = new Set();
    return;
  }
  const t = Date.now();
  cardGaps.update(list, t);
  const eligible = (e) => (e.raceState === 3 || e.raceState === 4 || e.raceState === 5 || e.raceState === 6 || (e.pitMode || 0) !== 0 ? null : e);
  const byClass = new Map();
  list
    .slice()
    .sort((a, b) => (a.position || 999) - (b.position || 999))
    .forEach((e) => {
      const key = grouper.key(e, list);
      if (!byClass.has(key)) byClass.set(key, []);
      byClass.get(key).push(eligible(e));
    });
  const chained = [];
  byClass.forEach((l) => {
    if (chained.length) chained.push(null);
    l.forEach((e) => chained.push(e));
  });
  const gapOf = (behind, ahead) => {
    const g = cardGaps.gap(behind.name, ahead.name, latestTrackLength);
    return g && !g.laps ? g.sec : null;
  };
  cardBattleNames = cardBattles.update(chained, gapOf, t);
}

function renderEnergy(page, entry) {
  if (page.dataset.mode !== "energy") {
    page.dataset.mode = "energy";
    page.className = "info-page energy";
    page.innerHTML = `
      <span class="info-label sk">Energia</span>
      <div class="ve-track"><div class="ve-empty"></div><div class="ve-pct"><span class="sk"></span></div></div>
      <span class="ve-est sk"></span>`;
  }
  const pct = Math.round(Math.max(0, Math.min(1, entry.virtualEnergy)) * 100);
  page.querySelector(".ve-empty").style.width = `${100 - pct}%`;
  page.querySelector(".ve-pct span").textContent = `${pct}%`;
  const use = energyUsePerLap(entry);
  let est = "";
  if (use > 0) {
    const laps = Math.floor(entry.virtualEnergy / use);
    const per = (use * 100).toFixed(1).replace(".", ",");
    est = `${laps} ${laps === 1 ? "VOLTA" : "VOLTAS"} · ${per}%/V`;
  }
  page.querySelector(".ve-est").textContent = est;
}

// ---- treino e classificacao: as tres parciais da volta ----
// Em cima o nome e a barra da parcial. A barra da parcial em andamento enche
// com a distancia percorrida nela (setores aprendidos pelo servidor, no mapa
// da pista); as fechadas ficam cheias, na cor da parcial (shared/sectors.js).
// Embaixo, so o delta SOMADO ate o fim daquela parcial contra a melhor volta
// do lider da classe (verde mais rapido, vermelho mais lento): no S3, o da
// volta inteira. Parcial aberta, ou sem ninguem para comparar: vazio.
let trackSectors = null; // { length, starts: [0, inicio do S2, inicio do S3] }

function sectorProgress(entry, i) {
  if (!trackSectors || typeof entry.lapDistance !== "number") return null;
  const start = trackSectors.starts[i];
  const end = i < 2 ? trackSectors.starts[i + 1] : trackSectors.length;
  if (!(end > start)) return null;
  return Math.max(0, Math.min(1, (entry.lapDistance - start) / (end - start)));
}

function renderSectors(stats, entry) {
  if (stats.dataset.mode !== "sectors") {
    stats.dataset.mode = "sectors";
    stats.className = "info-page sectors";
    stats.innerHTML = [0, 1, 2]
      .map((i) => `<div class="stat sector"><div class="l sk">S${i + 1}</div><div class="bar"><i></i></div><div class="t sk"><span class="v"></span></div></div>`)
      .join("");
  }
  const sectors = sectorTracker.view(entry.name, Date.now());
  const signed = (ms) => `${ms > 0 ? "+" : ms < 0 ? "-" : ""}${(Math.abs(ms) / 1000).toFixed(3)}`;
  const tone = (ms) => (ms < 0 ? "ahead" : ms > 0 ? "behind" : "");
  const cur = typeof entry.currentSector === "number" ? entry.currentSector : null;
  const lapDone = sectors.every((s) => s.ms != null); // volta terminada na tela
  Array.from(stats.children).forEach((cell, i) => {
    const sec = sectors[i];
    const closed = sec.ms != null;
    const open = !closed && !lapDone && i === cur;
    cell.className = `stat sector${closed && sec.color ? " " + sec.color : ""}${open ? " running" : ""}`;

    // barra: cheia quando fechada, enchendo na parcial em andamento
    const p = closed ? 1 : open ? sectorProgress(entry, i) : 0;
    const fill = cell.querySelector(".bar i");
    const w = Math.round((p == null ? 0 : p) * 1000) / 10;
    const before = Number(fill.dataset.w || 0);
    fill.style.transition = w < before - 1 ? "none" : ""; // volta nova: zera sem animar para tras
    fill.style.width = `${w}%`;
    fill.dataset.w = String(w);

    const has = closed && sec.cumMs != null;
    const main = has ? signed(sec.cumMs) : "";
    const v = cell.querySelector(".v");
    if (v.textContent !== main) v.textContent = main;
    v.className = `v ${has ? tone(sec.cumMs) : ""}`.trim();
  });
}

const sectorTracker = LLGSectors.createSectorTracker();

// treino, classificacao e time attack: o card mostra as parciais da volta
function isTimedSession() {
  return latestSessionState === 1 || latestSessionState === 2 || latestSessionState === 3 || latestSessionState === 6;
}

function findPlayer(standings) {
  updateStablePlayer(standings);
  if (stablePlayerName) {
    const hit = (standings || []).find((e) => e.name === stablePlayerName);
    if (hit) return hit;
  }
  return (standings || []).find((e) => e.isPlayer) || null;
}

function findStandingsRow(entry) {
  if (!entry || !rltConfig || !Array.isArray(rltConfig.standingsRows)) return null;
  // piloto reconhecido (da lista de pilotos ou da pontuacao): a linha dele, pelo nome inteiro
  const info = rltLookup(entry);
  if (info) {
    const same = (a, b) => !!a && !!b && normalizeDriverName(a) === normalizeDriverName(b);
    const byName =
      rltConfig.standingsRows.find((r) => same(r.driverName, info.driverName)) ||
      rltConfig.standingsRows.find((r) => same(r.displayName, info.displayName));
    if (byName) return byName;
  }
  // nao reconhecido: so pelo nome inteiro (os apelidos tem nome e sobrenome
  // soltos e davam a pontuacao de outro piloto com o mesmo nome ou sobrenome)
  const keys = nameCandidates(entry.name);
  for (const r of rltConfig.standingsRows) {
    const pool = [normalizeDriverName(r.displayName), normalizeDriverName(r.driverName), normalizeDriverName(r.inGameName)].filter(Boolean);
    for (const k of keys) {
      if (pool.includes(k)) return r;
    }
  }
  return null;
}

// ---- velocidade maxima de cada piloto na sessao (o jogo manda a de agora) ----
const topSpeed = new Map();
function noteTopSpeeds(list) {
  (list || []).forEach((e) => {
    if (!e || !e.name || typeof e.speedKmh !== "number" || !(e.speedKmh < 500)) return;
    if (e.speedKmh > (topSpeed.get(e.name) || 0)) topSpeed.set(e.name, e.speedKmh);
  });
}

// ---- entrada animada: toda vez que o card estava escondido e aparece ----
const INTRO_MS = 950; // a barra de informacoes desce depois que o card montou
let introUntil = 0;
let cardShown = false;
function playIntro() {
  const card = document.getElementById("card");
  card.classList.remove("pre"); // no mesmo quadro em que a entrada comeca: nada aparece antes
  card.classList.remove("play");
  void card.offsetWidth; // recomeca as animacoes
  card.classList.add("play");
  dropInfo(false);
  introUntil = Date.now() + INTRO_MS;
  setTimeout(render, INTRO_MS + 20);
}
// Fonte do OBS escondida e mostrada de novo: entra de novo. Ao esconder, o card
// ja se apaga: o OBS guarda o ultimo quadro da fonte e o mostra por um instante
// quando ela volta; com o card apagado, esse quadro e vazio e a entrada comeca
// limpa (sem o card inteiro piscando antes).
window.addEventListener("obsSourceVisibleChanged", (e) => {
  const visible = !!(e && e.detail && e.detail.visible);
  const card = document.getElementById("card");
  if (!visible) {
    card.classList.add("pre");
    card.classList.remove("play");
    dropInfo(false);
    return;
  }
  if (cardShown) playIntro();
  else card.classList.remove("pre");
});

// ---- barra de informacoes ----
// Uma informacao por vez; a cada INFO_PAGE_MS vira para a proxima, na vertical,
// como a pagina de um livro. No treino e na classificacao: as tres parciais. Na
// pagina de disputas da tabela: os pedais. Ao aparecer (ou trocar de tipo), desce.
const INFO_PAGE_MS = 5000;
let infoMode = "";
let infoIdx = 0;
let infoItems = [];
let flipping = false;

// desce a barra (on) ou recolhe na hora
function dropInfo(on) {
  const info = document.getElementById("info");
  if (!on) {
    info.style.transition = "none";
    info.classList.remove("on");
    void info.offsetWidth;
    info.style.transition = "";
    return;
  }
  info.classList.add("on");
}

function showItems(page) {
  if (page.dataset.mode !== "items") {
    page.dataset.mode = "items";
    page.className = "info-page";
    page.innerHTML = '<span class="info-label sk"></span><span class="info-value sk"></span>';
  }
  const it = infoItems[infoIdx % infoItems.length];
  page.firstChild.textContent = it.label;
  page.lastChild.textContent = it.value;
}

setInterval(() => {
  if (infoMode !== "items" || infoItems.length < 2 || flipping || Date.now() < introUntil) return;
  const page = document.getElementById("infoPage");
  flipping = true;
  page.classList.add("flip-out");
  setTimeout(() => {
    infoIdx = (infoIdx + 1) % Math.max(1, infoItems.length);
    page.classList.remove("flip-out");
    if (infoItems.length) showItems(page);
    page.classList.add("flip-in");
    setTimeout(() => {
      page.classList.remove("flip-in");
      flipping = false;
    }, 240);
  }, 180);
}, INFO_PAGE_MS);

const lapsText = (n) => `${n} ${n === 1 ? "volta" : "voltas"}`;

// as informacoes do piloto, na ordem; as sem dado ficam de fora
function itemsFor(entry) {
  const out = [];
  const add = (label, value) => value != null && value !== "" && value !== "—" && out.push({ label, value: String(value) });
  if (showingStandings() && rltConfig && rltConfig.standingsRows && rltConfig.standingsRows.length) {
    const row = findStandingsRow(entry);
    if (!row) return out;
    // temporada com mais de uma classe: posicao, pontos e gap DENTRO da classe do piloto
    const multiClass = (rltConfig.classes || []).length > 1 && row.classUniqueName && row.classUniqueName !== "—";
    const posOf = (r) => (multiClass ? r.classPosition : r.position);
    const ptsRaw = (r) => Number(multiClass ? (r.classPointsRaw != null ? r.classPointsRaw : r.pointsRaw) : r.pointsRaw) || 0;
    const pos = posOf(row) != null && posOf(row) < 999 ? `P${posOf(row)}` : null;
    const cls = multiClass ? (rltConfig.classes || []).find((c) => c.uniqueName === row.classUniqueName) : null;
    add(multiClass ? `Campeonato ${(cls && cls.abbreviation) || row.className || ""}`.trim() : "Campeonato", pos);
    add("Pontos", multiClass ? (row.classPoints != null ? row.classPoints : row.points) : row.points);
    let gap = null;
    if (!multiClass && row.gapToLeader != null && String(row.gapToLeader).trim() !== "") gap = row.gapToLeader;
    else {
      const group = multiClass ? rltConfig.standingsRows.filter((r) => r.classUniqueName === row.classUniqueName) : rltConfig.standingsRows;
      const diff = ptsRaw(group.reduce((a, b) => (ptsRaw(a) >= ptsRaw(b) ? a : b))) - ptsRaw(row);
      gap = diff > 0 ? `-${diff}` : "Líder";
    }
    add("Gap para o líder", gap);
    return out;
  }
  add("Última volta", entry.lastLapMs > 0 ? formatTime(entry.lastLapMs) : null);
  add("Melhor volta", entry.fastestLapMs > 0 ? formatTime(entry.fastestLapMs) : null);
  const start = grouper.startPosition(entry, latestStandings);
  add("Largada", start != null ? `P${start}` : null);
  const top = topSpeed.get(entry.name);
  add("Velocidade máxima", top > 0 ? `${Math.round(top)} km/h` : null);
  const stint = entry.pit && entry.pit.stintLaps;
  add("Idade dos pneus", typeof stint === "number" ? lapsText(stint) : null);
  return out;
}

function renderInfo(entry) {
  const page = document.getElementById("infoPage");
  let mode = "items";
  const hasPedals = typeof entry.throttle === "number" && typeof entry.brake === "number";
  if (showPedals(entry) || (hasPedals && onDashcam() && !showingStandings())) mode = "inputs";
  else if (isTimedSession() && !showingStandings()) mode = "sectors"; // treino e classificacao
  else if (latestSessionState === 5 && !showingStandings() && hasVirtualEnergy(entry)) {
    // LMU na corrida: em disputa os pedais e a marcha; fora dela, a energia
    const pedals = typeof entry.throttle === "number" && typeof entry.brake === "number";
    mode = pedals && cardBattleNames.has(entry.name) ? "inputs" : "energy";
  }
  infoItems = mode === "items" ? itemsFor(entry) : [];
  if (mode === "items" && !infoItems.length) mode = "";
  if (mode !== infoMode) {
    // tipo novo: recolhe e desce de novo
    infoMode = mode;
    infoIdx = 0;
    flipping = false;
    page.dataset.mode = "";
    dropInfo(false);
  }
  if (!mode) return;
  if (mode === "inputs") renderPedals(page, entry);
  else if (mode === "energy") renderEnergy(page, entry);
  else if (mode === "sectors") renderSectors(page, entry);
  else if (!flipping) showItems(page);
  if (Date.now() >= introUntil) dropInfo(true);
}

// Nome do piloto sempre inteiro: a letra diminui ate caber
let fittedName = "";
function fitDriverName(text, withPhoto) {
  const key = `${text}|${withPhoto}`;
  if (key === fittedName) return;
  fittedName = key;
  const box = document.querySelector(".driver");
  document.getElementById("driverName").textContent = text;
  for (let px = 30; px >= 15; px--) {
    box.style.fontSize = `${px}px`;
    if (box.scrollWidth <= box.clientWidth) break;
  }
}

function loadOrHide(img, paths) {
  if (paths.length) logoLoader.load(img, paths);
  else logoLoader.hide(img);
}

// redesenho com o limite de FPS do painel (shared/framecap.js)
function render() {
  return LLGFrameCap.run(renderNow, []);
}

function renderNow() {
  const card = document.getElementById("card");
  const entry = findPlayer(latestStandings);
  if (!entry) {
    card.classList.add("hidden");
    cardShown = false;
    return;
  }
  card.classList.remove("hidden");
  if (!cardShown) {
    cardShown = true;
    playIntro();
  }

  // uma classe so: esquerda e faixa de cima em cinza, sem o nome da classe
  const classCount = new Set(latestStandings.map((e) => grouper.key(e, latestStandings))).size;
  const multi = classCount > 1;
  card.classList.toggle("single", !multi);
  const classBg = multi ? classColor(entry) : "#c1c1c1";
  card.style.setProperty("--class", classBg);
  card.style.setProperty("--class-text", LLGColors.readableOnColor(classBg));
  document.getElementById("className").textContent = multi ? classLabel(entry) || "" : "";

  // posicao: na classe com mais de uma; quem abandonou fica com DNF
  // (raceState do jogo: 4 desclassificado, 5 retirado, 6 DNF)
  const dnf = entry.raceState === 4 || entry.raceState === 5 || entry.raceState === 6;
  const pos = dnf ? "DNF" : String((multi ? classPosition(entry, latestStandings) : null) || entry.position || "—");
  const posEl = document.getElementById("posNum");
  posEl.textContent = pos;
  posEl.classList.toggle("long", pos.length > 2);

  // equipe: a faixa de baixo na cor dela (branca sem equipe)
  const team = realTeam(entry);
  const rgb = team && LLGColors.toRgb(team.color);
  const teamBg = rgb ? `rgb(${rgb.join(",")})` : "#ffffff";
  card.style.setProperty("--team", teamBg);
  card.style.setProperty("--team-text", LLGColors.readableOnColor(teamBg));
  const teamVariant = LLGColors.readableOnColor(teamBg) === "#ffffff" ? "light" : "dark";
  const teamLogos = (variant) => (team ? LLGDisplay.logoPaths(team.name, "", teamLogoOverrides, variant, "team").filter(Boolean) : []);
  const carName = LLGDisplay.carDisplayName(entry.carName);
  const carFile = LLGDisplay.carLogo(entry.carName) || null;
  const carLogos = carFile ? [`cars/${carFile}`] : [];

  fitDriverName(rltDisplayName(entry) || entry.name || "—", card.classList.contains("has-photo"));
  const num = rltRaceNumber(entry);
  document.getElementById("raceNum").textContent = num ? `#${num}` : "";
  if (multi) {
    // multiclasse: carro no centro, equipe embaixo (logo na esquerda, nome na faixa)
    loadOrHide(document.getElementById("row2Logo"), carLogos);
    document.getElementById("row2Text").textContent = carName;
    loadOrHide(document.getElementById("teamLogo"), teamLogos(teamVariant));
    document.getElementById("teamText").textContent = team ? team.full : "";
  } else {
    // uma classe: equipe no centro, carro embaixo (sem equipe: o carro no centro)
    loadOrHide(document.getElementById("row2Logo"), team ? teamLogos("light") : carLogos);
    document.getElementById("row2Text").textContent = team ? team.full : carName;
    logoLoader.hide(document.getElementById("teamLogo"));
    document.getElementById("teamText").textContent = team ? carName : "";
  }
  setPhoto(entry);
  renderInfo(entry);
}

// O servidor manda a "versao" dos arquivos da overlay ao conectar e de tempos
// em tempos. Se ela mudar (programa atualizado, arquivo editado), a pagina se
// recarrega sozinha, para o OBS nunca ficar rodando codigo antigo.
let overlayBuildId = null;
function checkBuildId(id) {
  if (!id) return;
  if (overlayBuildId === null) overlayBuildId = id;
  else if (id !== overlayBuildId) location.reload();
}

// sessao nova (estado ou pista): gasto de energia e disputas do zero
let cardSessionKey = null;
function sessionChanged(session) {
  const key = session ? `${session.state}|${session.trackLocation || ""}` : null;
  if (key === cardSessionKey) return false;
  cardSessionKey = key;
  return true;
}

function connect() {
  const socket = new WebSocket(WS_URL);
  socket.addEventListener("message", (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      LLGFrameCap.handle(msg); // limite de FPS do painel
      if (msg.type === "standings") {
        const payload = msg.data;
        const list = Array.isArray(payload) ? payload : payload && payload.standings;
        latestStandings = Array.isArray(list) ? list : [];
        LLGDisplay.applyGameClassNames(latestStandings, payload && payload.game);
        if (rltMatcher) rltMatcher.prime(latestStandings.map((e) => e.name));
        const session = Array.isArray(payload) ? null : payload && payload.session;
        if (session && session.state != null) {
          const st = Number(session.state);
          const next = Number.isNaN(st) ? null : st;
          if (next !== latestSessionState) {
            sectorTracker.reset(); // sessao nova: parciais e velocidades do zero
            topSpeed.clear();
          }
          latestSessionState = next;
        }
        latestGame = (payload && payload.game) || "";
        latestCamera = (session && session.camera) || null;
        if (session && Number(session.trackLength) > 0) latestTrackLength = Number(session.trackLength);
        if (sessionChanged(session)) {
          veLaps.clear();
          cardGaps.reset();
          cardBattles.reset();
        }
        noteEnergy(latestStandings);
        noteBattles(latestStandings);
        noteTopSpeeds(latestStandings);
        sectorTracker.update(latestStandings, (e) => grouper.key(e, latestStandings), Date.now());
        render();
      } else if (msg.type === "hello") {
        checkBuildId(msg.buildId);
      } else if (msg.type === "trackMap") {
        // onde comeca cada setor (metros) e o comprimento da pista: a barra do
        // setor enche com a distancia percorrida nele
        const m = msg.data;
        trackSectors = m && Array.isArray(m.sectors) && m.sectors.length === 2 && m.length > 0 ? { length: m.length, starts: [0, m.sectors[0], m.sectors[1]] } : null;
        render();
      } else if (msg.type === "rltConfig") {
        rltConfig = msg.data || null;
        if (!!!(rltConfig && rltConfig.standingsRows && rltConfig.standingsRows.length)) standingsView = false; // sem pontuacao: volta para a corrida
        rebuildRltMatcher();
        render();
      } else if (msg.type === "assetsConfig") {
        logoLoader.setConfig(msg.data || {});
        render();
      } else if (msg.type === "avatars") {
        avatarIndex = LLGAvatars.createIndex((msg.data && msg.data.files) || []);
        avatarVersion = (msg.data && msg.data.version) || "";
        render();
      } else if (msg.type === "overlayCommand") {
        const name = msg.name;
        if (name === "overlay.battleState") {
          // aviso da tabela: pagina de disputas ligada ou desligada
          const pl = msg.payload || {};
          battlePage = { active: !!pl.active, standings: typeof pl.standings === "boolean" ? pl.standings : null, at: Date.now() };
          if (battlePage.standings !== null) standingsView = battlePage.standings; // a copia daqui acompanha a tabela
          render();
        } else if (name === "overlay.setLogoMode") {
          logoPrefer = msg.payload && msg.payload.value === "car" ? "car" : "team";
          try {
            localStorage.setItem("logoPrefer", logoPrefer);
          } catch (_) {}
          render();
        } else if (name === "overlay.toggleStandings") {
          standingsView = !!(rltConfig && rltConfig.standingsRows && rltConfig.standingsRows.length) && !showingStandings();
          render();
        } else if (name === "overlay.setStandings") {
          standingsView = !!(msg.payload && msg.payload.value);
          render();
        } else if (name === "overlay.prevColumn" || name === "overlay.nextColumn") {
          if (showingStandings()) {
            if (name === "overlay.prevColumn") {
              standingsColumnIndex = (standingsColumnIndex - 1 + STANDINGS_COLUMN_MODES.length) % STANDINGS_COLUMN_MODES.length;
            } else {
              standingsColumnIndex = (standingsColumnIndex + 1) % STANDINGS_COLUMN_MODES.length;
            }
            render();
          }
        }
      }
    } catch (_) {}
  });
  // servidor reiniciando: tenta de novo logo, para a overlay voltar rapido
  socket.addEventListener("close", () => setTimeout(connect, 500));
}

connect();
