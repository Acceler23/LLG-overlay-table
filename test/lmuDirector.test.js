const test = require("node:test");
const assert = require("node:assert/strict");
const { createLmuDirector, findBattles, findSlowCars, CAMERAS } = require("../server/lmuDirector");

const car = (o) => Object.assign({ pitMode: 0, raceState: 2, inRace: true, carClass: "GT3", speedKmh: 200 }, o);

test("disputas: menor intervalo, mesma classe, prioridade para o topo", () => {
  const list = [
    car({ name: "A", slot: 0, position: 1 }),
    car({ name: "B", slot: 1, position: 2 }),
    car({ name: "C", slot: 2, position: 10 }),
    car({ name: "D", slot: 3, position: 11 }),
    car({ name: "H", slot: 4, position: 12, carClass: "Hypercar" }),
  ];
  const gaps = { B: 1.0, C: 5, D: 0.95, H: 0.1 };
  const out = findBattles(list, (behind) => gaps[behind.name]);
  // D a 0,95 s na P10 custa 1,85; B a 1,0 s na P1 custa 1,0: o topo ganha. H e de outra classe (sozinho).
  assert.deepEqual(out.map((b) => b.behind.name), ["B", "D"]);
  // nenhuma ate 3 s: nenhuma disputa (a camera fica onde esta)
  assert.deepEqual(findBattles(list.slice(0, 2), () => 6), []);
});

test("direcao de prova: quem causou a amarela primeiro, depois o mais lento", () => {
  const list = [car({ name: "A", slot: 0, speedKmh: 30 }), car({ name: "B", slot: 1, speedKmh: 50, causedYellow: true }), car({ name: "C", slot: 2, speedKmh: 10, pitMode: 2 })];
  assert.deepEqual(findSlowCars(list).map((e) => e.name), ["B", "A"]);
});

function fakeGame() {
  const sent = [];
  const fetch = async (url, opts = {}) => {
    if ((opts.method || "GET") !== "GET") sent.push(url.replace(/^http:\/\/127\.0\.0\.1:\d+/, ""));
    return { ok: true, text: async () => "false" };
  };
  return { sent, fetch };
}

// corrida com dois carros andando; o de tras a `gap` s (o tracker mede pelo tempo)
function racePayload(t, gapSec, extra = {}) {
  const v = 50; // m/s
  const lead = (t / 1000) * v + 1000;
  return {
    game: "lmu",
    ts: t,
    session: Object.assign({ state: 5, trackLocation: "X", trackLength: 5000 }, extra.session || {}),
    standings: [
      car({ name: "A", slot: 7, position: 1, totalDistance: lead }),
      car(Object.assign({ name: "B", slot: 9, position: 2, totalDistance: lead - gapSec * v }, extra.b || {})),
    ],
  };
}

test("transmissao: pista abaixo de 1,5 s, onboard acima de 2 s, foco em quem persegue", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  const step = async (to, gap, extra) => {
    for (; t <= to; t += 200) {
      d.apply(racePayload(t, gap, extra));
      await new Promise((r) => setImmediate(r));
    }
  };
  await step(3000, 1.0); // desligado: nada vai ao jogo
  assert.deepEqual(game.sent, []);
  d.setMode("broadcast", null, true);
  await step(6000, 1.0);
  assert.deepEqual(game.sent.slice(0, 2), ["/rest/watch/focus/4/0/false", "/rest/watch/focus/9"]);
  game.sent.length = 0;
  await step(20000, 2.5);
  assert.ok(game.sent.includes("/rest/replay/CameraController/setCameraByName/Dashcam"), game.sent.join(" "));
  assert.equal(d.status().current.name, "B");
});

test("transmissao: carro da disputa parado na amarela vira o foco; seu carro na pista bloqueia", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const step = async (to, gap, extra) => {
    for (; t <= to; t += 200) {
      d.apply(racePayload(t, gap, extra));
      await new Promise((r) => setImmediate(r));
    }
  };
  await step(4000, 1.0);
  game.sent.length = 0;
  // A (lider) parou na amarela
  const stoppedA = (tt, g) => {
    const p = racePayload(tt, g);
    Object.assign(p.standings[0], { causedYellow: true, speedKmh: 10 });
    return p;
  };
  for (; t <= 6000; t += 200) {
    d.apply(stoppedA(t, 1.0));
    await new Promise((r) => setImmediate(r));
  }
  assert.ok(game.sent.includes("/rest/watch/focus/7"), game.sent.join(" "));
  assert.equal(d.status().current.reason, "parou na amarela");

  // o dono do PC com o carro na pista: nao manda nada
  const g2 = fakeGame();
  const d2 = createLmuDirector({ fetch: g2.fetch, now: () => t });
  d2.setMode("raceControl");
  for (let i = 0; i < 10; i++, t += 600) {
    const p = racePayload(t, 1.0);
    p.standings[1].ownCar = true;
    p.standings[0].causedYellow = true;
    d2.apply(p);
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(g2.sent, []);
  assert.equal(d2.status().blocked, "seu carro está na pista");
});

test("direcao de prova: swingman no carro da amarela", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("raceControl", null, true);
  for (; t <= 3000; t += 600) {
    const p = racePayload(t, 1.0, { session: { state: 1 } });
    Object.assign(p.standings[1], { causedYellow: true, speedKmh: 5 });
    d.apply(p);
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(game.sent.slice(0, 2), ["/rest/watch/focus/3/0/false", "/rest/watch/focus/9"]);
  assert.equal(d.status().current.reason, "amarela");
});

test("transmissao: sem o tipo de camera, so o foco; batida forte corta para o carro", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const withImpact = (tt, who, et, mag) => {
    const p = racePayload(tt, 1.0, { session: { eventTime: tt / 1000 } });
    if (who != null) Object.assign(p.standings[who], { lastImpactEt: et, lastImpactMag: mag });
    return p;
  };
  for (; t <= 4000; t += 200) {
    // batida antiga do lider (ja estava la ao ligar): nao conta
    d.apply(withImpact(t, 0, 0.5, 5000));
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(game.sent, ["/rest/watch/focus/9"]); // so o carro, nenhuma camera
  // batida media do lider: nao corta
  for (; t <= 5000; t += 200) {
    d.apply(withImpact(t, 0, 4.2, 800));
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(d.status().current.name, "B");
  // batida forte do lider: corta para ele
  for (; t <= 6000; t += 200) {
    d.apply(withImpact(t, 0, 5.2, 2400));
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(game.sent[game.sent.length - 1], "/rest/watch/focus/7");
  assert.match(d.status().current.reason, /batida forte/);
});

const tick = () => new Promise((r) => setImmediate(r));

test("ultima volta: por voltas, e por tempo quando o relogio zera antes da linha", () => {
  const { onLastLap } = require("../server/lmuDirector");
  assert.equal(onLastLap({ lapsInEvent: 10 }, { currentLap: 10 }), true);
  assert.equal(onLastLap({ lapsInEvent: 10 }, { currentLap: 9 }), false);
  const timed = (remaining, lapDistance) => onLastLap({ lapsInEvent: 0, timeRemainingSec: remaining, trackLength: 5000 }, { lapDistance, lastLapMs: 100000 });
  assert.equal(timed(30, 1000), true); // faltam 80 s de volta e 30 s de relogio
  assert.equal(timed(90, 1000), false); // fecha a volta com 10 s sobrando: tem mais uma
  assert.equal(timed(0, 1000), true);
});

test("chegada: lider a 200 m da linha, depois quem chega em seguida", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const len = 5000;
  const build = (leadD, leaderDone) => ({
    game: "lmu",
    ts: t,
    session: { state: 5, trackLocation: "X", trackLength: len, lapsInEvent: 10 },
    standings: [
      car({ name: "A", slot: 7, position: 1, currentLap: 10, lapsCompleted: 9, totalDistance: 9 * len + leadD, lapDistance: leadD, raceState: leaderDone ? 3 : 2 }),
      car({ name: "B", slot: 9, position: 2, currentLap: 10, lapsCompleted: 9, totalDistance: 9 * len + leadD - 50, lapDistance: leadD - 50 }),
      car({ name: "C", slot: 3, position: 3, currentLap: 10, lapsCompleted: 9, totalDistance: 9 * len + leadD - 2500, lapDistance: leadD - 2500 }),
    ],
  });
  let pos = 4000;
  for (; t <= 3000; t += 200, pos += 10) {
    d.apply(build(pos, false));
    await tick();
  }
  assert.equal(d.status().current.name, "B"); // disputa B x A
  for (; t <= 6000; t += 200, pos += 50) {
    d.apply(build(Math.min(pos, 4990), false));
    await tick();
  }
  assert.equal(d.status().current.name, "A");
  assert.match(d.status().current.reason, /bandeirada/);
  // A cruzou: fica nele 3 s, depois o proximo a chegar (B, a 50 m)
  const t0 = t;
  for (; t <= t0 + 4000; t += 200) {
    const p = build(4990, true);
    p.standings[1].lapDistance = 4800;
    d.apply(p);
    await tick();
  }
  assert.equal(d.status().current.name, "B");
  assert.match(d.status().current.reason, /chegando/);
});

test("classificacao: quem melhora o setor; ultimos 2 minutos, lideres das classes na pista", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const build = (remaining, bS1) => ({
    game: "lmu",
    ts: t,
    session: { state: 3, trackLocation: "X", trackLength: 5000, timeRemainingSec: remaining },
    standings: [
      car({ name: "A", slot: 7, position: 1, carClass: "Hypercar", sector1Ms: 30000, bestSector1Ms: 30000 }),
      car({ name: "B", slot: 9, position: 2, carClass: "Hypercar", sector1Ms: bS1, bestSector1Ms: Math.min(bS1 || 99999, 31000) }),
      car({ name: "G", slot: 4, position: 3, carClass: "GT3", pitMode: 2 }),
    ],
  });
  for (; t <= 2000; t += 200) {
    d.apply(build(900, 0));
    await tick();
  }
  assert.equal(d.status().current.name, "");
  for (; t <= 4000; t += 200) {
    d.apply(build(900, 30500)); // B fecha o S1 em 30,5 (melhor era 31,0)
    await tick();
  }
  assert.equal(d.status().current.name, "B");
  assert.match(d.status().current.reason, /setor 1/);
  for (; t <= 6000; t += 200) {
    d.apply(build(100, 30500)); // ultimos 2 minutos: A lidera a Hypercar e esta na pista; o lider da GT3 esta no box
    await tick();
  }
  assert.equal(d.status().current.name, "A");
  assert.match(d.status().current.reason, /líder/);
});

test("classificacao, ultimos 2 minutos com os lideres no box: quem fecha a volta em seguida", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const build = (cLaps, cDist, oPit) => ({
    game: "lmu",
    ts: t,
    session: { state: 3, trackLocation: "X", trackLength: 5000, timeRemainingSec: 90 },
    standings: [
      car({ name: "L1", slot: 1, position: 1, carClass: "Hypercar", pitMode: 2 }),
      car({ name: "L2", slot: 2, position: 2, carClass: "GT3", pitMode: 4 }),
      car({ name: "C", slot: 3, position: 5, carClass: "Hypercar", currentLap: cLaps + 1, lapsCompleted: cLaps, lapDistance: cDist }),
      car({ name: "D", slot: 4, position: 6, carClass: "GT3", currentLap: 4, lapsCompleted: 3, lapDistance: 3000 }),
      // saiu do box nesta volta e esta quase na linha: volta de saida, nao conta
      car({ name: "O", slot: 5, position: 7, carClass: "GT3", currentLap: 2, lapsCompleted: 1, lapDistance: 4950, pitMode: oPit }),
    ],
  });
  d.apply(build(3, 4500, 3)); // O ainda saindo do box
  await tick();
  for (t = 200; t <= 2000; t += 200) {
    d.apply(build(3, 4500, 0));
    await tick();
  }
  assert.equal(d.status().current.name, "C");
  assert.equal(d.status().current.reason, "fechando a volta");
  // C cruzou: fica 3 s, depois o proximo (D)
  const t0 = t;
  for (; t <= t0 + 4000; t += 200) {
    d.apply(build(4, 100, 0));
    await tick();
  }
  assert.equal(d.status().current.name, "D");
});

test("largada: lider geral na formacao; depois da verde, os lideres das outras classes cruzando a linha", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const len = 5000;
  const build = (state, phase, dists) => ({
    game: "lmu",
    ts: t,
    session: { state, trackLocation: "X", trackLength: len, gamePhase: phase, timeRemainingSec: 3600 },
    standings: [
      car({ name: "H1", slot: 1, position: 1, carClass: "Hypercar", lapDistance: dists[0], totalDistance: dists[0] }),
      car({ name: "H2", slot: 2, position: 2, carClass: "Hypercar", lapDistance: dists[1], totalDistance: dists[1] }),
      car({ name: "G1", slot: 3, position: 3, carClass: "GT3", lapDistance: dists[2], totalDistance: dists[2] }),
      car({ name: "G2", slot: 4, position: 4, carClass: "GT3", lapDistance: dists[3], totalDistance: dists[3] }),
    ],
  });
  const run = async (until, state, phase, dists) => {
    for (; t <= until; t += 200) {
      d.apply(build(state, phase, typeof dists === "function" ? dists(t) : dists));
      await tick();
    }
  };
  await run(2000, 4, 3, [3000, 2950, 2500, 2450]); // formacao
  assert.equal(d.status().current.name, "H1");
  await run(4000, 5, 5, [4900, 4850, 4300, 4250]); // verde, chegando na linha
  assert.equal(d.status().current.name, "H1");
  await run(5000, 5, 5, [50, 4990, 4500, 4450]); // H1 cruzou
  assert.equal(d.status().current.name, "H1"); // fica 3 s nele
  await run(9000, 5, 5, [400, 300, 4700, 4650]);
  assert.equal(d.status().current.name, "G1");
  assert.match(d.status().current.reason, /GT3 na largada/);
  await run(13000, 5, 5, [800, 700, 60, 4990]); // G1 cruzou: 3 s e acaba a largada
  assert.notEqual(d.status().current.reason, "líder da GT3 na largada");
  assert.doesNotMatch(d.status().current.reason, /largada/);
});

test("batida: fica no carro pelo menos 15 s e ate ele voltar a andar; batida nova do mesmo carro recomeca", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const build = (impactEt, mag, speedA) => {
    const p = racePayload(t, 1.0, { session: { eventTime: t / 1000 } });
    Object.assign(p.standings[0], { lastImpactEt: impactEt, lastImpactMag: mag, speedKmh: speedA });
    return p;
  };
  const run = async (until, f) => {
    for (; t <= until; t += 200) {
      d.apply(f());
      await tick();
    }
  };
  await run(2000, () => build(0, 0, 200));
  await run(3000, () => build(2.6, 2000, 180)); // contato forte, ainda rapido
  assert.equal(d.status().current.name, "A");
  await run(9000, () => build(2.6, 2000, 150));
  await run(10000, () => build(9.5, 600, 40)); // o resultado: bateu de novo e parou
  await run(24000, () => build(9.5, 600, 200)); // voltou a andar as 10 s: 15 s a partir da nova batida
  assert.equal(d.status().current.name, "A");
  await run(27000, () => build(9.5, 600, 200));
  assert.notEqual(d.status().current.reason, "batida forte (2.000)");
  assert.doesNotMatch(d.status().current.reason, /batida/);
});

test("camera: manda de novo se o jogo esta noutra (trocada na mao)", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("raceControl", null, true);
  const build = (cam) => {
    const p = racePayload(t, 1.0, { session: { state: 1, camera: cam } });
    Object.assign(p.standings[1], { causedYellow: true, speedKmh: 5 });
    return p;
  };
  for (; t <= 2000; t += 600) {
    d.apply(build({ name: "SWINGMAN", group: "Driving", view: "Swingman" }));
    await tick();
  }
  assert.equal(game.sent.filter((p) => p === "/rest/watch/focus/3/0/false").length, 1);
  for (; t <= 8000; t += 600) {
    d.apply(build({ name: "ONBOARD02", group: "Onboard", view: "Dashcam" })); // alguem trocou para o painel
    await tick();
  }
  assert.ok(game.sent.filter((p) => p === "/rest/watch/focus/3/0/false").length >= 2);
});

test("foco: o jogo foi para outro carro (clique ou o proprio jogo): manda de novo", async () => {
  let t = 0;
  const game = fakeGame();
  const d = createLmuDirector({ fetch: game.fetch, now: () => t });
  d.setMode("broadcast");
  const build = (focusSlot) => {
    const p = racePayload(t, 1.0);
    p.standings.forEach((e) => (e.isPlayer = e.slot === focusSlot));
    return p;
  };
  for (; t <= 3000; t += 200) {
    d.apply(build(9));
    await tick();
  }
  assert.equal(game.sent.filter((p) => p === "/rest/watch/focus/9").length, 1);
  for (; t <= 9000; t += 200) {
    d.apply(build(7)); // alguem pos a camera no lider
    await tick();
  }
  assert.ok(game.sent.filter((p) => p === "/rest/watch/focus/9").length >= 2);
  assert.equal(d.status().history[0].name, "B");
});

test("chegada: o proximo e quem esta mais perto da linha pelo ritmo, nao pela velocidade de agora", () => {
  const { timeToLine } = require("../server/lmuDirector");
  const len = 13624;
  // 9 no S2 (falta meia volta) numa curva lenta; 11 no S1 (falta quase tudo) em reta
  const nove = { lapDistance: 7000, speedMs: 20, lastLapMs: 230000 };
  const onze = { lapDistance: 1500, speedMs: 85, lastLapMs: 228000 };
  assert.ok(timeToLine(nove, len) < timeToLine(onze, len));
});
