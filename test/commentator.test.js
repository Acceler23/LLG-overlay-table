const test = require("node:test");
const assert = require("node:assert/strict");

delete process.env.GEMINI_API_KEY;
delete process.env.COMMENTATOR_API_KEY;

const { createCommentator, crava, pcmToWav, toWav, lapSpoken } = require("../server/commentator");
const Names = require("../overlay/shared/names");

// ---------------------------------------------------------------- simulador: dois carros na mesma classe
const TRACK = 3000;
function makeSim(opts) {
  const o = Object.assign({ aSpeed: 50, bSpeed: 50.25, aStart: 100, bStart: 40, extra: [] }, opts || {});
  const cars = [
    { name: "ana_souza", num: 7, speed: o.aSpeed, dist: o.aStart },
    { name: "BRUNO_LIMA[AM]", num: 12, speed: o.bSpeed, dist: o.bStart },
    ...o.extra,
  ];
  let t = 0;
  function frame(sessionExtra) {
    const sorted = cars.slice().sort((x, y) => y.dist - x.dist);
    return {
      game: "ams2",
      ts: t,
      session: Object.assign({ state: 5, trackLocation: "Pista", trackVariation: "GP", trackLength: TRACK }, sessionExtra || {}),
      standings: sorted.map((c, i) => {
        const laps = Math.floor(c.dist / TRACK);
        return {
          name: c.name,
          carNumber: c.num,
          carClass: "GT",
          position: i + 1,
          lapsCompleted: laps,
          totalDistance: c.dist,
          lastLapMs: laps >= 1 ? Math.round((TRACK / c.speed) * 1000) : 0,
          speedMs: c.speed,
          pitMode: 0,
          raceState: 2,
        };
      }),
    };
  }
  function step(dt) {
    t += dt;
    cars.forEach((c) => (c.dist += c.speed * (dt / 1000)));
  }
  return { cars, frame, step, now: () => t };
}

const nameOf = (e) => (e.name === "ana_souza" ? "Ana Souza" : e.name.startsWith("BRUNO") ? "Bruno Lima" : e.name);
const tick = () => new Promise((r) => setImmediate(r));

function build(sim, extra) {
  const said = [];
  const wavs = [];
  const prompts = [];
  const key = extra && "key" in extra ? extra.key : "CHAVE";
  const c = createCommentator(
    Object.assign(
      {
        config: { on: true },
        settings: { getSecret: () => key, setSecret() {} },
        nameOf,
        now: sim.now,
        say: (text) => said.push(text),
        playWav: async (w) => wavs.push(w),
        synthesize: async () => pcmToWav(Buffer.alloc(9600), 24000),
        generate: async (k, system, user) => {
          prompts.push(user);
          return "@B está colado em @A e vem mais forte nas últimas voltas. A pressão aumenta.";
        },
      },
      extra || {}
    )
  );
  return { c, said, wavs, prompts };
}

// simula a sessao e chama o comentarista no fim (callEvery: chama tambem a cada N segundos; call: false nao chama)
async function run(sim, c, seconds, sessionExtra, opts) {
  const o = Object.assign({ call: true, callEvery: 0 }, opts || {});
  const steps = (seconds * 1000) / 200;
  for (let i = 0; i < steps; i++) {
    sim.step(200);
    c.update(sim.frame(sessionExtra));
    if (i % 5 === 0) await tick();
    if (o.callEvery && i > 0 && i % ((o.callEvery * 1000) / 200) === 0) await chamar(c);
  }
  if (o.call) await chamar(c);
}
async function chamar(c) {
  const r = c.call();
  for (let k = 0; k < 4; k++) await tick();
  return r;
}

// ---------------------------------------------------------------- a regra de ouro
test("o filtro derruba falas que cravam o resultado", () => {
  assert.equal(crava("Ele vai passar na próxima volta.", false), true);
  assert.equal(crava("Com certeza leva a disputa.", false), true);
  assert.equal(crava("Vai ganhar essa briga.", false), true);
  assert.equal(crava("O 12 vencerá.", false), true);
  assert.equal(crava("Garantido: ultrapassagem a caminho.", false), true);
  // linguagem prudente passa
  assert.equal(crava("Bruno vem mais forte e a pressão aumenta, a disputa está aberta.", true), false);
  assert.equal(crava("Ele pode surpreender se mantiver o ritmo.", true), false);
  assert.equal(crava("A disputa vai esquentar.", true), false);
  // nas historias de previsao nem o presente "vence" passa; no fato consumado (bandeirada) sim
  assert.equal(crava("Bruno vence a disputa.", true), true);
  assert.equal(crava("Bandeirada! Ana vence a corrida.", false), false);
});

// ---------------------------------------------------------------- disputa
test("disputa: fala quem vem mais forte, com o nome da overlay, sem cravar", async () => {
  const sim = makeSim();
  const { c, wavs, prompts } = build(sim);
  await run(sim, c, 215);
  assert.ok(wavs.length >= 1, "falou pela voz da chave");
  assert.ok(prompts.length >= 1);
  const p = prompts.find((x) => /threat/.test(x));
  assert.ok(p, "historia de disputa");
  assert.match(p, /"quem_vem_mais_forte":"B"/);
  assert.match(p, /"evento":"disputa por posicao \(nada foi decidido\)"/);
  // a IA nunca ve nomes
  prompts.forEach((x) => assert.doesNotMatch(x, /Souza|Lima|ana_souza|BRUNO/i));
  const rec = c.status().recent.find((r) => r.type === "threat");
  assert.ok(rec, "falou a disputa");
  // nome certo (o da overlay), nao o do jogo
  assert.match(rec.text, /Bruno Lima/);
  assert.match(rec.text, /Ana Souza/);
  assert.doesNotMatch(rec.text, /BRUNO|ana_souza|@/);
  assert.equal(crava(rec.text, true), false);
});

test("IA que crava o resultado e descartada: sai a frase-modelo", async () => {
  const sim = makeSim();
  const { c } = build(sim, { generate: async () => "@B vai passar @A com certeza na próxima volta." });
  await run(sim, c, 215);
  const rec = c.status().recent.find((r) => r.type === "threat");
  assert.ok(rec);
  assert.doesNotMatch(rec.text, /vai passar|certeza/);
  assert.match(rec.text, /vem mais forte/);
});

test("IA com placeholder inventado ou nome proprio cai na frase-modelo", async () => {
  const sim = makeSim();
  const { c } = build(sim, { generate: async () => "@C domina a prova." });
  await run(sim, c, 215);
  const rec = c.status().recent.find((r) => r.type === "threat");
  assert.ok(rec);
  assert.doesNotMatch(rec.text, /@C|domina/);
});

test("quando o da frente tem ritmo melhor, diz que ele segura, sem prever o fim", async () => {
  const sim = makeSim({ aSpeed: 50.15, bSpeed: 50, aStart: 60, bStart: 40 });
  const { c } = build(sim, { key: "", config: { on: true } });
  await run(sim, c, 200);
  const rec = c.status().recent.find((r) => r.type === "threat");
  assert.ok(rec, "falou");
  assert.match(rec.text, /segura/);
  assert.equal(crava(rec.text, true), false);
});

test("ritmo parecido: disputa aberta", async () => {
  const sim = makeSim({ aSpeed: 50, bSpeed: 50.01, aStart: 80, bStart: 40 });
  const { c } = build(sim, { key: "" });
  await run(sim, c, 200);
  const rec = c.status().recent.find((r) => r.type === "threat");
  assert.ok(rec);
  assert.match(rec.text, /aberta/);
});

// ---------------------------------------------------------------- voz e chave
test("sem chave fala com a voz do Windows", async () => {
  const sim = makeSim();
  const { c, said, wavs } = build(sim, { key: "" });
  await run(sim, c, 215);
  assert.ok(said.length >= 1);
  assert.equal(wavs.length, 0);
  assert.equal(c.status().hasKey, false);
});

test("a voz da chave falha: cai para a voz do Windows e guarda o erro", async () => {
  const sim = makeSim();
  const { c, said, wavs } = build(sim, {
    synthesize: async () => {
      throw new Error("HTTP 503");
    },
  });
  await run(sim, c, 215);
  assert.ok(said.length >= 1);
  assert.equal(wavs.length, 0);
  assert.match(c.status().lastError, /503/);
});

test("o painel nunca recebe a chave inteira", () => {
  const stored = {};
  const c = createCommentator({ settings: { getSecret: () => stored.k || "", setSecret: (n, v) => (stored.k = v) } });
  assert.equal(c.setKey("  AIzaSyEXEMPLO1234  "), true);
  const st = c.status();
  assert.equal(st.hasKey, true);
  assert.equal(st.keyTail, "1234");
  assert.doesNotMatch(JSON.stringify(Object.assign({}, st, c.config())), /AIzaSy/);
  c.clearKey();
  assert.equal(c.status().hasKey, false);
});

test("configurar: atalho, voz e volume validos; o resto e ignorado", () => {
  const c = createCommentator({ settings: { getSecret: () => "", setSecret() {} }, config: { on: true, freq: "animado" } });
  assert.equal(c.config().on, undefined, "o liga/desliga antigo sai");
  assert.deepEqual(c.config().hotkey, { vk: 0x43, ctrl: true, alt: true, shift: false }, "padrao Ctrl+Alt+C");
  c.configure({ hotkey: { vk: 0x78, ctrl: false, alt: false, shift: true }, voice: "Kore", volume: 140 });
  assert.deepEqual(c.config().hotkey, { vk: 0x78, ctrl: false, alt: false, shift: true });
  assert.equal(c.config().voice, "Kore");
  assert.equal(c.config().volume, 100);
  c.configure({ hotkey: { vk: 17, ctrl: true }, voice: "Nao existe" }); // so o Ctrl nao vale
  c.configure({ hotkey: { vk: 999 } });
  assert.equal(c.config().hotkey.vk, 0x78);
  assert.equal(c.config().voice, "Kore");
});

// ---------------------------------------------------------------- so fala quando chamado
test("sem chamar, nao fala (nem na corrida)", async () => {
  const sim = makeSim();
  const { c, said, wavs } = build(sim, { key: "" });
  await run(sim, c, 215, null, { call: false });
  assert.equal(said.length + wavs.length, 0);
});

test("uma chamada, uma fala", async () => {
  const sim = makeSim();
  const { c, said } = build(sim, { key: "" });
  await run(sim, c, 215);
  assert.equal(said.length, 1);
});

test("sem sessao no ar: avisa e nao fala", () => {
  const sim = makeSim();
  const { c, said } = build(sim, { key: "" });
  const r = c.call();
  assert.equal(r.ok, false);
  assert.match(r.error, /sessão/);
  assert.equal(said.length, 0);
});

test("chamado duas vezes seguidas: a segunda conta outra coisa ou o resumo", async () => {
  const sim = makeSim();
  const { c } = build(sim, { key: "" });
  await run(sim, c, 215);
  await chamar(c);
  const types = c.status().recent.map((r) => r.type);
  assert.equal(types.length, 2);
  assert.equal(types[0], "threat");
  assert.equal(types[1], "summary", "a disputa ja foi dita: vai o resumo");
});

// ---------------------------------------------------------------- treino e classificacao
// cinco carros com melhores voltas diferentes; a ordem e pela melhor volta
function practiceFrame(state, extra) {
  const best = [92400, 92700, 93100, 93500, 94000];
  return {
    game: "ams2",
    ts: 0,
    session: Object.assign({ state, label: state === 3 ? "CLASSIFICACAO" : "TREINO LIVRE", trackLocation: "Pista", trackVariation: "GP", trackLength: TRACK, timeRemainingSec: 600 }, extra || {}),
    standings: best.map((ms, i) => ({
      name: ["ana_souza", "BRUNO_LIMA[AM]", "Carla", "Diego", "Edu"][i],
      carNumber: i + 1,
      carClass: "GT",
      position: i + 1,
      lapsCompleted: 5,
      lastLapMs: ms + 400,
      fastestLapMs: ms,
      speedMs: 50,
      pitMode: 0,
      raceState: 2,
    })),
  };
}

test("treino: o resumo fala quem lidera, as diferencas e o tempo que falta", async () => {
  let t = 0;
  const { c } = build({ now: () => t }, { key: "" });
  c.update(practiceFrame(1));
  t += 2000;
  c.update(practiceFrame(1));
  await chamar(c);
  const rec = c.status().recent[0];
  assert.equal(rec.type, "summary");
  assert.match(rec.text, /Ana Souza lidera o treino com 1 minuto e 32,4/);
  assert.match(rec.text, /Bruno Lima está a 0,300/);
  assert.match(rec.text, /Faltam 10 minutos/);
  assert.doesNotMatch(rec.text, /corrida|ultrapass/);
});

test("classificacao: quem acabou de melhorar a volta vem antes do resumo", async () => {
  let t = 0;
  const { c } = build({ now: () => t }, { key: "" });
  c.update(practiceFrame(3));
  t += 2000;
  // o 3o fecha uma volta nova, que e a melhor dele
  const f = practiceFrame(3);
  f.standings[2].lapsCompleted = 6;
  f.standings[2].lastLapMs = 92900;
  f.standings[2].fastestLapMs = 92900;
  c.update(f);
  t += 2000;
  c.update(f);
  await chamar(c);
  const rec = c.status().recent[0];
  assert.equal(rec.type, "improved");
  assert.match(rec.text, /Carla melhora a volta, 1 minuto e 32,9, e está em 3º, a 0,500 do primeiro/);
});

// ---------------------------------------------------------------- lider e ultrapassagem
test("lider novo e ultrapassagem, com os nomes da overlay", async () => {
  const sim = makeSim({ aSpeed: 50, bSpeed: 52, aStart: 100, bStart: 40 });
  const { c, said } = build(sim, { key: "" });
  await run(sim, c, 60, null, { callEvery: 2 }); // a ultrapassagem acontece aos 30 s
  const lead = said.find((x) => /passa|liderança/.test(x));
  assert.ok(lead, "contou a ultrapassagem ou o lider novo");
  assert.match(lead, /Bruno Lima/);
  assert.equal(said.filter((x) => /passa|liderança/.test(x)).length, 1, "uma vez so");
});

test("bandeirada: fala o vencedor", async () => {
  const sim = makeSim({ aSpeed: 50, bSpeed: 50.5, aStart: 100, bStart: 40 });
  const { c } = build(sim, { key: "" });
  await run(sim, c, 80, null, { call: false });
  // ao fim, o primeiro recebe a bandeirada
  sim.step(200);
  const f = sim.frame();
  f.standings[0].raceState = 3;
  c.update(f);
  await chamar(c);
  const rec = c.status().recent.find((r) => r.type === "finish");
  assert.ok(rec);
  assert.match(rec.text, /Bandeirada/);
});

// ---------------------------------------------------------------- nomes
test("o nome falado e o da overlay, limpo para a voz", () => {
  assert.equal(Names.displayName({ name: "ana_souza" }, { firstName: "Ana", lastName: "Souza" }), "Ana Souza");
  assert.equal(Names.displayName({ name: "ana_souza" }, null), "ana_souza");
  assert.equal(Names.displayName({ name: "x" }, { displayName: "Apelido" }), "Apelido");
  assert.equal(Names.spokenName("LeonardoBorges [AM]"), "Leonardo Borges");
  assert.equal(Names.spokenName("Felipe Antunes#1005"), "Felipe Antunes");
  assert.equal(Names.spokenName("HRE_Ducati"), "Ducati");
  assert.equal(Names.spokenName("MAIKON LIMA(AM)"), "Maikon Lima");
});

test("correcao de pronuncia e nome ilegivel vira o numero do carro", async () => {
  const sim = makeSim();
  const { c } = build(sim, {
    key: "",
    config: { on: true, pron: { "Bruno Lima": "Brúno Lima" } },
    nameOf: (e) => (e.name === "ana_souza" ? "####" : "Bruno Lima"),
  });
  await run(sim, c, 215);
  const rec = c.status().recent.find((r) => r.type === "threat");
  assert.ok(rec);
  assert.match(rec.text, /Brúno Lima/);
  assert.match(rec.text, /o carro 7/);
});

// ---------------------------------------------------------------- audio
test("PCM cru do Gemini vira WAV; WAV pronto passa direto", () => {
  const pcm = Buffer.alloc(4800);
  const wav = toWav(pcm, "audio/L16;rate=24000");
  assert.equal(wav.toString("latin1", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.length, 44 + 4800);
  assert.equal(toWav(wav, "audio/wav"), wav);
});

test("tempo de volta falado", () => {
  assert.equal(lapSpoken(118200), "1 minuto e 58,2");
  assert.equal(lapSpoken(58000), "58,0 segundos");
});

test("a chave do painel vale mais que a variavel de ambiente", () => {
  const stored = {};
  const c = createCommentator({ settings: { getSecret: () => stored.k || "", setSecret: (n, v) => (stored.k = v) } });
  process.env.GEMINI_API_KEY = "DO-AMBIENTE-0001";
  try {
    assert.equal(c.status().keyTail, "0001");
    assert.equal(c.status().keyFromEnv, true);
    c.setKey("DO-PAINEL-7777");
    assert.equal(c.status().keyTail, "7777");
    assert.equal(c.status().keyFromEnv, false);
    c.clearKey();
    assert.equal(c.status().keyTail, "0001"); // sem a do painel, volta a reserva
  } finally {
    delete process.env.GEMINI_API_KEY;
  }
});

// ---------------------------------------------------------------- tempo falado e apresentacao
test("tempo abreviado vira por extenso (a voz lia o m como metros)", () => {
  const { spokenText } = require("../server/commentator");
  assert.equal(spokenText("@A melhora com 2m43s"), "@A melhora com 2 minutos e 43");
  assert.equal(spokenText("volta de 1:32.456"), "volta de 1 minuto e 32,456");
  assert.equal(spokenText("fecha 0.4s por volta"), "fecha 0,4 segundos por volta");
  assert.equal(spokenText("faltam 5 min"), "faltam 5 minutos");
  assert.equal(spokenText("@A a 1s de @B"), "@A a 1 segundo de @B");
  // nada de mexer no que nao e tempo
  assert.equal(spokenText("o M4 GT3 e o carro 12"), "o M4 GT3 e o carro 12");
});

test("a IA abrevia o tempo: a fala sai por extenso", async () => {
  let t = 0;
  const { c } = build({ now: () => t }, { generate: async () => "@A melhora sua marca com 2m43s!" });
  const f = practiceFrame(3);
  c.update(f);
  t += 2000;
  f.standings[2].lapsCompleted = 6;
  f.standings[2].lastLapMs = 92900;
  f.standings[2].fastestLapMs = 92900;
  c.update(f);
  await chamar(c);
  const rec = c.status().recent[0];
  assert.match(rec.text, /2 minutos e 43/);
  assert.doesNotMatch(rec.text, /2m43/);
});

test("toda fala comeca pela apresentacao do Cubic Race Coach", async () => {
  let t = 0;
  const { c, said } = build({ now: () => t }, { key: "" });
  c.update(practiceFrame(1));
  t += 2000;
  c.update(practiceFrame(1));
  await chamar(c);
  await chamar(c);
  assert.equal(said.length, 2);
  said.forEach((x) => assert.match(x, /^Aqui é o Cubic Race Coach. /));
});

test("o prompt diz quem ele e e proibe abreviar tempo", () => {
  const { SYSTEM } = require("../server/commentator");
  assert.match(SYSTEM, /Cubic Race Coach/);
  assert.match(SYSTEM, /Nunca abrevie/);
});


// ---------------------------------------------------------------- so o que aconteceu agora
// dois carros; frames montados a mao para controlar a ordem e a distancia
function duelFrame(order, dists, t) {
  return {
    game: "ams2",
    ts: t,
    session: { state: 5, trackLocation: "Pista", trackVariation: "GP", trackLength: TRACK },
    standings: order.map((n, i) => ({ name: n, carNumber: i + 1, carClass: "GT", position: i + 1, lapsCompleted: 2, totalDistance: dists[n], lastLapMs: 60000, speedMs: 50, pitMode: 0, raceState: 2 })),
  };
}
async function duel(steps, opts) {
  let t = 0;
  const { c, said } = build({ now: () => t }, Object.assign({ key: "" }, opts || {}));
  const d = { ana_souza: 6100, "BRUNO_LIMA[AM]": 6080 };
  for (const [ms, order, dist] of steps) {
    const end = t + ms;
    while (t < end) {
      t += 200;
      d.ana_souza += 10;
      d["BRUNO_LIMA[AM]"] += 10;
      if (dist) Object.assign(d, dist(d));
      c.update(duelFrame(order, d, t));
    }
  }
  await chamar(c);
  return said;
}
const AB = ["ana_souza", "BRUNO_LIMA[AM]"];
const BA = ["BRUNO_LIMA[AM]", "ana_souza"];
const lado = (d) => ({ "BRUNO_LIMA[AM]": d.ana_souza + 5 });

test("ultrapassagem confirmada e de agora: conta", async () => {
  const said = await duel([[3000, AB], [3000, BA, lado]]);
  assert.match(said[0], /Bruno Lima (passa Ana Souza|assume a liderança)/);
});

test("troca de posicao que volta atras em menos de 1,2 s nao e ultrapassagem", async () => {
  const said = await duel([[3000, AB], [600, BA, lado], [3000, AB]]);
  assert.doesNotMatch(said[0], /passa|liderança/);
});

test("troca entre carros longe um do outro (box, volta a menos) nao e ultrapassagem", async () => {
  const longe = (d) => ({ "BRUNO_LIMA[AM]": d.ana_souza + 400 });
  const said = await duel([[3000, AB], [3000, BA, longe]]);
  assert.doesNotMatch(said[0], /passa/);
});

test("ultrapassagem de mais de 5 s atras ja nao e contada: sai o que acontece agora", async () => {
  const said = await duel([[3000, AB], [9000, BA, lado]]);
  assert.doesNotMatch(said[0], /passa/);
  assert.match(said[0], /lidera/);
});


// ---------------------------------------------------------------- panorama dos ultimos 90 s
// corrida de dois carros: ana entra no box em boxAt (ms) e sai 20 s depois; bruno passa ana em passAt
async function corrida(totalMs, opts) {
  const o = Object.assign({ boxAt: null, passAt: null }, opts || {});
  let t = 0;
  const { c, said } = build({ now: () => t }, { key: "" });
  const d = { ana_souza: 6100, "BRUNO_LIMA[AM]": 6080 };
  while (t < totalMs) {
    t += 200;
    d.ana_souza += 10;
    d["BRUNO_LIMA[AM]"] += 10;
    const passed = o.passAt != null && t >= o.passAt;
    if (passed) d["BRUNO_LIMA[AM]"] = d.ana_souza + 5;
    const f = duelFrame(passed ? BA : AB, d, t);
    const inBox = o.boxAt != null && t >= o.boxAt && t < o.boxAt + 20000;
    f.standings.forEach((e) => { if (e.name === "ana_souza" && inBox) e.pitMode = 2; });
    c.update(f);
  }
  return { c, said, chamar: () => chamar(c) };
}

test("panorama: o box de 30 s atras entra depois do momento, no passado", async () => {
  const r = await corrida(60000, { boxAt: 30000 });
  await r.chamar();
  assert.match(r.said[0], /^Aqui é o Cubic Race Coach. Ana Souza lidera a corrida.*Há pouco, Ana Souza, o líder, passou pelos boxes.$/);
});

test("panorama: ultrapassagem de 30 s atras nao entra (pode ter mudado)", async () => {
  const r = await corrida(60000, { passAt: 30000 });
  await r.chamar();
  assert.doesNotMatch(r.said[0], /passa|passou|liderança/);
  assert.doesNotMatch(r.said[0], /Há pouco/);
});

test("panorama: o que ja foi contado nao volta", async () => {
  const r = await corrida(60000, { boxAt: 30000 });
  await r.chamar();
  await r.chamar();
  assert.match(r.said[0], /boxes/);
  assert.doesNotMatch(r.said[1], /boxes/);
});

test("o box de agora e o momento, nao o panorama", async () => {
  const r = await corrida(33000, { boxAt: 30000 });
  await r.chamar();
  assert.match(r.said[0], /^Aqui é o Cubic Race Coach. Ana Souza, o líder da prova, entra nos boxes./);
  assert.doesNotMatch(r.said[0], /Há pouco/);
});

// ---------------------------------------------------------------- a corrida so acaba na bandeirada
test("a IA diz que a corrida acabou sem bandeirada: sai a frase-modelo, com a volta que falta", async () => {
  let t = 0;
  const { c, said } = build({ now: () => t }, { generate: async () => "Fim de prova e @A cruza a linha de chegada para vencer a corrida!" });
  const d = { ana_souza: 6100, "BRUNO_LIMA[AM]": 6080 };
  for (let i = 0; i < 20; i++) {
    t += 200;
    const f = duelFrame(AB, d, t);
    f.session.lapsInEvent = 5;
    f.standings.forEach((e) => (e.lapsCompleted = 4)); // o lider esta na volta 5 de 5
    c.update(f);
  }
  await chamar(c);
  assert.doesNotMatch(said.join(" "), /Fim de prova|vencer|linha de chegada/);
  // sem chave na voz: o texto vai para a voz do Windows so se a sintese falhar; aqui conferimos o recente
  const rec = c.status().recent[0];
  assert.match(rec.text, /Ana Souza lidera a corrida.*É a última volta\./);
});

test("o filtro do fim de prova", () => {
  const { falaDoFim } = require("../server/commentator");
  assert.equal(falaDoFim("Fim de prova e @A cruza a linha de chegada para vencer a corrida"), true);
  assert.equal(falaDoFim("@A vem para a vitória"), true);
  assert.equal(falaDoFim("@A ganha uma posição"), false);
  assert.equal(falaDoFim("@A lidera, é a última volta"), false);
});
