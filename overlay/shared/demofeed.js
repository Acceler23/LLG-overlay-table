// overlay/shared/demofeed.js
// Modo demo das overlays da transmissao: com ?demo=1 no link, a overlay mostra
// uma corrida inventada em vez dos dados do jogo, para testar o visual (cores,
// logos, patrocinadores, rodizio) sem precisar de um jogo aberto.
//
// Como funciona: este arquivo troca o WebSocket da pagina por um falso. A
// overlay continua igual, so que as mensagens de corrida ("standings",
// "trackMap") vem daqui. O resto (comandos do painel e das teclas, config das
// imagens, aviso de versao nova) continua vindo do servidor de verdade, entao
// o painel segue mandando na overlay.
//
// A corrida: Interlagos, 22 carros em 3 classes (Hypercar, LMP2 e GT3), com
// equipes da liga, ritmos diferentes (da ultrapassagem), uma parada no box
// de cada carro de tempos em tempos e o carro em foco mudando a cada 25 s.
// &cars=N (2 a 22) deixa so os N primeiros do grid: ?demo=1&cars=16.
// Precisa vir ANTES do script da overlay no HTML.
(function () {
  const params = new URLSearchParams(location.search);
  if (params.get("demo") !== "1") return;

  const RealWebSocket = window.WebSocket;
  const SEND_MS = 200; // como o jogo: 5 vezes por segundo
  const STEP_MS = 100;
  const LAPS = 30;
  const START_LAP = 5; // a corrida ja comeca andando, na volta 6

  // ---- pista: um circuito fechado com retas e curvas, ~4,3 km ----
  const RAW = [];
  const N = 480;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    RAW.push([520 * Math.cos(t) + 150 * Math.cos(2 * t) - 60 * Math.sin(3 * t), 300 * Math.sin(t) + 110 * Math.sin(2 * t) + 40 * Math.cos(3 * t)]);
  }
  const seg = RAW.map((p, i) => Math.hypot(RAW[(i + 1) % N][0] - p[0], RAW[(i + 1) % N][1] - p[1]));
  const rawLen = seg.reduce((a, b) => a + b, 0);
  const SCALE = 4309 / rawLen;
  const POINTS = RAW.map(([x, z]) => [x * SCALE, z * SCALE]);
  const TRACK_LEN = Math.round(rawLen * SCALE);
  const cum = [0];
  for (let i = 0; i < N; i++) cum.push(cum[i] + seg[i] * SCALE);
  function pointAt(dist) {
    const d = ((dist % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const f = (d - cum[lo]) / (cum[lo + 1] - cum[lo] || 1);
    const a = POINTS[lo];
    const b = POINTS[(lo + 1) % N];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }

  // ---- grid ----
  const FIRST = ["Rodrigo", "Gustavo", "Matheus", "Daniel", "Leandro", "Leonardo", "Jose", "Willams", "Sergio", "Braulio", "Maikon", "Mario", "Gabriel", "Rafael", "Guilherme", "Eduardo", "Alexandre", "Igor", "Otho", "Robert", "Jhonis", "Mauricio"];
  const LAST = ["Almeida", "Barros", "Camargo", "Duarte", "Esteves", "Ferraz", "Goulart", "Henriques", "Ivo", "Junqueira", "Klein", "Lacerda", "Moura", "Nogueira", "Otero", "Prado", "Quintela", "Rezende", "Siqueira", "Tavares", "Ubaldo", "Vidal"];
  const TEAMS = ["Brabulls", "Elite World", "Storm Apeex", "Damatta", "Pro Speed", "Golden Arrows", "Turbo Brasil", "Velocity Prime", "G2 Racing", "Riptor", "Exylium", "Primattas", "Packet Loss", "ZisTeam", "Garage 226", "Caesar", "Full Push", "Equipe Preta", "Guarapa", "Dragon Machine", "Hell Machine", "Azure"];
  const CLASSES = [
    { name: "Hypercar", count: 8, pace: 95, cars: ["Porsche 963", "Ferrari 499P", "Toyota GR010 Hybrid", "Cadillac V-Series.R", "Peugeot 9X8", "Alpine A424", "BMW M Hybrid V8", "Lamborghini SC63"] },
    { name: "LMP2", count: 6, pace: 101.5, cars: ["Oreca 07"] },
    { name: "GT3", count: 8, pace: 109, cars: ["Porsche 911 GT3 R", "BMW M4 GT3", "Ferrari 296 GT3", "Aston Martin Vantage AMR LMGT3", "Mercedes-AMG GT3 Evo", "McLaren 720S GT3 Evo", "Lexus RC F GT3", "Ford Mustang GT3"] },
  ];
  const cars = [];
  let n = 0;
  CLASSES.forEach((c) => {
    for (let k = 0; k < c.count; k++, n++) {
      const pace = c.pace + k * 0.18 + ((n * 37) % 10) / 25; // s por volta
      cars.push({
        name: `${FIRST[n]} ${LAST[n]}`,
        carClass: c.name,
        carName: c.cars[k % c.cars.length],
        carNumber: String(((n * 7 + 3) % 98) + 1),
        teamName: TEAMS[n],
        baseSpeed: TRACK_LEN / pace,
        phase: n * 1.7,
        // largada em fila, a classe mais rapida na frente
        dist: START_LAP * TRACK_LEN - n * 22,
        startPosition: n + 1,
        lapStartT: null,
        lastLapMs: Math.round(pace * 1000 + ((n * 131) % 700)),
        fastestLapMs: Math.round(pace * 1000 - 300 + ((n * 97) % 400)),
        fastestLapNum: 3,
        stops: 0,
        pitUntil: 0,
        pitAt: 40 + n * 23, // s de demo em que entra no box (e de novo a cada 9 min)
        speedMs: 0,
      });
    }
  });

  const COUNT = Math.max(2, Math.min(cars.length, Math.round(Number(params.get("cars"))) || cars.length));
  cars.splice(COUNT);

  let t = 0; // s desde o comeco da demo
  let focus = 4;
  const ve = (c) => Math.max(0.05, 1 - ((c.dist / TRACK_LEN) % 8) / 8);

  function step(dt) {
    t += dt;
    if (Math.floor(t / 25) !== Math.floor((t - dt) / 25)) focus = (focus + 5) % cars.length;
    cars.forEach((c) => {
      const due = t >= c.pitAt;
      if (due && !c.pitUntil) {
        c.pitUntil = t + 24; // 6 s no pit lane, 12 s parado, 6 s saindo
        c.pitAt += 540;
      }
      let v;
      c.pitMode = 0;
      if (c.pitUntil) {
        const left = c.pitUntil - t;
        if (left <= 0) {
          c.pitUntil = 0;
          c.stops += 1;
          v = c.baseSpeed;
        } else if (left > 18 || left <= 6) {
          v = 22; // limite do pit lane
          c.pitMode = 2;
        } else {
          v = 0;
          c.pitMode = 3;
        }
      } else {
        // ritmo que vai e volta: os carros se aproximam e trocam de posicao
        v = c.baseSpeed * (1 + 0.035 * Math.sin(t / 9 + c.phase) + 0.012 * Math.sin(t / 2.3 + c.phase * 2));
      }
      const before = Math.floor(c.dist / TRACK_LEN);
      c.dist += v * dt;
      c.speedMs = v;
      if (Math.floor(c.dist / TRACK_LEN) > before) {
        if (c.lapStartT != null) {
          c.lastLapMs = Math.round((t - c.lapStartT) * 1000);
          if (c.lastLapMs < c.fastestLapMs) {
            c.fastestLapMs = c.lastLapMs;
            c.fastestLapNum = before + 1;
          }
        }
        c.lapStartT = t;
      }
    });
  }

  function payload() {
    const order = cars.slice().sort((a, b) => b.dist - a.dist);
    const standings = order.map((c, i) => {
      const laps = Math.floor(c.dist / TRACK_LEN);
      const [x, z] = pointAt(c.dist);
      const throttle = c.pitMode ? 0.2 : 0.55 + 0.45 * Math.sin(t * 1.3 + c.phase);
      return {
        name: c.name,
        position: i + 1,
        carClass: c.carClass,
        carName: c.carName,
        carNumber: c.carNumber,
        teamName: c.teamName,
        lapsCompleted: laps,
        currentLap: laps + 1,
        totalDistance: c.dist,
        lapDistance: c.dist - laps * TRACK_LEN,
        speedMs: c.speedMs,
        speedKmh: Math.round(c.speedMs * 3.6),
        pitMode: c.pitMode,
        pitStops: c.stops,
        raceState: 2,
        inRace: true,
        isPlayer: cars.indexOf(c) === focus,
        startPosition: c.startPosition,
        lastLapMs: c.lastLapMs,
        fastestLapMs: c.fastestLapMs,
        fastestLapNum: c.fastestLapNum,
        worldX: x,
        worldZ: z,
        gear: c.pitMode ? 2 : 3 + Math.round(2 * Math.max(0, throttle)),
        throttle: Math.max(0, Math.min(1, throttle)),
        brake: throttle < 0.2 ? 0.6 : 0,
        tyreFront: c.stops % 2 ? "Medium" : "Soft",
        tyreRear: c.stops % 2 ? "Medium" : "Soft",
        virtualEnergy: c.carClass === "GT3" ? null : ve(c),
        // como o server/raceState.js: "in" enquanto esta no box, contando o tempo
        pit: { phase: c.pitUntil ? "in" : null, elapsedMs: c.pitUntil ? Math.round((t - (c.pitUntil - 24)) * 1000) : null, stops: c.stops, stintLaps: laps % 8, stintMs: 0, outLap: false },
      };
    });
    return {
      game: "lmu",
      ts: Date.now(),
      session: {
        state: 5,
        label: "Corrida",
        trackLocation: "Interlagos",
        trackVariation: "",
        trackLength: TRACK_LEN,
        lapsInEvent: LAPS,
        ambientTempC: 24,
        trackTempC: 38,
        rain: 0,
        online: true,
      },
      standings,
    };
  }

  const MAP = { points: POINTS, length: TRACK_LEN, ready: true, coverage: 1 };
  const subscribers = new Set();
  let timers = null;
  function startSim() {
    if (timers) return;
    let last = Date.now();
    timers = [
      setInterval(() => {
        const now = Date.now();
        // aba parada (OBS escondido): anda no maximo 1 s, sem salto
        step(Math.min(1, (now - last) / 1000));
        last = now;
      }, STEP_MS),
      setInterval(() => {
        const msg = JSON.stringify({ type: "standings", data: payload() });
        subscribers.forEach((s) => s._emit(msg));
      }, SEND_MS),
    ];
  }

  // mensagens do servidor de verdade que passam (o resto e a corrida da demo)
  const PASS = new Set(["overlayCommand", "assetsConfig", "hello", "avatars"]);

  class DemoSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this._l = { open: [], message: [], close: [], error: [] };
      this.onopen = this.onmessage = this.onclose = this.onerror = null;
      setTimeout(() => {
        this.readyState = 1;
        this._fire("open", {});
        subscribers.add(this);
        startSim();
        this._emit(JSON.stringify({ type: "trackMap", data: MAP }));
        this._emit(JSON.stringify({ type: "standings", data: payload() }));
      }, 50);
      // comandos do painel, imagens e versao: do servidor de verdade
      try {
        this._real = new RealWebSocket(url);
        this._real.addEventListener("message", (ev) => {
          let type = null;
          try {
            type = JSON.parse(ev.data).type;
          } catch (_) {}
          if (PASS.has(type)) this._emit(ev.data);
        });
      } catch (_) {
        this._real = null;
      }
    }
    _fire(type, ev) {
      (this._l[type] || []).forEach((fn) => fn.call(this, ev));
      const prop = this["on" + type];
      if (typeof prop === "function") prop.call(this, ev);
    }
    _emit(data) {
      if (this.readyState === 1) this._fire("message", { data });
    }
    addEventListener(type, fn) {
      if (this._l[type]) this._l[type].push(fn);
    }
    removeEventListener(type, fn) {
      if (this._l[type]) this._l[type] = this._l[type].filter((f) => f !== fn);
    }
    send() {}
    close() {
      this.readyState = 3;
      subscribers.delete(this);
      if (this._real) this._real.close();
    }
  }
  DemoSocket.CONNECTING = 0;
  DemoSocket.OPEN = 1;
  DemoSocket.CLOSING = 2;
  DemoSocket.CLOSED = 3;
  window.WebSocket = DemoSocket;
  window.LLG_DEMO = true;
})();
