// server/lmuDirector.js
// Camera automatica do Le Mans Ultimate, pela API local do jogo (a mesma que o
// painel de transmissao do proprio LMU usa):
//   PUT /rest/watch/focus/{slot}                       carro em foco
//   PUT /rest/watch/focus/{tipo}/{grupo}/{avancar}     camera pelo NUMERO (3 swingman,
//                                                      4 pista); o nome (SCV_...) o jogo aceita e ignora
//   POST /rest/replay/CameraController/setCameraByName/Dashcam   onboard do painel (qualquer carro)
// Conferido no jogo (getCameraInfo depois de cada comando).
// Dois modos, um de cada vez (ligar um desliga o outro), sempre desligados ao
// abrir o app:
//
// Transmissao, na largada: na formacao e na contagem, o lider geral; depois
// da bandeira verde, quando ele cruza a linha, os lideres das outras classes
// (na ordem da corrida), cada um ate cruzar a linha. So quando a largada foi
// vista (mGamePhase antes do verde nesta sessao); depois, as disputas.
//
// Transmissao, na corrida: procura as disputas, carros seguidos da mesma
// classe com o menor intervalo, com prioridade para o topo, e fica nelas.
//   - fica pelo menos holdSec (5 a 10 s) numa disputa antes de ir para outra;
//   - intervalo abaixo de 1,5 s: camera de pista (trackside);
//   - acima de 2 s e sendo a unica disputa: onboard (dashcam) de quem persegue;
//   - um dos dois parou na amarela: vai para o carro parado;
//   - batida forte (forca >= 1500, a mesma escala da tela da direcao): corta
//     para o carro na hora; uma mais forte no meio corta de novo;
//   - chegada: com o lider na ultima volta (por voltas, ou por tempo quando o
//     relogio zera antes de ele fechar a volta), a 200 m da linha vai para ele;
//     depois da bandeirada, segue quem chega em seguida (o mais perto da
//     linha), a nao ser que haja disputa abaixo de 0,6 s.
// Com FCY ou safety car fica onde esta (a fila toda fica "em disputa").
//
// Transmissao, na classificacao: alterna entre quem esta melhorando o tempo
// de setor (a parcial que acabou de fechar e a melhor do piloto), e corta para
// qualquer batida ou carro parado. Nos ultimos 2 minutos: os lideres de cada
// classe que estiverem na pista; com todos eles no box, quem esta fechando
// volta, um atras do outro (o proximo a cruzar a linha; volta de saida do box
// nao conta).
//
// Direcao de prova (qualquer sessao): camera swingman, sempre no carro que
// causou a amarela (entry.causedYellow) ou, sem amarela, no mais lento na pista.
//
// Tipo de camera (pista, onboard, swingman): opcional, desligado por padrao
// (lmuDirectorCameras); sem ele, so o carro em foco muda.
//
// Cuidado com o jogo de quem usa: com o proprio carro na pista (ou andando),
// nada e mandado, para nao tirar a camera de quem esta dirigindo. Replay
// aberto tambem: a camera e de quem esta vendo o replay.

const { createGapTracker } = require("../overlay/shared/gaps");

const PORT = process.env.LMU_API_PORT || 6397;
const BASE = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = 2000;
const DECIDE_MS = 500; // decide no maximo duas vezes por segundo
const REPLAY_POLL_MS = 2000;
const OWN_CAR_MAX_KMH = 5;
const RACE = 5;
const QUALI = 3;

const HOLD_DEFAULT_S = 8;
const HOLD_MIN_S = 5;
const HOLD_MAX_S = 10;
const BATTLE_MAX_S = 3; // ate isso e disputa; sem nenhuma, a camera fica onde esta
const TRACKSIDE_BELOW_S = 1.5;
const ONBOARD_ABOVE_S = 2;
const TOP_WEIGHT_S = 0.1; // cada posicao abaixo "custa" 0,1 s de intervalo
const SWITCH_MARGIN_S = 0.2; // a outra disputa precisa ser melhor por isso para trocar
const CAMERA_MIN_MS = 4000; // camera nao troca mais rapido que isso no mesmo par
const STOPPED_HOLD_MS = 5000; // carro parado voltou a andar: fica mais isso nele

const STRONG_IMPACT = 1500; // control-panel/direcao.js: "forte"
const IMPACT_FRESH_S = 3; // so batida que acabou de acontecer (tempo da sessao)
const IMPACT_KEEP_MS = 3000; // batida vista fica esperando a proxima decisao por isso
const CRASH_HOLD_MS = 15000; // fica no carro da batida pelo menos isso (o contato e o que vem depois)
const LIGHT_CRASH_HOLD_MS = 8000; // batida leve (abaixo de 500, so na classificacao)
const MEDIUM_IMPACT = 500; // control-panel/direcao.js: "media"
const CRASH_SLOW_KMH = 100; // abaixo disso o carro ainda esta se recuperando da batida
const CRASH_RECOVER_MS = 5000; // e precisa ficar acima disso por esse tempo para a camera sair

const FINISH_DIST_M = 200; // lider na ultima volta a isso da linha: vai para ele
const FINISH_BATTLE_S = 0.6; // depois da bandeirada, so disputa abaixo disso tira a camera da chegada
const FINISH_LINGER_MS = 3000; // fica no carro mais isso depois de ele cruzar a linha

const GREEN_PHASE = 5; // mGamePhase do LMU
const CROSS_EDGE = 0.2; // passou de mais de 80% da volta para menos de 20%: cruzou a linha
const START_TARGET_MAX_MS = 90000; // lider de classe que nao cruza nisso: pula para o proximo
const QUALI_END_S = 120; // ultimos 2 minutos da classificacao: lideres das classes
const IMPROVE_KEEP_MS = 45000; // "melhorando" vale ate a proxima parcial (ou isso)

const SLOW_KMH = 60; // direcao de prova: "muito lento" na pista
const RC_HOLD_MS = 5000; // direcao de prova: tempo minimo em cada carro
const RC_CLEAR_MS = 3000; // o carro voltou a andar: espera isso antes de ir para outro

const CAMERAS = {
  trackside: "trackside",
  onboard: "dashcam",
  swingman: "swingman",
};
// comando de cada camera e como reconhecer que o jogo esta nela (session.camera, server/lmuFocus.js)
const CAMERA_COMMANDS = {
  trackside: { method: "PUT", path: "/rest/watch/focus/4/0/false", is: (c) => /^Trackside/i.test(c.group) },
  swingman: { method: "PUT", path: "/rest/watch/focus/3/0/false", is: (c) => c.view === "Swingman" },
  dashcam: { method: "POST", path: "/rest/replay/CameraController/setCameraByName/Dashcam", is: (c) => c.view === "Dashcam" },
};
const FOCUS_RESEND_MS = 3000; // o jogo esta noutro carro (trocado na mao ou pelo jogo): manda de novo
const HISTORY_MAX = 20; // ultimas decisoes (painel e diagnostico)
const CAMERA_RESEND_MS = 3000; // o jogo nao esta na camera pedida (alguem trocou): manda de novo depois disso
const MODES = ["off", "broadcast", "raceControl"];

const speedKmh = (e) => (typeof e.speedKmh === "number" ? e.speedKmh : typeof e.speedMs === "number" ? e.speedMs * 3.6 : null);
const finished = (e) => e.raceState === 3;
const outOfRace = (e) => finished(e) || e.raceState === 4 || e.raceState === 5 || e.raceState === 6 || e.inRace === false;
const inPit = (e) => (e.pitMode || 0) > 0 || (e.pit && (e.pit.phase === "in" || e.pit.phase === "out"));
const onTrack = (e) => e && e.name && Number.isInteger(e.slot) && !outOfRace(e) && !inPit(e);
const pairKey = (behind, ahead) => `${ahead.name}\u0000${behind.name}`;
const byPosition = (a, b) => (a.position || 999) - (b.position || 999);
const lapOf = (e) => (Number(e.currentLap) > 0 ? Number(e.currentLap) : (Number(e.lapsCompleted) || 0) + 1);
const secText = (s) => `${s.toFixed(1).replace(".", ",")} s`;

// Disputas da corrida: pares seguidos da mesma classe, na pista, com o
// intervalo de quem persegue. score: menor = melhor (intervalo + peso da posicao).
function findBattles(standings, gapOf) {
  const byClass = new Map();
  (standings || [])
    .filter(onTrack)
    .sort(byPosition)
    .forEach((e) => {
      const c = e.carClass || "";
      if (!byClass.has(c)) byClass.set(c, []);
      byClass.get(c).push(e);
    });
  const pairs = [];
  byClass.forEach((list) => {
    for (let i = 1; i < list.length; i++) {
      const ahead = list[i - 1];
      const behind = list[i];
      const gap = gapOf(behind, ahead);
      if (typeof gap !== "number" || !(gap >= 0)) continue;
      pairs.push({ key: pairKey(behind, ahead), ahead, behind, gap, score: gap + TOP_WEIGHT_S * ((ahead.position || 1) - 1) });
    }
  });
  pairs.sort((a, b) => a.score - b.score);
  // so ate 3 s e disputa; sem nenhuma, a camera fica onde esta
  return pairs.filter((p) => p.gap <= BATTLE_MAX_S);
}

// Carros para a direcao de prova: quem causou a amarela primeiro, depois o mais lento.
function findSlowCars(standings) {
  return (standings || [])
    .filter((e) => onTrack(e) && (e.causedYellow || (speedKmh(e) != null && speedKmh(e) < SLOW_KMH)))
    .sort((a, b) => (b.causedYellow ? 1 : 0) - (a.causedYellow ? 1 : 0) || speedKmh(a) - speedKmh(b));
}

// metros ate a linha de chegada (null sem a posicao na volta)
function distToLine(e, trackLength) {
  const d = Number(e.lapDistance);
  if (!(trackLength > 0) || !Number.isFinite(d)) return null;
  return Math.max(0, trackLength - d);
}

// Segundos ate a linha pelo RITMO de volta do carro (comprimento / tempo de
// volta), nao pela velocidade de agora: um carro numa curva lenta do S2 nao pode
// parecer mais longe que um em reta no S1 (que ainda tem quase a volta toda).
const DEFAULT_PACE_MS = 50; // sem volta medida ainda: 180 km/h de media
function timeToLine(e, trackLength) {
  const d = distToLine(e, trackLength);
  if (d == null) return null;
  const lapMs = Number(e.lastLapMs) > 0 ? Number(e.lastLapMs) : Number(e.fastestLapMs) > 0 ? Number(e.fastestLapMs) : 0;
  const pace = lapMs > 0 ? trackLength / (lapMs / 1000) : DEFAULT_PACE_MS;
  return d / pace;
}

// O lider esta na ultima volta? Por voltas: a volta atual e a ultima. Por
// tempo: o relogio ja zerou, ou vai zerar antes de ele chegar na linha (a
// corrida acaba na primeira passagem depois do zero), pelo ritmo da volta.
function onLastLap(session, leader) {
  const laps = Number(session.lapsInEvent) || 0;
  if (laps > 0) return (Number(leader.currentLap) || (Number(leader.lapsCompleted) || 0) + 1) >= laps;
  const remaining = Number(session.timeRemainingSec);
  if (!Number.isFinite(remaining)) return false;
  if (remaining <= 0) return true;
  const len = Number(session.trackLength) || 0;
  const lapMs = Number(leader.lastLapMs) > 0 ? Number(leader.lastLapMs) : Number(leader.fastestLapMs);
  const dist = distToLine(leader, len);
  if (!(lapMs > 0) || dist == null) return false;
  return remaining < (dist / len) * (lapMs / 1000);
}

function createLmuDirector(opts = {}) {
  const request = opts.fetch || fetch;
  const now = opts.now || Date.now;
  const settings = opts.settings || null;
  const onChange = opts.onChange || (() => {});
  const gaps = createGapTracker();
  let mode = "off";
  let holdSec = HOLD_DEFAULT_S;
  let cameras = !!(settings && settings.get("lmuDirectorCameras"));
  if (settings) {
    const h = Number(settings.get("lmuDirectorHoldSec"));
    if (Number.isFinite(h)) holdSec = Math.max(HOLD_MIN_S, Math.min(HOLD_MAX_S, h));
  }

  let sessionKey = null;
  let lastDecide = 0;
  let busy = false;
  let replayActive = false;
  let replayCheckedAt = 0;
  let blocked = ""; // por que nao esta mandando nada agora
  let lastError = "";
  // o que foi mandado ao jogo
  let sentSlot = null;
  let sentCamera = null;
  let cameraAt = 0;
  let focusAt = 0;
  let history = []; // { at, name, reason }
  // lido a cada dado (nao so quando decide)
  let impactsSeen = null; // nome -> lastImpactEt ja visto (null: primeira leitura)
  let impacts = []; // batidas novas: { name, slot, mag, at }
  let yellowSeen = new Set(); // quem estava parado na amarela na ultima leitura
  let sectors = new Map(); // nome -> { s: [3], best: [3], improving, sector, at }
  let pitLap = new Map(); // nome -> volta em que esteve no box (volta de saida)
  let lastDist = new Map(); // nome -> lapDistance da leitura anterior
  let crossedAt = new Map(); // nome -> quando cruzou a linha (depois da verde)
  let start = null; // largada: { greenAt, queue: [nomes], idx, since, doneAt, over }
  // transmissao
  let target = null; // corrida: disputa { key, behind, ahead, since, camera }
  let stopped = null; // { name, slot, lastSlowAt }
  let crash = null; // { name, slot, mag, since, lastSlowAt, label }
  let finishing = false; // corrida: chegada comecou
  let finTarget = null; // { kind: leader|battle|arrival, name, slot, since, doneAt, reason }
  let qTarget = null; // classificacao: { kind, name, since }
  const lastShown = new Map(); // classificacao: nome -> quando saiu da tela (alternar)
  // direcao de prova
  let rcTarget = null; // { name, slot, since, okSince }
  let current = { name: "", reason: "", camera: "" };

  function resetState() {
    gaps.reset();
    impactsSeen = null;
    impacts = [];
    yellowSeen = new Set();
    sectors = new Map();
    pitLap = new Map();
    lastDist = new Map();
    crossedAt = new Map();
    start = null;
    lastShown.clear();
    clearTargets();
    sentSlot = null;
    sentCamera = null;
    cameraAt = 0;
  }

  function clearTargets() {
    target = null;
    stopped = null;
    crash = null;
    finishing = false;
    finTarget = null;
    qTarget = null;
    rcTarget = null;
    current = { name: "", reason: "", camera: "" };
  }

  const status = () => ({ ok: true, mode, holdSec, cameras, holdMin: HOLD_MIN_S, holdMax: HOLD_MAX_S, blocked, lastError, current, replayActive, history });

  function setMode(value, hold, cams) {
    const m = MODES.includes(value) ? value : "off";
    if (cams != null && !!cams !== cameras) {
      cameras = !!cams;
      if (settings) settings.set("lmuDirectorCameras", cameras || null);
      sentCamera = null;
    }
    if (hold != null && Number.isFinite(Number(hold))) {
      holdSec = Math.max(HOLD_MIN_S, Math.min(HOLD_MAX_S, Math.round(Number(hold))));
      if (settings) settings.set("lmuDirectorHoldSec", holdSec);
    }
    if (m !== mode) {
      mode = m;
      const wasFinishing = finishing;
      clearTargets();
      finishing = wasFinishing; // a chegada continua valendo
      sentSlot = null; // ao ligar, manda camera e foco de novo
      sentCamera = null;
      blocked = "";
      lastError = "";
      onChange();
    }
    return status();
  }

  async function put(path, method = "PUT") {
    const res = await request(`${BASE}${path}`, { method, body: "", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`O jogo respondeu HTTP ${res.status}`);
  }

  async function checkReplay() {
    if (now() - replayCheckedAt < REPLAY_POLL_MS) return;
    replayCheckedAt = now();
    try {
      const res = await request(`${BASE}/rest/replay/isActive`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) replayActive = (await res.text()).trim() === "true";
    } catch (_) {
      // sem resposta: fica o ultimo valor
    }
  }

  // camera primeiro, depois o carro (como o painel do proprio LMU). actual: a camera
  // que o jogo diz estar usando; outra que a pedida (trocada na mao): manda de novo
  // actualSlot: o carro em foco segundo o jogo (server/lmuFocus.js)
  async function send(slot, camera, actual, actualSlot) {
    const cmd = camera && CAMERA_COMMANDS[camera];
    const wrong = cmd && actual && !cmd.is(actual) && now() - cameraAt >= CAMERA_RESEND_MS;
    if (cmd && (camera !== sentCamera || wrong)) {
      await put(cmd.path, cmd.method);
      sentCamera = camera;
      cameraAt = now();
      sentSlot = null; // trocar a camera pode mudar o carro: manda o foco de novo
    }
    const wrongCar = slot != null && actualSlot != null && actualSlot !== slot && now() - focusAt >= FOCUS_RESEND_MS;
    if (slot != null && (slot !== sentSlot || wrongCar)) {
      await put(`/rest/watch/focus/${slot}`);
      sentSlot = slot;
      focusAt = now();
    }
  }

  // ---- leituras de cada dado ----
  // batidas novas (mLastImpactET mudou) e quem acabou de parar na amarela
  function trackImpacts(payload, t) {
    const et = Number(payload.session.eventTime);
    const seen = impactsSeen || new Map();
    const yellowNow = new Set();
    (payload.standings || []).forEach((e) => {
      if (!e || !e.name) return;
      if (e.causedYellow && onTrack(e)) {
        yellowNow.add(e.name);
        if (impactsSeen && !yellowSeen.has(e.name)) impacts.push({ name: e.name, slot: e.slot, mag: 0, at: t, stop: true });
      }
      if (!(e.lastImpactEt > 0) || seen.get(e.name) === e.lastImpactEt) return;
      seen.set(e.name, e.lastImpactEt);
      if (!impactsSeen) return; // primeira leitura: o que ja tinha nao conta
      const recent = !Number.isFinite(et) || et - e.lastImpactEt <= IMPACT_FRESH_S;
      if (recent && Number.isInteger(e.slot) && !outOfRace(e)) impacts.push({ name: e.name, slot: e.slot, mag: Number(e.lastImpactMag) || 0, at: t });
    });
    impactsSeen = seen;
    yellowSeen = yellowNow;
    impacts = impacts.filter((i) => t - i.at <= IMPACT_KEEP_MS);
  }

  // parcial que acabou de fechar: e a melhor do piloto? (a melhor de antes dela)
  function trackSectors(payload, t) {
    (payload.standings || []).forEach((e) => {
      if (!e || !e.name) return;
      if (inPit(e)) pitLap.set(e.name, lapOf(e)); // volta de saida do box
      const vals = [e.sector1Ms, e.sector2Ms, e.sector3Ms].map((v) => (Number(v) > 0 ? Number(v) : 0));
      const bests = [e.bestSector1Ms, e.bestSector2Ms, e.bestSector3Ms].map((v) => (Number(v) > 0 ? Number(v) : 0));
      let st = sectors.get(e.name);
      if (!st) {
        sectors.set(e.name, { s: vals, best: bests, improving: false, sector: null, at: 0 });
        return;
      }
      vals.forEach((v, i) => {
        if (!v || v === st.s[i]) return;
        const prev = st.best[i];
        st.improving = prev > 0 && v <= prev && !e.lapInvalidated;
        st.sector = i;
        st.at = t;
        st.best[i] = prev > 0 ? Math.min(prev, v) : v;
      });
      bests.forEach((b, i) => {
        if (b > 0 && !(st.best[i] > 0 && st.best[i] <= b)) st.best[i] = b;
      });
      st.s = vals;
      if (inPit(e) || e.lapInvalidated || (st.improving && t - st.at > IMPROVE_KEEP_MS)) st.improving = false;
    });
  }

  // largada: ve a formacao/contagem e marca quem cruza a linha depois da verde
  function trackStart(payload, t) {
    const session = payload.session;
    const race = Number(session.state) === RACE || Number(session.state) === 4;
    const phase = session.gamePhase;
    if (!race || typeof phase !== "number") return;
    if (phase < GREEN_PHASE && !start) start = { greenAt: 0, queue: null, idx: 0, since: 0, doneAt: 0, over: false };
    const len = Number(session.trackLength) || 0;
    if (start && !start.greenAt && phase >= GREEN_PHASE) {
      start.greenAt = t;
      // verde com o carro logo depois da linha (largada parada a frente dela, ou a verde veio
      // depois de ele cruzar): conta como cruzado agora
      (payload.standings || []).forEach((e) => {
        const d = e && Number(e.lapDistance);
        if (e && e.name && len > 0 && Number.isFinite(d) && d < len * CROSS_EDGE) crossedAt.set(e.name, t);
      });
    }
    (payload.standings || []).forEach((e) => {
      if (!e || !e.name || !(len > 0)) return;
      const d = Number(e.lapDistance);
      if (!Number.isFinite(d)) return;
      const prev = lastDist.get(e.name);
      lastDist.set(e.name, d);
      if (start && start.greenAt && prev != null && prev > len * (1 - CROSS_EDGE) && d < len * CROSS_EDGE && !crossedAt.has(e.name)) crossedAt.set(e.name, t);
    });
  }

  // na largada: lider geral, depois os lideres das outras classes cruzando a linha
  function startDecision(standings, byName, t) {
    if (!start || start.over) return null;
    const sorted = standings.filter((e) => e && e.name && !(e.raceState === 4 || e.raceState === 6)).sort(byPosition);
    if (!sorted.length) return null;
    const focus = (e, reason) => ({ slot: e.slot, camera: CAMERAS.trackside, name: e.name, reason });
    if (!start.greenAt) return focus(sorted[0], "líder na largada");
    if (!start.queue) {
      // ordem: o lider geral e o lider de cada outra classe, como estao na corrida
      const seen = new Set();
      start.queue = [];
      sorted.forEach((e) => {
        const c = e.carClass || "";
        if (seen.has(c)) return;
        seen.add(c);
        start.queue.push(e.name);
      });
      start.idx = 0;
      start.since = t;
      start.doneAt = 0;
    }
    while (start.idx < start.queue.length) {
      const e = byName.get(start.queue[start.idx]);
      const crossed = e && crossedAt.has(e.name);
      if (e && crossed && !start.doneAt) start.doneAt = Math.max(crossedAt.get(e.name), start.since);
      const lingering = start.doneAt && t - start.doneAt < FINISH_LINGER_MS;
      const stuck = !e || outOfRace(e) || (!crossed && t - start.since > START_TARGET_MAX_MS);
      if (!stuck && (lingering || !crossed)) {
        const first = start.idx === 0;
        return focus(e, first ? (crossed ? "líder cruzou a linha na largada" : "líder na largada") : `líder da ${e.carClass || "classe"} na largada`);
      }
      start.idx++;
      start.since = t;
      start.doneAt = 0;
    }
    start.over = true;
    return null;
  }

  // batida nova (minMag: forca minima) vira o foco; uma mais forte no meio troca
  function crashDecision(standings, byName, t, minMag) {
    const all = impacts;
    impacts = [];
    const fresh = all.filter((i) => (i.stop ? minMag <= 0 : i.mag >= minMag)).sort((a, b) => b.mag - a.mag);
    // nova batida do mesmo carro (o resultado do contato), de qualquer forca: recomeca o tempo nele
    const again = crash && all.find((i) => i.name === crash.name && !i.stop);
    if (again) {
      crash.since = t;
      crash.lastSlowAt = t;
      crash.mag = Math.max(crash.mag, again.mag);
    }
    if (fresh[0] && (!crash || fresh[0].mag > crash.mag)) {
      const f = fresh[0];
      const label = f.stop ? "parou na pista" : f.mag >= STRONG_IMPACT ? `batida forte (${Math.round(f.mag).toLocaleString("pt-BR")})` : "batida";
      crash = { name: f.name, slot: f.slot, mag: f.mag, since: t, lastSlowAt: t, label };
      stopped = null;
    }
    if (!crash) return null;
    const e = byName.get(crash.name);
    const v = e ? speedKmh(e) : null;
    if (e && v != null && v < CRASH_SLOW_KMH && !inPit(e)) crash.lastSlowAt = t;
    const hold = crash.mag >= MEDIUM_IMPACT ? CRASH_HOLD_MS : LIGHT_CRASH_HOLD_MS;
    const done = !e || inPit(e) || outOfRace(e) || (t - crash.since >= hold && t - crash.lastSlowAt > CRASH_RECOVER_MS);
    if (done) {
      crash = null;
      return null;
    }
    return { slot: crash.slot, camera: CAMERAS.trackside, name: crash.name, reason: crash.label };
  }

  // ---- transmissao: corrida ----
  function finishDecision(session, standings, byName, gapOf, t) {
    const len = Number(session.trackLength) || 0;
    const leader = standings.filter((e) => e && e.name && !(e.raceState === 4 || e.raceState === 6)).sort(byPosition)[0];
    if (!finishing && leader) {
      if (finished(leader)) finishing = true;
      else if (onTrack(leader) && onLastLap(session, leader)) {
        const d = distToLine(leader, len);
        if (d != null && d <= FINISH_DIST_M) {
          finishing = true;
          finTarget = { kind: "leader", name: leader.name, slot: leader.slot, since: t, doneAt: 0, reason: "líder chegando na bandeirada" };
        }
      }
    }
    if (!finishing) return null;

    // carro em foco cruzou a linha: fica um pouco nele
    if (finTarget) {
      const e = byName.get(finTarget.name);
      if (e && finished(e) && !finTarget.doneAt) finTarget.doneAt = t;
      const lingering = finTarget.doneAt && t - finTarget.doneAt < FINISH_LINGER_MS;
      const gone = !e || (finTarget.doneAt && !lingering) || (!finished(e) && !onTrack(e));
      if (gone) finTarget = null;
      else if (lingering || finTarget.kind === "leader") return focusOf(finTarget, finTarget.doneAt ? "recebeu a bandeirada" : finTarget.reason);
    }
    return { finishing: true };
  }

  const focusOf = (ft, reason) => ({ slot: ft.slot, camera: CAMERAS.trackside, name: ft.name, reason });

  // depois da bandeirada do lider: disputa abaixo de 0,6 s, senao quem chega em seguida
  function arrivalDecision(session, standings, byName, gapOf, t) {
    const len = Number(session.trackLength) || 0;
    const close = findBattles(standings, gapOf).filter((b) => b.gap < FINISH_BATTLE_S);
    if (close.length) {
      const cur = finTarget && finTarget.kind === "battle" ? close.find((b) => b.key === finTarget.key) : null;
      const held = finTarget && finTarget.kind === "battle" && t - finTarget.since < holdSec * 1000;
      const pick = cur || (held ? null : close[0]);
      if (pick && (!cur || pick !== cur)) {
        finTarget = { kind: "battle", key: pick.key, name: pick.behind.name, slot: pick.behind.slot, since: t, doneAt: 0 };
      }
      if (pick) return focusOf(finTarget, `disputa na chegada com ${pick.ahead.name} (${secText(pick.gap)})`);
    }
    if (finTarget && finTarget.kind === "battle") {
      const e = byName.get(finTarget.name);
      if (e && onTrack(e) && t - finTarget.since < holdSec * 1000) return focusOf(finTarget, "disputa na chegada");
      finTarget = null;
    }
    if (finTarget && finTarget.kind === "arrival") {
      const e = byName.get(finTarget.name);
      if (e && onTrack(e)) return focusOf(finTarget, "chegando na bandeirada");
      finTarget = null;
    }
    // o mais perto da linha (pelo tempo ate ela) e o proximo a receber a bandeirada
    const next = standings
      .filter(onTrack)
      .map((e) => {
        const time = timeToLine(e, len);
        return { e, s: time == null ? Infinity : time };
      })
      .sort((a, b) => a.s - b.s || byPosition(a.e, b.e))[0];
    if (!next) return { wait: "todos receberam a bandeirada" };
    finTarget = { kind: "arrival", name: next.e.name, slot: next.e.slot, since: t, doneAt: 0 };
    return focusOf(finTarget, "chegando na bandeirada");
  }

  function decideRace(payload, t) {
    const session = payload.session;
    const standings = payload.standings || [];
    const byName = new Map(standings.map((e) => [e.name, e]));
    const len = Number(session.trackLength) || 0;
    const gapOf = (behind, ahead) => {
      const g = gaps.gap(behind.name, ahead.name, len);
      return g && typeof g.sec === "number" ? g.sec : null;
    };

    // largada: lider geral, depois os lideres das outras classes
    const st = startDecision(standings, byName, t);
    if (st) return st;
    if (Number(session.state) !== RACE) return { wait: "esperando a largada" };

    // chegada do lider: nada tira a camera dele
    const fin = finishDecision(session, standings, byName, gapOf, t);
    if (fin && !fin.finishing) return fin;

    const hit = crashDecision(standings, byName, t, STRONG_IMPACT);
    if (hit) {
      target = null;
      if (finTarget && finTarget.kind !== "leader") finTarget = null;
      return hit;
    }
    if (fin) return arrivalDecision(session, standings, byName, gapOf, t);

    // carro da disputa atual parado na amarela: vai para ele
    if (target) {
      const pair = [byName.get(target.behind), byName.get(target.ahead)].filter(Boolean);
      const hitCar = pair.find((e) => e.causedYellow && Number.isInteger(e.slot));
      if (hitCar) stopped = { name: hitCar.name, slot: hitCar.slot, lastSlowAt: t };
    }
    if (stopped) {
      const e = byName.get(stopped.name);
      const v = e ? speedKmh(e) : null;
      if (e && (e.causedYellow || (v != null && v < SLOW_KMH)) && !inPit(e)) stopped.lastSlowAt = t;
      if (!e || inPit(e) || t - stopped.lastSlowAt > STOPPED_HOLD_MS) {
        stopped = null;
        target = null; // depois do carro parado, escolhe a disputa de novo
      } else {
        return { slot: stopped.slot, camera: CAMERAS.trackside, name: stopped.name, reason: "parou na amarela" };
      }
    }

    if (session.fcy || session.scOut || session.scCall || session.scIn) return { wait: "FCY / safety car: câmera parada" };

    const battles = findBattles(standings, gapOf);
    if (!battles.length) return { wait: "nenhuma disputa até 3 s: câmera parada" };
    const best = battles[0];
    let cur = target ? battles.find((b) => b.key === target.key) : null;
    const held = target && t - target.since < holdSec * 1000;
    if (!cur && target && held) {
      // a disputa atual saiu da lista (ultrapassagem inverte o par): segue o par
      const behind = byName.get(target.behind);
      const ahead = byName.get(target.ahead);
      if (behind && ahead && onTrack(behind) && onTrack(ahead)) {
        const [b, a] = (behind.position || 0) > (ahead.position || 0) ? [behind, ahead] : [ahead, behind];
        const gap = gapOf(b, a);
        if (gap != null) cur = { key: target.key, behind: b, ahead: a, gap, score: gap };
      }
    }
    if (!cur || (!held && best.key !== cur.key && best.score < cur.score - SWITCH_MARGIN_S)) {
      cur = best;
      target = { key: best.key, behind: best.behind.name, ahead: best.ahead.name, since: t, camera: null };
    }

    // camera: abaixo de 1,5 s pista; acima de 2 s, sendo a unica, onboard; no meio, a que estava
    let camera = target.camera || CAMERAS.trackside;
    const want = cur.gap < TRACKSIDE_BELOW_S ? CAMERAS.trackside : cur.gap > ONBOARD_ABOVE_S && battles.length === 1 ? CAMERAS.onboard : null;
    if (want && want !== camera && (!target.camera || t - cameraAt >= CAMERA_MIN_MS)) camera = want;
    target.camera = camera;
    return { slot: cur.behind.slot, camera, name: cur.behind.name, reason: `disputa com ${cur.ahead.name} (${secText(cur.gap)})` };
  }

  // ---- transmissao: classificacao ----
  // alterna entre os carros da lista: fica holdSec em cada um; depois vai para
  // o que esta ha mais tempo sem aparecer (empate: o mais bem colocado)
  function rotate(kind, list, t, reasonOf) {
    const names = new Set(list.map((e) => e.name));
    const inList = qTarget && qTarget.kind === kind && names.has(qTarget.name);
    const held = inList && t - qTarget.since < holdSec * 1000;
    if (!held) {
      const others = list.filter((e) => !(inList && e.name === qTarget.name));
      if (others.length || !inList) {
        if (qTarget) lastShown.set(qTarget.name, t);
        const pool = others.length ? others : list;
        const pick = pool.slice().sort((a, b) => (lastShown.get(a.name) || 0) - (lastShown.get(b.name) || 0) || byPosition(a, b))[0];
        qTarget = { kind, name: pick.name, since: t };
      }
    }
    const e = list.find((x) => x.name === qTarget.name);
    return { slot: e.slot, camera: CAMERAS.trackside, name: e.name, reason: reasonOf(e) };
  }

  function decideQuali(payload, t) {
    const session = payload.session;
    const standings = payload.standings || [];
    const byName = new Map(standings.map((e) => [e.name, e]));
    const remaining = Number(session.timeRemainingSec);

    // ultimos 2 minutos: os lideres das classes que estao na pista
    if (Number.isFinite(remaining) && remaining <= QUALI_END_S) {
      const leaders = new Map();
      standings
        .filter((e) => e && e.name)
        .sort(byPosition)
        .forEach((e) => {
          if (!leaders.has(e.carClass || "")) leaders.set(e.carClass || "", e);
        });
      const onLap = [...leaders.values()].filter(onTrack);
      if (onLap.length) {
        crash = null;
        return rotate("leaders", onLap, t, (e) => `líder da ${e.carClass || "classe"} na pista`);
      }
      const closing = closingDecision(session, standings, byName, t);
      if (closing) {
        crash = null;
        return closing;
      }
    }

    const hit = crashDecision(standings, byName, t, 0); // qualquer batida ou carro parado
    if (hit) {
      qTarget = null;
      return hit;
    }

    const improving = standings.filter((e) => onTrack(e) && sectors.get(e.name) && sectors.get(e.name).improving);
    if (improving.length) {
      return rotate("improving", improving, t, (e) => `melhorando o setor ${(sectors.get(e.name).sector || 0) + 1}`);
    }
    if (qTarget) {
      const e = byName.get(qTarget.name);
      if (e && onTrack(e) && t - qTarget.since < holdSec * 1000) return { slot: e.slot, camera: CAMERAS.trackside, name: e.name, reason: "volta em andamento" };
    }
    return { wait: "ninguém melhorando o setor agora" };
  }

  // quem fecha a volta em seguida: fica nele ate cruzar a linha (+3 s), depois o proximo
  function closingDecision(session, standings, byName, t) {
    const len = Number(session.trackLength) || 0;
    if (qTarget && qTarget.kind === "closing") {
      const e = byName.get(qTarget.name);
      if (e && !qTarget.doneAt && (Number(e.lapsCompleted) || 0) > qTarget.laps) qTarget.doneAt = t;
      const lingering = qTarget.doneAt && t - qTarget.doneAt < FINISH_LINGER_MS;
      if (e && (lingering || (!qTarget.doneAt && onTrack(e)))) {
        return { slot: e.slot, camera: CAMERAS.trackside, name: e.name, reason: qTarget.doneAt ? "fechou a volta" : "fechando a volta" };
      }
      lastShown.set(qTarget.name, t);
      qTarget = null;
    }
    const next = standings
      .filter((e) => onTrack(e) && pitLap.get(e.name) !== lapOf(e))
      .map((e) => {
        const time = timeToLine(e, len);
        return { e, s: time == null ? Infinity : time };
      })
      .filter((x) => Number.isFinite(x.s))
      .sort((a, b) => a.s - b.s || byPosition(a.e, b.e))[0];
    if (!next) return null;
    qTarget = { kind: "closing", name: next.e.name, since: t, laps: Number(next.e.lapsCompleted) || 0, doneAt: 0 };
    return { slot: next.e.slot, camera: CAMERAS.trackside, name: next.e.name, reason: "fechando a volta" };
  }

  function decideBroadcast(payload, t) {
    const st = Number(payload.session.state);
    if (st === RACE || st === 4) return decideRace(payload, t);
    if (st === QUALI) return decideQuali(payload, t);
    return { wait: "só em classificação e corrida" };
  }

  // ---- direcao de prova ----
  function decideRaceControl(payload, t) {
    const standings = payload.standings || [];
    // antes da bandeira verde (formacao, contagem): andar devagar e normal, so a amarela conta
    const phase = payload.session.gamePhase;
    const beforeGreen = typeof phase === "number" && phase < 5 && Number(payload.session.state) >= 4;
    const list = findSlowCars(standings).filter((e) => !beforeGreen || e.causedYellow);
    const byName = new Map(standings.map((e) => [e.name, e]));
    if (rcTarget) {
      const e = byName.get(rcTarget.name);
      const still = e && list.some((x) => x.name === rcTarget.name);
      if (still) rcTarget.okSince = null;
      else if (rcTarget.okSince == null) rcTarget.okSince = t;
      const gone = !e || inPit(e) || outOfRace(e) || (rcTarget.okSince != null && t - rcTarget.okSince >= RC_CLEAR_MS);
      const held = t - rcTarget.since < RC_HOLD_MS;
      // amarela nova com o atual so lento: vai para a amarela (depois do tempo minimo)
      const better = list[0] && list[0].name !== rcTarget.name && list[0].causedYellow && !(e && e.causedYellow);
      if (gone || (!held && better)) rcTarget = null;
    }
    if (!rcTarget && list[0]) rcTarget = { name: list[0].name, slot: list[0].slot, since: t, okSince: null };
    if (!rcTarget) return { camera: CAMERAS.swingman, wait: "nenhum carro em amarela ou lento" };
    const e = byName.get(rcTarget.name);
    const v = e ? speedKmh(e) : null;
    const reason = e && e.causedYellow ? "amarela" : v != null ? `lento (${Math.round(v)} km/h)` : "lento";
    return { slot: rcTarget.slot, camera: CAMERAS.swingman, name: rcTarget.name, reason };
  }

  // O dono do PC esta dirigindo? (ownCar: o carro dele na Shared Memory, antes do foco da API)
  function ownCarBlock(standings) {
    const me = (standings || []).find((e) => e && e.ownCar);
    if (!me) return "";
    const v = speedKmh(me);
    const inGarage = me.pitMode === 4 && (v == null || v <= OWN_CAR_MAX_KMH);
    return inGarage || outOfRace(me) ? "" : "seu carro está na pista";
  }

  function apply(payload) {
    if (!payload || payload.game !== "lmu" || !payload.session) return;
    const t = now();
    // formacao (4) e corrida (5) sao a mesma sessao: a largada passa de uma para a outra
    const st = Number(payload.session.state) === 4 ? RACE : payload.session.state;
    const key = `${st}|${payload.session.trackLocation || ""}`;
    if (key !== sessionKey) {
      sessionKey = key;
      resetState();
    }
    gaps.update(payload.standings || [], payload.ts || t);
    trackImpacts(payload, t);
    trackSectors(payload, t);
    trackStart(payload, t);
    if (mode === "off" || busy || t - lastDecide < DECIDE_MS) return;
    lastDecide = t;
    busy = true;
    run(payload, t).finally(() => {
      busy = false;
    });
  }

  async function run(payload, t) {
    const before = JSON.stringify([blocked, lastError, current]);
    try {
      await checkReplay();
      const own = ownCarBlock(payload.standings);
      if (own || replayActive) {
        blocked = own || "replay aberto";
        return;
      }
      const d = mode === "broadcast" ? decideBroadcast(payload, t) : decideRaceControl(payload, t);
      blocked = d.wait || "";
      if (d.slot == null && !d.camera) return;
      const camera = cameras && (d.slot != null || mode === "raceControl") ? d.camera : null;
      const focused = (payload.standings || []).find((e) => e && e.isPlayer);
      await send(d.slot != null ? d.slot : null, camera, payload.session.camera || null, focused && Number.isInteger(focused.slot) ? focused.slot : null);
      if (d.slot != null) {
        const kind = (r) => String(r || "").replace(/\s*\(.*\)\s*$/, ""); // sem o intervalo, que muda toda hora
        if (d.name !== current.name || kind(d.reason) !== kind(current.reason)) {
          history.unshift({ at: new Date(t).toISOString(), name: d.name, reason: d.reason });
          if (history.length > HISTORY_MAX) history.length = HISTORY_MAX;
        }
        current = { name: d.name, reason: d.reason, camera: camera || "" };
      }
      lastError = "";
    } catch (err) {
      lastError = err.message || String(err);
      sentSlot = null; // tenta de novo na proxima
      sentCamera = null;
    } finally {
      if (JSON.stringify([blocked, lastError, current]) !== before) onChange();
    }
  }

  return { apply, setMode, status };
}

module.exports = { createLmuDirector, findBattles, findSlowCars, onLastLap, timeToLine, CAMERAS, STRONG_IMPACT };
