// overlay/shared/livefeed.js
// Base das overlays de transmissao "leves" (letreiro dos lideres e barra de
// rolagem): recebe os dados do jogo e da temporada pelo WebSocket e responde
// o que elas mostram, com as mesmas regras da tabela de tempos:
//   - piloto do RLT (nome real, equipe) e classe de cada carro (shared/groups.js);
//   - nome curto ("R. CHACOROWSKI");
//   - diferenca por tempo (shared/gaps.js) para o lider ou o carro da frente;
//   - pista, volta/relogio e nome da liga;
//   - logo do carro.
// Uso: const feed = LLGLiveFeed.create({ onChange, onCommand }); feed.connect();
(function (root, factory) {
  root.LLGLiveFeed = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const RLT_MATCH_MIN = 0.98; // igual a tabela de tempos
  const SUFFIXES = /^(jr\.?|junior|júnior|filho|neto|sobrinho|ii|iii)$/i;
  const SESSION_NAMES = { 1: "TREINO", 2: "TESTE", 3: "QUALI", 4: "FORMAÇÃO", 5: "CORRIDA", 6: "TIME ATTACK" };

  function cleanGameName(name) {
    return String(name || "")
      .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
      .split("|")[0]
      .replace(/\s+/g, " ")
      .trim();
  }

  function shortName(full) {
    const words = String(full || "").split(/\s+/).filter(Boolean);
    if (words.length < 2) return words[0] || "";
    let last = words[words.length - 1];
    if (SUFFIXES.test(last) && words.length >= 3) last = `${words[words.length - 2]} ${last}`;
    return `${words[0][0]}. ${last}`;
  }

  function clock(totalSeconds) {
    const sec = Math.max(0, Math.floor(totalSeconds || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }

  const lapsText = (n) => (n === 1 ? "+1 VOLTA" : `+${n} VOLTAS`);
  const formatSec = (sec) => `+${sec.toFixed(sec >= 100 ? 0 : 1)}`;

  function create(opts) {
    const onChange = (opts && opts.onChange) || (() => {});
    const onCommand = (opts && opts.onCommand) || (() => {});
    let standings = [];
    let session = null;
    let game = "ams2";
    let trackLengthM = 0;
    let rltConfig = null;
    let rltMatcher = null;
    let lastSessionKey = null;
    const gapTracker = LLGGaps.createGapTracker();
    const gapSmoother = LLGGaps.createGapSmoother();
    const logoLoader = LLGLogos.createLoader("assets");

    // ---- piloto do RLT e classe ----
    const rltEnabled = () => !!(rltConfig && rltConfig.classes && rltConfig.classes.length > 0);

    function rebuildMatcher() {
      const hasDrivers = rltConfig && ((rltConfig.drivers && rltConfig.drivers.length) || (rltConfig.standingsRows && rltConfig.standingsRows.length));
      rltMatcher = hasDrivers
        ? LLGNames.createMatcher(LLGNames.buildPool(rltConfig), {
            explicitMap: Object.assign({}, typeof RLT_INGAME_MAP !== "undefined" ? RLT_INGAME_MAP : {}, (rltConfig && rltConfig.manualLinks) || {}),
            minScore: RLT_MATCH_MIN,
          })
        : null;
      if (rltMatcher) rltMatcher.prime(standings.map((e) => e.name));
    }

    const lookup = (e) => (rltMatcher && e ? rltMatcher.lookup(e.name || "") : null);

    const grouper = LLGGroups.createGrouper({
      rltEnabled,
      lookup,
      splitClasses: typeof SPLIT_BY_CAR_CLASSES !== "undefined" ? SPLIT_BY_CAR_CLASSES : [],
    });

    function rltClass(key) {
      return rltEnabled() ? rltConfig.classes.find((c) => c.uniqueName === key || c.name === key) || null : null;
    }

    const classColor = (key) => LLGDisplay.classColor(key, rltEnabled() ? rltConfig.classes : null);

    function classLabel(key) {
      const c = rltClass(key);
      if (c) return c.abbreviation || c.name || key;
      return LLGDisplay.formatClassName(key) || key;
    }

    // ordem das classes: a da temporada; sem temporada, a do carro mais a frente
    function classOrder(key) {
      const i = rltEnabled() ? rltConfig.classes.findIndex((c) => c.uniqueName === key || c.name === key) : -1;
      return i < 0 ? 999 : i;
    }

    function fullName(e) {
      const info = lookup(e);
      if (info) {
        const full = info.firstName && info.lastName ? `${info.firstName} ${info.lastName}`.trim() : "";
        const name = full || info.displayName || info.driverName || "";
        if (String(name).trim()) return String(name).trim();
      }
      return cleanGameName(e.name);
    }

    function teamName(e) {
      const info = lookup(e);
      return (info && info.teamName) || e.teamName || null;
    }

    // ---- sessao e carros ----
    const isRace = () => Number(session && session.state) === 5;
    const isSafetyCar = (e) => (e.carClass || "").toLowerCase() === "safetycar" || (e.carName || "").toLowerCase().includes("safety");
    const isObserver = (e) => !!e.inRace && !(e.lapsCompleted > 0) && (e.pitMode === 4 || e.pitMode === 2 || e.raceState === 0 || e.raceState === 1);
    const isOut = (e) => e.raceState === 4 || e.raceState === 5 || e.raceState === 6 || !!e.disconnected;

    // volta de formacao, ou corrida sem ninguem correndo ainda: sem diferencas
    function isPreRace() {
      const st = Number(session && session.state);
      if (st === 4) return true;
      return st === 5 && !standings.some((e) => e.raceState === 2 || e.raceState === 3);
    }

    // carros na pista, na ordem da corrida (sem safety car, espectador nem quem saiu)
    function cars() {
      return standings.filter((e) => e && !isSafetyCar(e) && !isObserver(e) && !isOut(e)).sort((a, b) => (a.position || 999) - (b.position || 999));
    }

    const groupKey = (e, list) => grouper.key(e, list || cars());

    // diferenca de e para ref (lider ou carro da frente): tempo na corrida,
    // melhor volta fora dela. leaderText: o que o proprio ref mostra.
    function gap(e, ref, leaderText) {
      if (!ref || e === ref) return { text: leaderText != null ? leaderText : "LÍDER", leader: true };
      if (!isRace()) {
        if (!(e.fastestLapMs > 0) || !(ref.fastestLapMs > 0)) return { text: "—" };
        return { text: `+${((e.fastestLapMs - ref.fastestLapMs) / 1000).toFixed(3)}` };
      }
      if (isPreRace()) return { text: "" };
      // os dois ja receberam a bandeirada: a diferenca na chegada
      if (e.raceState === 3 && ref.raceState === 3 && e.finishedAtMs && ref.finishedAtMs) {
        const lapDiff = (ref.lapsCompleted || 0) - (e.lapsCompleted || 0);
        if (lapDiff > 0) return { text: lapsText(lapDiff) };
        return { text: formatSec(Math.max(0, e.finishedAtMs - ref.finishedAtMs) / 1000) };
      }
      // AMS2: na primeira volta a distancia do jogo nao serve (igual a tabela)
      if (game === "ams2" && (!e.lapsCompleted || e.currentLap <= 1)) return { text: "—" };
      const g = gapTracker.gap(e.name, ref.name, trackLengthM);
      if (g) return { text: g.laps ? lapsText(g.laps) : formatSec(gapSmoother.value(`${e.name}>${ref.name}`, g.sec)) };
      if (typeof ref.totalDistance !== "number" || typeof e.totalDistance !== "number") return { text: "—" };
      const behind = ref.totalDistance - e.totalDistance;
      if (trackLengthM > 0 && behind >= trackLengthM) return { text: lapsText(Math.floor(behind / trackLengthM)) };
      if (behind <= 0) return { text: "+0.0" };
      return e.speedMs > 2 ? { text: formatSec(behind / e.speedMs) } : { text: "—" };
    }

    // ---- pista, volta e liga ----
    function statusHtml(leader) {
      const st = Number(session && session.state);
      const laps = Number(session && session.lapsInEvent) || 0;
      if (st === 5) {
        if (leader && leader.raceState === 3) return "BANDEIRADA";
        if (laps > 0) {
          const lap = Math.min(laps, Math.max(1, (leader && leader.currentLap) || 1));
          return lap >= laps ? "ÚLTIMA VOLTA" : `${lap}<small>DE</small>${laps}`;
        }
        if (session.lapsLeft != null) return session.lapsLeft <= 1 ? "ÚLTIMA VOLTA" : `+${session.lapsLeft} VOLTAS`;
        return clock(session.timeRemainingSec);
      }
      if (st === 4) return "FORMAÇÃO";
      return `${SESSION_NAMES[st] || ""} <small></small>${clock(session && session.timeRemainingSec)}`.trim();
    }

    function trackName() {
      const loc = (session && session.trackLocation) || "";
      const variation = (session && session.trackVariation) || "";
      const track = LLGDisplay.trackDisplay(loc, variation);
      // com temporada: o nome da pista no calendario do RLT, como na tabela
      if (rltConfig && rltConfig.seasonName && rltConfig.events) {
        const ev = LLGDisplay.matchEvent(rltConfig.events, [loc, `${loc} ${variation}`, track.name, `${track.name} ${track.layout}`, ...(track.keys || [])], Date.now());
        if (ev) return ev.trackName || ev.name || track.name;
      }
      return track.name;
    }

    function leagueName() {
      const season = rltConfig && rltConfig.seasonName ? String(rltConfig.seasonName).trim() : "";
      if (season) return season.split(/\s+[-–—|]\s+/)[0];
      return typeof HEADER_TITLE !== "undefined" && HEADER_TITLE ? HEADER_TITLE : "Liga Let's Go";
    }

    // o logo do carro (sem ele, o da equipe)
    function applyCarLogo(img, e) {
      const paths = LLGDisplay.logoPaths(teamName(e), e.carName, null, null, "car");
      const key = paths.join("|");
      if (img.dataset.key === key) return;
      img.dataset.key = key;
      logoLoader.load(img, paths);
    }

    // ---- dados ----
    function handleStandings(payload) {
      if (!payload || Array.isArray(payload)) return;
      session = payload.session || null;
      game = payload.game || "ams2";
      trackLengthM = Number(session && session.trackLength) || 0;
      const key = `${session && session.state}|${(session && session.trackLocation) || ""}|${(session && session.trackVariation) || ""}`;
      if (key !== lastSessionKey) {
        lastSessionKey = key;
        gapTracker.reset();
        gapSmoother.reset();
      }
      standings = (payload.standings || []).slice();
      LLGDisplay.applyGameClassNames(standings, game);
      gapTracker.update(
        standings.filter((e) => !isSafetyCar(e) && !isObserver(e)),
        payload.ts || Date.now()
      );
      if (rltMatcher) rltMatcher.prime(standings.map((e) => e.name));
      onChange("standings");
    }

    let buildId = null;
    function connect() {
      const socket = new WebSocket(`ws://${location.hostname}:${location.port || 8080}/ws`);
      socket.addEventListener("message", (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch (_) {
          return;
        }
        LLGFrameCap.handle(msg); // limite de FPS do painel
        if (msg.type === "standings") handleStandings(msg.data);
        else if (msg.type === "rltConfig") {
          rltConfig = msg.data || null;
          rebuildMatcher();
          onChange("rlt");
        } else if (msg.type === "assetsConfig") {
          logoLoader.setConfig(msg.data || {});
          document.querySelectorAll("img[data-key]").forEach((img) => delete img.dataset.key);
          onChange("assets");
        } else if (msg.type === "hello" && msg.buildId) {
          // arquivos da overlay mudaram (programa atualizado): recarrega
          if (buildId === null) buildId = msg.buildId;
          else if (msg.buildId !== buildId) location.reload();
        } else if (msg.type === "overlayCommand") onCommand(msg.name, msg.payload || {});
      });
      socket.addEventListener("close", () => setTimeout(connect, 500));
    }

    return {
      connect,
      // a sessao e a lista inteira do jogo, como vieram (relogio da sessao)
      session: () => session,
      game: () => game,
      allStandings: () => standings,
      sessionName: (st) => SESSION_NAMES[Number(st)] || "",
      cars,
      groupKey,
      classColor,
      classLabel,
      classOrder,
      fullName,
      shortName: (e) => shortName(fullName(e)),
      gap,
      isRace,
      statusHtml,
      trackName,
      leagueName,
      applyCarLogo,
      carNumber: (e) => {
        const info = lookup(e);
        const n = e.carNumber != null && e.carNumber !== "" ? e.carNumber : info && info.raceNumber;
        return n != null && n !== "" ? String(n) : "";
      },
    };
  }

  return { create, shortName, cleanGameName, clock };
});
