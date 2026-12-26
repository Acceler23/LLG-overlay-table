// overlay/session-clock.js
// Relogio da sessao (para o OBS): o tempo que falta ou as voltas do lider
// (completadas/total). Embaixo, um painel amarelo desce com a bandeira:
//   amarela local   o setor ("SETOR 2", "SETORES 1 E 3")
//   FCY / SC        "FCY" / "SAFETY CAR" (tem prioridade)
// Ultima volta: o bloco continua branco, com "ULTIMA VOLTA". Fim da sessao
// (lider recebeu a bandeirada, ou o tempo do treino/classificacao acabou):
// o bloco fica quadriculado, sem texto.
// De onde vem a amarela local: no LMU, a bandeira por setor do jogo
// (session.sectorFlags, 1 = amarela; a mesma ordem que o servidor usa em
// incidents.js); no AMS2, o setor dos carros que estao recebendo a amarela
// (entry.flagColour 6/7); nos outros, o setor de quem causou (entry.causedYellow).
// Dados da sessao e dos carros: shared/livefeed.js.

const BASE_WIDTH = 260; // largura do desenho em px (session-clock.css)
const LMU_SECTOR_YELLOW = 1;
const CAR_YELLOW_FLAGS = new Set([6, 7]); // flagColour por carro (AMS2): amarela, amarela dupla
const YELLOW_ON_MS = 1000; // a amarela precisa durar isso para o painel descer (evita piscar)
const YELLOW_OFF_MS = 3000; // e o painel so sobe depois de ela sumir por isso
const VALUE_PX_MAX = 30;
const SIDE_PAD = 48; // padding dos lados do bloco (session-clock.css)
const VALUE_PX_MIN = 13;
const FLAG_PX_MAX = 18;
const FLAG_PX_MIN = 11;

const feed = LLGLiveFeed.create({ onChange: () => render(), onCommand: () => {} });

const el = (id) => document.getElementById(id);
const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---- o que o bloco mostra ----
function mainState() {
  const s = feed.session();
  const all = feed.allStandings();
  if (!s || !all.length) return null;
  const st = Number(s.state);
  const cars = feed.cars();
  const leader = cars[0] || null;
  const label = feed.sessionName(st);
  const remaining = typeof s.timeRemainingSec === "number" ? s.timeRemainingSec : null;
  const laps = Number(s.lapsInEvent) || 0;
  const lapsOf = (e) => Math.max(0, Math.min(laps, Number(e && e.lapsCompleted) || 0));

  if (st === 5) {
    if (leader && leader.raceState === 3) return { chequered: true, label };
    if (laps > 0) {
      const done = lapsOf(leader);
      const onLast = leader && (Number(leader.currentLap) || done + 1) >= laps && done < laps;
      return onLast ? { label, text: "ÚLTIMA VOLTA" } : { label, text: `${done}/${laps}` };
    }
    // corrida por tempo com o relogio zerado: as voltas que o lider ainda faz (servidor)
    if (s.lapsLeft != null) return { label, text: s.lapsLeft <= 1 ? "ÚLTIMA VOLTA" : `+${s.lapsLeft} VOLTAS` };
    return { label, text: LLGLiveFeed.clock(remaining) };
  }
  if (st === 4) return { label, text: laps > 0 ? `0/${laps}` : LLGLiveFeed.clock(remaining) };
  // treino, classificacao: acabou o tempo (e alguem ja andou) = bandeirada
  const someoneRan = all.some((e) => (Number(e.lapsCompleted) || 0) > 0);
  if (remaining != null && remaining <= 0 && someoneRan) return { chequered: true, label };
  return { label, text: LLGLiveFeed.clock(remaining) };
}

// ---- bandeira: FCY / SC ou os setores com amarela local ----
function rawYellowSectors() {
  const s = feed.session() || {};
  const set = new Set();
  if (Array.isArray(s.sectorFlags)) s.sectorFlags.forEach((v, i) => v === LMU_SECTOR_YELLOW && i < 3 && set.add(i));
  feed.allStandings().forEach((e) => {
    if (!e || typeof e.currentSector !== "number" || e.currentSector < 0 || e.currentSector > 2) return;
    // AMS2: o jogo mostra a amarela (6) / amarela dupla (7) aos carros que se
    // aproximam do incidente; o setor deles e o setor da amarela
    const shown = CAR_YELLOW_FLAGS.has(Number(e.flagColour)) && (e.pitMode || 0) === 0;
    if (shown || e.causedYellow) set.add(e.currentSector);
  });
  return [...set].sort((a, b) => a - b);
}

function sectorsText(list) {
  const n = list.map((i) => String(i + 1));
  if (n.length === 1) return `SETOR ${n[0]}`;
  return `SETORES ${n.slice(0, -1).join(", ")} E ${n[n.length - 1]}`;
}

// a amarela local com espera para entrar e para sair (o jogo pisca o estado)
let yellowShown = ""; // setores na tela ("0,2"), vazio = sem painel
let yellowCand = "";
let yellowCandSince = 0;
let yellowClearSince = 0;
function yellowNow(now) {
  const list = rawYellowSectors();
  const key = list.join(",");
  if (key) {
    yellowClearSince = 0;
    if (key !== yellowCand) {
      yellowCand = key;
      yellowCandSince = now;
    }
    if (key !== yellowShown && now - yellowCandSince >= YELLOW_ON_MS) yellowShown = key;
  } else {
    yellowCand = "";
    if (yellowShown) {
      if (!yellowClearSince) yellowClearSince = now;
      if (now - yellowClearSince >= YELLOW_OFF_MS) yellowShown = "";
    }
  }
  return yellowShown ? sectorsText(yellowShown.split(",").map(Number)) : "";
}

function flagText(now) {
  const s = feed.session() || {};
  const local = yellowNow(now); // sempre, para a espera nao recomecar ao fim do FCY
  if (Number(s.state) === 5 && s.fcy) return "FCY";
  if (Number(s.state) === 5 && (s.scOut || s.scCall || s.scIn)) return "SAFETY CAR";
  return local;
}

// ---- desenho ----
// texto do relogio: digitos em caixas de largura fixa (so no formato de relogio)
function setValue(text) {
  const v = el("scValue");
  if (v.dataset.raw === text) return;
  v.dataset.raw = text;
  if (/^\d{1,2}(:\d{2})+$/.test(text)) {
    v.innerHTML = escHtml(text)
      .replace(/[0-9]/g, (d) => `<span class="dg">${d}</span>`)
      .replace(/:/g, '<span class="cl">:</span>');
  } else v.textContent = text;
  fit(v, el("scMain").clientWidth - SIDE_PAD, VALUE_PX_MAX, VALUE_PX_MIN);
}

function fit(node, room, max, min) {
  let px = max;
  node.style.fontSize = `${px}px`;
  while (px > min && node.scrollWidth > room) {
    px -= 1;
    node.style.fontSize = `${px}px`;
  }
}

let flagShownText = "";
let flipTimer = null;
function setFlag(text) {
  const panel = el("scFlag");
  const page = el("scFlagPage");
  const label = el("scFlagText");
  const room = () => page.clientWidth - 30;
  if (text === flagShownText) return;
  const was = flagShownText;
  flagShownText = text;
  clearTimeout(flipTimer);
  page.classList.remove("flip-out", "flip-in");
  if (!text) {
    panel.classList.remove("on"); // sobe; o texto fica ate sumir
    return;
  }
  if (!was) {
    // painel descendo: texto ja no lugar
    label.textContent = text;
    fit(label, room(), FLAG_PX_MAX, FLAG_PX_MIN);
    panel.classList.add("on");
    return;
  }
  // texto novo com o painel na tela: vira como a pagina de um livro
  page.classList.add("flip-out");
  flipTimer = setTimeout(() => {
    page.classList.remove("flip-out");
    label.textContent = flagShownText;
    fit(label, room(), FLAG_PX_MAX, FLAG_PX_MIN);
    page.classList.add("flip-in");
    flipTimer = setTimeout(() => page.classList.remove("flip-in"), 240);
  }, 180);
}

function render() {
  return LLGFrameCap.run(renderNow, []);
}

function renderNow() {
  const state = mainState();
  document.body.classList.toggle("no-session", !state);
  if (!state) {
    setFlag("");
    return;
  }
  el("scMain").classList.toggle("chequered", !!state.chequered);
  if (!state.chequered) setValue(state.text || "");
  setFlag(state.chequered ? "" : flagText(Date.now()));
}

// escala: desenho de BASE_WIDTH px, a fonte do OBS pode ter outro tamanho
function applyZoom() {
  document.documentElement.style.zoom = String(Math.max(0.3, window.innerWidth / BASE_WIDTH));
}
window.addEventListener("resize", applyZoom);
applyZoom();

feed.connect();
// o painel sobe sozinho depois da espera, mesmo sem dado novo chegando
setInterval(render, 500);
