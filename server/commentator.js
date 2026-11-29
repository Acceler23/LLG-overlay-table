// server/commentator.js
//
// Comentarista da transmissao: fala sobre a corrida (quem esta em destaque, quem teve problema,
// disputas e quem pode surpreender) com os dados de posicao e volta que o LLG ja recebe. So para a
// transmissao: o engenheiro e o spotter do piloto (server/engineer.js) continuam como estao.
//
// So fala quando e chamado (atalho escolhido no painel ou o botao da tela Transmitir), uma fala
// por chamada, em qualquer sessao.
//
// Como funciona:
//   1. update(data) acompanha cada carro (voltas, ritmo, intervalo para o da frente, boxes) e
//      guarda as "historias" dos ultimos 90 s: lider novo, ultrapassagem, perda de ritmo, carro
//      parado, parada nos boxes, bandeirada. Cada uma tem uma pontuacao.
//   2. call() junta essas historias com as do momento (disputa, ritmo forte; no treino e na
//      classificacao, quem melhorou a volta) e o resumo da sessao, e fala a de maior pontuacao
//      que ainda nao foi dita.
//   3. O texto: com a chave de API, a IA escreve a fala a partir dos FATOS; sem chave, ou se ela
//      demorar ou errar, sai uma frase-modelo. A IA nunca ve nomes: recebe @A e @B e o nome que a
//      overlay mostra (shared/names.js displayName) entra depois, aqui. Assim nunca inventa um nome.
//   4. A voz: com a chave, voz neural; sem ela (ou se falhar), a voz do Windows.
//
// Regra de ouro: nunca cravar quem ganha uma disputa ou uma posicao. Frases de disputa e de
// "pode surpreender" so falam do que os numeros mostram ("vem mais forte", "pode"). Um filtro no
// codigo derruba qualquer fala (da IA ou do modelo) que crave um resultado.

const { createGapTracker } = require("../overlay/shared/gaps");
const Names = require("../overlay/shared/names");

const DEFAULTS = {
  // atalho que chama o comentarista (hotkeys.ps1): codigo da tecla no Windows (VK) + modificadores
  hotkey: { vk: 0x43, ctrl: true, alt: true, shift: false }, // Ctrl+Alt+C
  voice: "Charon", // voz neural (nome da API)
  volume: 90,
  pron: {}, // "como falar este nome": nome mostrado na overlay -> como a voz deve falar
};

// Vozes oferecidas (nome da API, nome para mostrar, como e)
const VOICES = [
  ["Charon", "Rafael", "masculina, informativa"],
  ["Orus", "Bruno", "masculina, firme"],
  ["Fenrir", "Thiago", "masculina, animada"],
  ["Alnilam", "Marcos", "masculina, firme"],
  ["Kore", "Camila", "feminina, firme"],
  ["Zephyr", "Juliana", "feminina, brilhante"],
  ["Sulafat", "Helena", "feminina, calorosa"],
  ["Gacrux", "Beatriz", "feminina, madura"],
];

// Chamado, fala do que aconteceu nos ultimos 5 s (ultrapassagem, box, lider novo...) ou do que
// esta acontecendo agora (disputa, ritmo); sem nada nisso, o resumo da sessao naquele momento.
const RECENT_MS = 5000;
const RECAP_MS = 90000; // e, depois, o lance mais relevante dos ultimos 90 s ainda nao contado
// O panorama fala do que continua valendo depois de 90 s: ritmo (forte ou perdido, que tambem e o
// rastro de uma rodada ou batida), boxes, abandono e, no treino, quem melhorou a volta.
// Ultrapassagem, lider novo e carro parado nao: em 90 s tudo isso pode ter mudado.
const RECAP_TYPES = new Set(["rising", "drop", "pit", "retired", "improved"]);
const PASS_CONFIRM_MS = 1200; // a troca de posicao precisa se manter este tempo
const PASS_MAX_GAP_S = 1.5; // e os dois carros perto um do outro
const SAID_AGAIN_MS = 60000; // a mesma historia so volta depois de 1 min (o resumo pode repetir)
const MIN_LAPS_PACE = 3; // voltas validas para falar de ritmo ou de disputa
const THREAT_GAP_S = 1.2; // disputa: intervalo para o da frente
const THREAT_WIDE_GAP_S = 2.0; // ate aqui, se o intervalo fecha rapido
const THREAT_CLOSING_S = 0.3; // por volta
const PACE_EDGE_S = 0.12; // diferenca de ritmo que conta como "mais forte"
const RISING_EDGE_S = 0.4; // ritmo melhor que o pelotao, por volta
const DROP_FACTOR = 1.07; // volta 7% mais lenta que o normal do carro
const STOPPED_MS = 3; // m/s: abaixo disto e parado
const STOPPED_FOR_S = 4;
const COLLECT_EVERY_MS = 1500;
const AI_TIMEOUT_MS = 7000;
const TTS_TIMEOUT_MS = 15000;
const STORY_TTL_MS = 20000; // uma historia que demorou demais para sair ja nao vale
const MAX_WORDS = 45;
const INTRO = "Aqui é o Cubic Race Coach."; // a primeira fala de cada sessao comeca assim

const TEXT_MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"];
const TTS_MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts"];
const API = "https://generativelanguage.googleapis.com/v1beta/models";

// ---------------------------------------------------------------- regra de ouro
// Cravar o resultado: "vai passar", "vai ganhar", "com certeza"...
// (lookarounds com \p{L} no lugar de \b: o \b do JS nao entende acento, e "vencerá" escapava)
const CRAVA = [
  /(?<!\p{L})(vai|vao|vão|ira|irá|iria|deve|devera|deverá)\s+(?:certamente\s+|com certeza\s+)?(passar|ultrapassar|ganhar|vencer|levar|conseguir|perder)(?!\p{L})/iu,
  /(?<!\p{L})(vencera|vencerá|ganhara|ganhará|ultrapassara|ultrapassará|perdera|perderá)(?!\p{L})/iu,
  /(?<!\p{L})(certeza|certamente|garantid|garante|inevit|sem duvida|sem dúvida|fatalmente|decidid)/iu,
  /(?<!\p{L})(sera|será|vai ser)\s+(o\s+)?(vencedor|campeao|campeão)(?!\p{L})/iu,
];
// Nas historias de previsao (disputa, ritmo forte) nem o presente "vence"/"ganha" vale.
const CRAVA_ESTRITO = [/(?<!\p{L})(venc(e|er|eu)|ganh(a|ar|ou)|leva a vitoria|leva a vitória)(?!\p{L})/iu];

function crava(text, strict) {
  const t = String(text || "");
  return CRAVA.some((r) => r.test(t)) || (strict && CRAVA_ESTRITO.some((r) => r.test(t)));
}

// Falar do fim da corrida so na historia da bandeirada. A IA ja disse "fim de prova, vence a
// corrida" num resumo com uma volta pela frente.
const FIM = /(?<!\p{L})(fim de (prova|corrida)|bandeirada|bandeira quadriculada|linha de chegada|venc(e|er|eu|edor|era|erá)|ganh(a|ar|ou) a (prova|corrida)|vit[oó]ria|encerr\p{L}*|termin(a|ou) a (prova|corrida)|(prova|corrida) (acabou|terminou))(?!\p{L})/iu;
function falaDoFim(text) {
  return FIM.test(String(text || ""));
}

// ---------------------------------------------------------------- numeros falados
const num = (v, casas) => Number(v).toFixed(casas).replace(".", ",");
function lapSpoken(ms) {
  const s = ms / 1000;
  const min = Math.floor(s / 60);
  const sec = s - min * 60;
  return min === 0 ? `${num(sec, 1)} segundos` : `${min} minuto${min > 1 ? "s" : ""} e ${num(sec, 1)}`;
}
// diferenca de tempo por extenso: "0,4 segundo", "1,2 segundos"
function secSpoken(sec, casas) {
  const v = Math.abs(Number(sec));
  return `${num(v, casas)} segundo${v < 2 ? "" : "s"}`;
}

// O texto vai para a voz: tempo abreviado vira por extenso. A voz lia o "m" de "2m43s" como
// metros. Nao ha distancias nas falas, entao "m" depois de numero e sempre minuto.
// Aplicado antes de trocar @A/@B pelos nomes, para nao mexer num nome com numero.
const SEM_LETRA_ANTES = "(?<![\\p{L}\\d])";
const SEM_LETRA_DEPOIS = "(?![\\p{L}\\d])";
function minSeg(mi, s, f) {
  const m = Number(mi);
  const sec = `${Number(s)}${f ? "," + f : ""}`;
  return `${m} minuto${m === 1 ? "" : "s"} e ${sec}`;
}
function spokenText(text) {
  let t = String(text || "");
  // 2:43.5 / 2:43,5
  t = t.replace(/(?<![\d:])(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?(?![\d:])/g, (m, mi, s, f) => minSeg(mi, s, f));
  // 2m43s / 2m 43,5s / 2min43 / 2 min e 43 s
  t = t.replace(new RegExp(`${SEM_LETRA_ANTES}(\\d{1,2})\\s*(?:min|m)\\.?\\s*(?:e\\s+)?(\\d{1,2})(?:[.,](\\d{1,3}))?\\s*(?:s|seg)?\\.?${SEM_LETRA_DEPOIS}`, "giu"), (m, mi, s, f) => minSeg(mi, s, f));
  // 3m / 3 min sozinhos
  t = t.replace(new RegExp(`${SEM_LETRA_ANTES}(\\d+)\\s*(?:min|m)\\.?${SEM_LETRA_DEPOIS}`, "giu"), (m, n) => `${n} minuto${Number(n) === 1 ? "" : "s"}`);
  // 0,4s / 1.2 s / 3seg
  t = t.replace(new RegExp(`${SEM_LETRA_ANTES}(\\d+)(?:[.,](\\d+))?\\s*(?:s|seg)\\.?${SEM_LETRA_DEPOIS}`, "giu"), (m, i, f) => `${i}${f ? "," + f : ""} segundo${!f && Number(i) === 1 ? "" : "s"}`);
  // decimal com ponto: a voz le "ponto"
  t = t.replace(/(\d)\.(\d)/g, "$1,$2");
  return t;
}
const ordinal = (n) => `${n}º`;

const median = (list) => {
  const a = list.slice().sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// ---------------------------------------------------------------- WAV
function pcmToWav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Gemini devolve PCM cru (audio/L16;rate=24000); a conta Cubic devolve WAV. Aceita os dois.
function toWav(buf, mime) {
  if (buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF") return buf;
  const m = /rate=(\d+)/.exec(mime || "");
  return pcmToWav(buf, m ? Number(m[1]) : 24000);
}

function scaleWav(wav, volume) {
  const v = Math.max(0, Math.min(100, volume)) / 100;
  if (v >= 0.99) return wav;
  const out = Buffer.from(wav);
  for (let i = 44; i + 1 < out.length; i += 2) out.writeInt16LE(Math.round(out.readInt16LE(i) * v), i);
  return out;
}

const wavMs = (wav) => (wav.length > 44 ? Math.round(((wav.length - 44) / (wav.readUInt32LE(28) || 48000)) * 1000) : 0);

// Toca um WAV pelo Windows (SoundPlayer) e resolve quando acaba. O caminho vai por variavel de ambiente.
function playWavFile(wav) {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { spawn } = require("child_process");
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve();
    const file = path.join(os.tmpdir(), `llg-comentarista-${process.pid}-${Date.now()}.wav`);
    try {
      fs.writeFileSync(file, wav);
    } catch (_) {
      return resolve();
    }
    const done = () => {
      try {
        fs.unlinkSync(file);
      } catch (_) {}
      resolve();
    };
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(New-Object Media.SoundPlayer $env:LLG_WAV).PlaySync()"], {
      windowsHide: true,
      stdio: "ignore",
      env: Object.assign({}, process.env, { LLG_WAV: file }),
    });
    child.on("exit", done);
    child.on("error", done);
    setTimeout(done, wavMs(wav) + 8000); // o PowerShell nao respondeu
  });
}

// ---------------------------------------------------------------- chamadas de rede (injetaveis nos testes)
async function postJson(url, key, body, timeoutMs, fetchImpl) {
  const res = await (fetchImpl || fetch)(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let json = null;
  try {
    json = await res.json();
  } catch (_) {}
  if (!res.ok) {
    const msg = (json && json.error && json.error.message) || `HTTP ${res.status}`;
    const e = new Error(msg);
    e.status = res.status;
    throw e;
  }
  return json;
}

async function aiText(key, system, user, fetchImpl) {
  let last = null;
  for (const model of TEXT_MODELS) {
    try {
      const j = await postJson(
        `${API}/${model}:generateContent`,
        key,
        {
          system_instruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { maxOutputTokens: 200, thinkingConfig: { thinkingLevel: "low" } },
        },
        AI_TIMEOUT_MS,
        fetchImpl
      );
      const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      const text = parts.map((p) => p.text || "").join(" ").trim();
      if (text) return text;
      last = new Error("sem texto");
    } catch (err) {
      last = err;
      if (err.status === 400 || err.status === 401 || err.status === 403) break; // chave errada: nao adianta insistir
    }
  }
  throw last || new Error("sem resposta");
}

async function aiVoice(key, text, voice, fetchImpl) {
  let last = null;
  const t0 = Date.now();
  for (const model of TTS_MODELS) {
    const left = TTS_TIMEOUT_MS - (Date.now() - t0);
    if (left < 3000) break;
    try {
      const j = await postJson(
        `${API}/${model}:generateContent`,
        key,
        {
          contents: [{ parts: [{ text }] }],
          generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        },
        left,
        fetchImpl
      );
      const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      const p = parts.find((x) => x.inlineData && x.inlineData.data);
      if (p) {
        const wav = toWav(Buffer.from(p.inlineData.data, "base64"), p.inlineData.mimeType);
        if (wav.length > 44) return wav;
      }
      last = new Error("sem audio");
    } catch (err) {
      last = err;
      if (err.status === 400 || err.status === 401 || err.status === 403) break;
    }
  }
  throw last || new Error("sem resposta");
}

// ---------------------------------------------------------------- instrucao da IA
const SYSTEM = `Voce e o Cubic Race Coach, comentarista de transmissao de automobilismo (simulador), em portugues do Brasil, falando ao vivo. \
Escreva UMA fala curta (1 ou 2 frases, no maximo 35 palavras), natural, de quem narra.

Regras, sem excecao:
- Use so os fatos recebidos. Nunca invente numeros, voltas, motivos ou nomes. Nao fale de bandeira, safety car, \
acidente, chuva ou direcao de prova se isso nao estiver nos fatos.
- Os pilotos vem como "@A", "@B" e "@C". Escreva esses marcadores exatamente assim (o nome entra depois). Nunca escreva nomes.
- NUNCA cravar resultado: nao diga quem vai passar, vai ganhar ou vai vencer, nem use "certeza", "garantido" ou "inevitavel". \
Fale de quem "vem mais forte", "tem ritmo melhor", "esta perto", "pode" ou "a pressao aumenta". A disputa fica aberta.
- Se o fato diz que o da frente tem ritmo melhor, diga que ele segura a posicao; nao preveja o fim da disputa.
- A corrida so acabou quando o evento e "bandeirada". Fora disso ela esta em andamento: nunca diga que acabou, \
que alguem venceu, cruzou a linha de chegada ou recebeu a bandeirada.
- Nao descreva como a manobra aconteceu (por dentro, por fora, na freada, mergulho): os fatos nao dizem. \
Nada de exagero ("espetacular", "pegando fogo"): diga o que aconteceu, com a emocao de quem narra.
- O texto sera lido em voz alta: escreva os tempos por extenso, como vem nos fatos ("2 minutos e 43,5", "0,4 segundo"). \
Nunca abrevie: nada de "m", "min", "s", "seg" nem "2:43". Numero decimal com virgula.
- Responda so com a fala, sem aspas, sem markdown.`;

// ---------------------------------------------------------------- o comentarista
function createCommentator(opts) {
  const o = opts || {};
  const settings = o.settings;
  const nameOf = o.nameOf || ((e) => e.name);
  const clock = o.now || Date.now;
  const say = o.say || (() => {}); // voz do Windows (reserva)
  const playWav = o.playWav || playWavFile;
  const fetchImpl = o.fetch;
  const synth = o.synthesize || ((key, text, voice) => aiVoice(key, text, voice, fetchImpl));
  const generate = o.generate || ((key, system, user) => aiText(key, system, user, fetchImpl));

  let cfg = Object.assign({}, DEFAULTS, (o.config) || {});
  delete cfg.on; // versoes antigas: liga/desliga e frequencia do modo automatico
  delete cfg.freq;
  cfg.pron = Object.assign({}, cfg.pron || {});
  let sessionKey = null;
  let S = null;
  const gaps = createGapTracker();
  let lastCollect = 0;
  let busy = false;
  let lastError = null;
  let lastSess = null; // session da ultima atualizacao (para o resumo)
  let pending = []; // historias recentes: { story, at }
  const recent = []; // ultimas falas, para o painel
  const said = new Map(); // chave da historia -> { at, snap }

  const envKey = () => String(process.env.COMMENTATOR_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  const savedKey = () => (settings && settings.getSecret ? settings.getSecret("commentatorKey") : "") || "";
  // a chave colada no painel vale primeiro; a variavel de ambiente e so a reserva
  const getKey = () => savedKey() || envKey();

  function fresh() {
    return { cars: new Map(), leader: null, finishSaid: false, order: [], trackLength: 0, startedAt: clock(), passCand: new Map() };
  }

  function car(name) {
    let c = S.cars.get(name);
    if (!c) {
      c = { name, laps: [], lapsSeen: 0, lastMs: null, pitted: false, pitAt: -1e9, wasPit: false, pos: null, prevPos: null, gapHist: [], stoppedSince: null, stoppedSaid: -1e9, retiredSaid: false, lastLapAt: 0, entry: null };
      S.cars.set(name, c);
    }
    return c;
  }

  const isPit = (e) => (e.pitMode || 0) !== 0;
  const isOut = (e) => e.raceState >= 4 && e.raceState <= 6;
  const isSafety = (e) => String(e.carClass || "").toLowerCase() === "safetycar" || /safety/i.test(String(e.carName || ""));

  // media das ultimas 3 voltas validas (sem as lentas demais: bandeira, rodada)
  function pace(c) {
    if (c.laps.length < MIN_LAPS_PACE) return null;
    const all = c.laps.map((l) => l.ms);
    const med = median(all);
    const last = c.laps.slice(-3).map((l) => l.ms).filter((ms) => ms <= med * 1.1);
    if (last.length < 2) return null;
    return last.reduce((a, b) => a + b, 0) / last.length / 1000;
  }

  // ---------------------------------------------------------------- acompanhamento
  function track(data, list, t) {
    const sess = data.session || {};
    S.trackLength = Number(sess.trackLength) || S.trackLength;
    gaps.update(list, data.ts || t);
    const order = list.slice().sort((a, b) => (a.position || 99) - (b.position || 99));
    S.order = order;
    const events = [];
    order.forEach((e, i) => {
      const c = car(e.name);
      c.entry = e;
      c.prevPos = c.pos;
      c.pos = e.position;
      const inPit = isPit(e);
      if (inPit) {
        c.pitted = true;
        c.pitAt = t;
      }
      if (inPit && !c.wasPit && !isOut(e) && e.raceState !== 3) events.push({ type: "pitIn", name: e.name, leader: e.position === 1 });
      c.wasPit = inPit;

      // volta fechada: o tempo so conta se o carro nao passou pelo box nela. O jogo as vezes
      // sobe o numero da volta um instante antes do tempo: espera o tempo mudar (ou 1,5 s).
      const laps = Number(e.lapsCompleted) || 0;
      if (laps > c.lapsSeen) {
        c.awaiting = laps === c.lapsSeen + 1 ? { n: laps, at: t, prevMs: c.lastMs, pitted: c.pitted } : null;
        c.lapsSeen = laps;
        c.pitted = false;
      }
      if (c.awaiting) {
        const ms = Number(e.lastLapMs);
        const w = c.awaiting;
        if (ms > 0 && (ms !== w.prevMs || t - w.at >= 1500)) {
          c.awaiting = null;
          c.lastMs = ms;
          if (!w.pitted && !isOut(e)) {
            c.laps.push({ n: w.n, ms });
            const ahead = i > 0 ? order[i - 1] : null;
            if (ahead && ahead.carClass === e.carClass) {
              const g = gaps.gap(e.name, ahead.name, S.trackLength);
              if (g && typeof g.sec === "number") c.gapHist.push({ n: w.n, ahead: ahead.name, sec: g.sec });
              if (c.gapHist.length > 8) c.gapHist.shift();
            }
            c.lastLapAt = t;
            events.push({ type: "lap", name: e.name, ms });
          }
        } else if (t - w.at > 8000) c.awaiting = null;
      }

      // carro parado na pista
      if ((e.speedMs || 0) < STOPPED_MS && !inPit && !isOut(e) && e.raceState !== 3 && laps >= 1) {
        if (c.stoppedSince == null) c.stoppedSince = t;
      } else c.stoppedSince = null;
      if (isOut(e) && !c.retiredSaid && laps >= 1) {
        c.retiredSaid = true;
        events.push({ type: "retired", name: e.name });
      }
    });

    // lider novo e ultrapassagens (so entre carros na pista, sem box recente)
    const lead = order.find((e) => e.position === 1);
    if (lead) {
      // lider novo so conta se continuar na frente por PASS_CONFIRM_MS: comparado sempre com o
      // ultimo lider confirmado, para uma oscilacao de posicao no jogo nao virar "lider novo"
      if (!S.leader) S.leader = lead.name;
      if (lead.name === S.leader) S.leadCand = null;
      else if (!S.leadCand || S.leadCand.name !== lead.name) S.leadCand = { name: lead.name, from: S.leader, at: t };
      else if (t - S.leadCand.at >= PASS_CONFIRM_MS) {
        const c = S.cars.get(lead.name);
        if (S.lapsStarted && c && t - c.pitAt > 25000 && !isPit(lead) && lead.raceState !== 3) events.push({ type: "lead", name: lead.name, from: S.leader });
        S.leader = lead.name;
        S.leadCand = null;
      }
    }
    order.forEach((e) => {
      const c = S.cars.get(e.name);
      if (!c || c.prevPos == null || c.pos >= c.prevPos || e.raceState === 3) return;
      // subiu: quem estava logo na frente e agora esta logo atras
      const behindNow = order.find((x) => x.position === c.pos + 1);
      const b = behindNow && S.cars.get(behindNow.name);
      if (!b || b.prevPos == null || b.pos <= b.prevPos) return;
      if (isPit(e) || isPit(behindNow) || t - c.pitAt < 25000 || t - b.pitAt < 25000) return;
      if (e.carClass !== behindNow.carClass || c.pos - c.prevPos !== -1) return;
      // ainda nao e ultrapassagem: so conta se a troca se mantiver (abaixo)
      const k = `${e.name}|${behindNow.name}`;
      // a troca voltou atras antes de confirmar: as duas se anulam
      const back = `${behindNow.name}|${e.name}`;
      if (S.passCand.has(back)) S.passCand.delete(back);
      else if (!S.passCand.has(k)) S.passCand.set(k, { name: e.name, other: behindNow.name, at: t });
    });
    // Ultrapassagem confirmada: a troca se manteve por PASS_CONFIRM_MS e os dois carros estao
    // perto um do outro na pista. Uma troca que volta atras (posicao oscilando no jogo) ou entre
    // carros longe (ciclo de box, carro com volta a menos) nao e ultrapassagem.
    S.passCand.forEach((p, k) => {
      const a = S.cars.get(p.name);
      const b = S.cars.get(p.other);
      if (!a || !b || a.pos == null || b.pos == null || a.pos > b.pos || t - p.at > PASS_CONFIRM_MS * 3) return S.passCand.delete(k);
      if (t - p.at < PASS_CONFIRM_MS) return;
      S.passCand.delete(k);
      if (b.pos !== a.pos + 1) return;
      const g = gaps.gap(p.other, p.name, S.trackLength);
      if (!g || typeof g.sec !== "number" || g.sec > PASS_MAX_GAP_S) return;
      events.push({ type: "pass", name: p.name, other: p.other, pos: a.pos });
    });
    if (!S.lapsStarted && order.some((e) => (e.lapsCompleted || 0) >= 1)) S.lapsStarted = true;
    return events;
  }

  // ---------------------------------------------------------------- historias
  // treino e classificacao: a ordem e pela melhor volta, entao ultrapassagem e disputa nao existem.
  // Conta quem melhorou a volta entre os primeiros e quem parou na pista.
  function practiceStories(events, t) {
    const out = [];
    const leader = S.order.find((e) => e.position === 1);
    const best0 = leader && Number(leader.fastestLapMs) > 0 ? Number(leader.fastestLapMs) : null;
    events.forEach((ev) => {
      if (ev.type !== "lap") return;
      const c = S.cars.get(ev.name);
      const e = c && c.entry;
      if (!e || !(Number(e.fastestLapMs) > 0) || ev.ms > Number(e.fastestLapMs) || e.position > 8) return;
      const top = e.position === 1;
      const diff = best0 && !top ? (ev.ms - best0) / 1000 : null;
      out.push({
        type: "improved",
        key: `improved:${ev.name}:${ev.ms}`,
        score: top ? 75 : 66 - e.position * 2,
        who: { A: ev.name },
        facts: { evento: "melhorou a propria melhor volta", volta: lapSpoken(ev.ms), posicao: e.position, atras_do_primeiro: diff == null ? null : secSpoken(diff, 3) },
        tpl: top
          ? `@A melhora e lidera, com ${lapSpoken(ev.ms)}.`
          : `@A melhora a volta, ${lapSpoken(ev.ms)}, e está em ${ordinal(e.position)}${diff != null ? `, a ${num(diff, 3)} do primeiro` : ""}.`,
        past: `@A melhorou a volta para ${lapSpoken(ev.ms)}${top ? " e assumiu a ponta" : `, ${ordinal(e.position)} na tabela`}.`,
      });
    });
    S.cars.forEach((c) => {
      if (c.stoppedSince != null && t - c.stoppedSince >= STOPPED_FOR_S * 1000 && t - c.stoppedSaid > 120000) {
        c.stoppedSaid = t;
        out.push({ type: "stopped", key: `stop:${c.name}:${c.lapsSeen}`, score: 85, who: { A: c.name }, facts: { evento: "carro parado na pista" }, tpl: "Atenção, @A parado na pista." });
      }
    });
    return out;
  }

  // o resumo da sessao: sempre ha o que dizer quando chamado
  function summary(sess) {
    const order = S.order.filter((e) => !isSafety(e));
    const [a, b, c] = order;
    if (!a) return null;
    const st = Number(sess.state);
    if (st === 4) {
      return {
        type: "summary",
        key: "summary",
        score: 30,
        who: b ? { A: a.name, B: b.name } : { A: a.name },
        facts: { evento: "volta de formacao, a largada vem ai", pole: "A", segundo: b ? "B" : null },
        tpl: `Volta de formação. @A larga na frente${b ? `, com @B em segundo` : ""}.`,
      };
    }
    if (st === 5) {
      const g = b ? gaps.gap(b.name, a.name, S.trackLength) : null;
      const gs = g && typeof g.sec === "number" ? g.sec : null;
      // voltas que faltam: o jogo nem sempre manda (lapsLeft vem vazio); sai das voltas do evento e
      // das voltas completas do lider. Sem isso a IA nao sabe em que ponto da prova esta.
      const total = Number(sess.lapsInEvent) > 0 ? Number(sess.lapsInEvent) : null;
      const done = Number(a.lapsCompleted) || 0;
      const left = Number(sess.lapsLeft) > 0 ? Number(sess.lapsLeft) : total ? Math.max(1, total - done) : null;
      const min = !left && Number(sess.timeRemainingSec) > 0 ? Math.ceil(Number(sess.timeRemainingSec) / 60) : null; // corrida por tempo
      const falta = left === 1 ? "É a última volta" : left ? `Faltam ${left} voltas` : min ? `Faltam ${min} minuto${min > 1 ? "s" : ""}` : null;
      return {
        type: "summary",
        key: "summary",
        score: 30,
        who: b ? { A: a.name, B: b.name } : { A: a.name },
        facts: {
          evento: "resumo da corrida EM ANDAMENTO (ninguem recebeu a bandeirada)",
          lider: "A",
          segundo: b ? "B" : null,
          intervalo: gs == null ? null : secSpoken(gs, 1),
          volta_do_lider: total ? `${Math.min(total, done + 1)} de ${total}` : null,
          voltas_restantes: left,
          ultima_volta: left === 1,
          minutos_restantes: min,
        },
        tpl: `@A lidera a corrida${b && gs != null ? `, com @B a ${num(gs, 1)} segundos` : b ? ", com @B em segundo" : ""}${falta ? `. ${falta}` : ""}.`,
      };
    }
    const ms = (e) => (e && Number(e.fastestLapMs) > 0 ? Number(e.fastestLapMs) : null);
    const quali = Number(sess.state) === 3;
    const nome = quali ? "a classificação" : "o treino";
    const doNome = quali ? "da classificação" : "do treino";
    if (!ms(a)) return { type: "summary", key: "summary", score: 30, who: { A: a.name }, facts: { evento: `inicio ${doNome}, ainda sem voltas` }, tpl: `Começa ${nome}, ainda sem tempos. @A aparece na frente.` };
    const d = (e) => (ms(e) ? num((ms(e) - ms(a)) / 1000, 3) : null);
    const who = { A: a.name };
    if (b && ms(b)) who.B = b.name;
    if (c && ms(c)) who.C = c.name;
    const min = Number(sess.timeRemainingSec) > 0 ? Math.ceil(Number(sess.timeRemainingSec) / 60) : null;
    const comTempo = order.filter((e) => ms(e)).length;
    return {
      type: "summary",
      key: "summary",
      score: 30,
      who,
      facts: {
        evento: `resumo ${doNome}`,
        melhor_volta_de_A: lapSpoken(ms(a)),
        B_atras_de_A: who.B ? secSpoken((ms(b) - ms(a)) / 1000, 3) : null,
        C_atras_de_A: who.C ? secSpoken((ms(c) - ms(a)) / 1000, 3) : null,
        pilotos_com_tempo: comTempo,
        pilotos_na_sessao: order.length,
        minutos_restantes: min,
      },
      tpl:
        `@A lidera ${nome} com ${lapSpoken(ms(a))}.${who.B ? ` @B está a ${d(b)}` : ""}${who.C ? ` e @C a ${d(c)}` : ""}${who.B ? "." : ""}` +
        (min ? ` Faltam ${min} minuto${min > 1 ? "s" : ""}.` : ""),
    };
  }

  function stories(events, t) {
    const out = [];
    const byName = (n) => S.cars.get(n);

    events.forEach((ev) => {
      const c = byName(ev.name);
      if (ev.type === "lead") out.push({ type: "lead", key: `lead:${ev.name}`, score: 90, who: { A: ev.name, B: ev.from }, facts: { evento: "lider novo" }, tpl: "@A assume a liderança da prova!" });
      if (ev.type === "pass") {
        out.push({
          type: "pass",
          key: `pass:${ev.name}|${ev.other}`,
          score: ev.pos <= 3 ? 78 : ev.pos <= 6 ? 62 : 48,
          who: { A: ev.name, B: ev.other },
          facts: { evento: "ultrapassagem consumada", nova_posicao_de_A: ev.pos },
          tpl: `@A passa @B e sobe para ${ordinal(ev.pos)}.`,
        });
      }
      if (ev.type === "retired") out.push({ type: "retired", key: `ret:${ev.name}`, score: 80, who: { A: ev.name }, facts: { evento: "abandono" }, tpl: "@A abandona a prova.", past: "@A abandonou a prova." });
      if (ev.type === "pitIn") {
        out.push({
          type: "pit",
          key: `pit:${ev.name}:${(c && c.lapsSeen) || 0}`,
          score: ev.leader ? 62 : 36,
          who: { A: ev.name },
          facts: { evento: "entrou nos boxes", e_o_lider: !!ev.leader },
          tpl: ev.leader ? "@A, o líder da prova, entra nos boxes." : "@A entra nos boxes.",
          past: ev.leader ? "@A, o líder, passou pelos boxes." : "@A passou pelos boxes.",
        });
      }
      if (ev.type === "lap" && c) {
        const prev = c.laps.slice(0, -1).map((l) => l.ms);
        if (prev.length >= MIN_LAPS_PACE) {
          const med = median(prev);
          if (ev.ms >= med * DROP_FACTOR) {
            const top = c.pos <= 5;
            out.push({
              type: "drop",
              key: `drop:${ev.name}:${c.lapsSeen}`,
              score: top ? 66 : 52,
              who: { A: ev.name },
              facts: { evento: "perdeu ritmo", volta: lapSpoken(ev.ms), volta_normal: lapSpoken(med), perdeu: secSpoken((ev.ms - med) / 1000, 1), posicao: c.pos },
              tpl: `@A perdeu ritmo: volta de ${lapSpoken(ev.ms)}, ${num((ev.ms - med) / 1000, 1)} segundos mais lenta que o normal dele.`,
              past: `@A perdeu ritmo, com uma volta ${num((ev.ms - med) / 1000, 1)} segundos mais lenta que o normal dele.`,
            });
          }
        }
      }
    });

    // carro parado
    S.cars.forEach((c) => {
      if (c.stoppedSince != null && t - c.stoppedSince >= STOPPED_FOR_S * 1000 && t - c.stoppedSaid > 120000) {
        c.stoppedSaid = t;
        out.push({ type: "stopped", key: `stop:${c.name}:${c.lapsSeen}`, score: 85, who: { A: c.name }, facts: { evento: "carro parado na pista" }, tpl: "Atenção, @A parado na pista." });
      }
    });

    // bandeirada
    const winner = S.order.find((e) => e.position === 1 && e.raceState === 3);
    if (winner && !S.finishSaid) {
      S.finishSaid = true;
      out.push({ type: "finish", key: "finish", score: 95, who: { A: winner.name }, facts: { evento: "bandeirada, vencedor da corrida" }, tpl: "Bandeirada! @A vence a corrida." });
    }

    // disputa: pares seguidos da mesma classe
    for (let i = 1; i < S.order.length; i++) {
      const ahead = S.order[i - 1];
      const behind = S.order[i];
      if (ahead.carClass !== behind.carClass || isPit(ahead) || isPit(behind) || isOut(ahead) || isOut(behind) || ahead.raceState === 3) continue;
      const ca = byName(ahead.name);
      const cb = byName(behind.name);
      if (!ca || !cb || t - ca.pitAt < 40000 || t - cb.pitAt < 40000) continue;
      const pa = pace(ca);
      const pb = pace(cb);
      if (pa == null || pb == null) continue;
      const g = gaps.gap(behind.name, ahead.name, S.trackLength);
      if (!g || typeof g.sec !== "number") continue;
      const hist = cb.gapHist.filter((h) => h.ahead === ahead.name).slice(-3);
      if (hist.length < 2) continue;
      const closing = (hist[0].sec - hist[hist.length - 1].sec) / (hist[hist.length - 1].n - hist[0].n || 1);
      if (!(g.sec <= THREAT_GAP_S || (g.sec <= THREAT_WIDE_GAP_S && closing >= THREAT_CLOSING_S))) continue;
      const edge = pa - pb; // > 0: o de tras e mais rapido
      const strong = edge >= PACE_EDGE_S && closing > 0.05 ? "behind" : edge <= -PACE_EDGE_S ? "ahead" : "even";
      const gs = num(g.sec, 1);
      const tpl =
        strong === "behind"
          ? `@B está colado em @A, a ${gs} segundos, e vem mais forte nas últimas voltas${closing > 0.1 ? `, fechando ${num(closing, 1)} por volta` : ""}. A pressão aumenta.`
          : strong === "ahead"
          ? `@A segura @B a ${gs} segundos e tem ritmo melhor nas últimas voltas.`
          : `@B e @A estão separados por ${gs} segundos, com ritmo parecido. A disputa está aberta.`;
      out.push({
        type: "threat",
        strict: true,
        key: `threat:${ahead.name}|${behind.name}`,
        snap: { gap: g.sec, strong },
        score: 58 + Math.max(0, (THREAT_GAP_S - g.sec) * 18) + (strong !== "even" ? 6 : 0) + (behind.position <= 4 ? 6 : 0),
        who: { A: ahead.name, B: behind.name },
        facts: {
          evento: "disputa por posicao (nada foi decidido)",
          posicao_de_A: ahead.position,
          posicao_de_B: behind.position,
          intervalo: secSpoken(g.sec, 1),
          B_fecha_por_volta: secSpoken(closing, 1),
          ritmo_B_melhor_que_A_por_volta: secSpoken(edge, 2),
          quem_vem_mais_forte: strong === "behind" ? "B" : strong === "ahead" ? "A" : "ninguem, ritmo parecido",
          voltas_analisadas: hist.length + 1,
        },
        tpl,
      });
    }

    // ritmo forte (quem pode surpreender) e lider que abre
    const paced = [];
    S.cars.forEach((c) => {
      const e = c.entry;
      if (!e || isPit(e) || isOut(e) || e.raceState === 3 || isSafety(e)) return;
      const p = pace(c);
      if (p != null) paced.push({ c, e, p });
    });
    if (paced.length >= 6) {
      const ref = median(paced.map((x) => x.p));
      paced.forEach(({ c, e, p }) => {
        if (e.position < 3 || ref - p < RISING_EDGE_S || t - c.pitAt < 60000) return;
        out.push({
          type: "rising",
          strict: true,
          key: `rising:${c.name}`,
          snap: { pos: e.position },
          score: 50 + Math.min(14, (ref - p) * 10),
          who: { A: c.name },
          facts: { evento: "ritmo forte", posicao: e.position, melhor_que_a_media_do_pelotao_por_volta: secSpoken(ref - p, 1), voltas_analisadas: 3 },
          tpl: `@A vem forte: ${num(ref - p, 1)} segundos por volta melhor que a média do pelotão nas últimas voltas, e está em ${ordinal(e.position)}. Pode surpreender se mantiver o ritmo.`,
        });
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- escolha e fala
  function repeated(s, t) {
    if (s.type === "summary") return false; // o resumo muda com a sessao: pode repetir
    const prev = said.get(s.key);
    if (!prev) return false;
    if (s.type === "threat" || s.type === "rising") {
      // so repete se algo mudou: intervalo, quem vem mais forte, posicao
      const a = prev.snap || {};
      const b = s.snap || {};
      const changed = a.strong !== b.strong || Math.abs((a.gap || 0) - (b.gap || 0)) >= 0.4 || a.pos !== b.pos;
      return !changed || t - prev.at < SAID_AGAIN_MS / 2;
    }
    return t - prev.at < SAID_AGAIN_MS;
  }

  function spokenOf(name) {
    const c = S.cars.get(name);
    const e = c && c.entry;
    const shown = e ? nameOf(e) : name;
    const manual = cfg.pron[shown];
    if (manual && String(manual).trim()) return String(manual).trim();
    const sp = Names.spokenName(shown);
    if (sp && /\p{L}{2,}/u.test(sp)) return sp;
    return e && e.carNumber != null ? `o carro ${e.carNumber}` : sp || shown;
  }

  function fill(text, who) {
    let ok = true;
    const out = String(text).replace(/@([A-Z])/g, (m, k) => {
      if (!who[k]) {
        ok = false;
        return m;
      }
      return spokenOf(who[k]);
    });
    return ok ? out : null;
  }

  // recap: a historia aconteceu ha `ago` segundos; conta no passado, comecando por "Ha pouco"
  async function compose(story, key, ago) {
    // no panorama, o lance vai no passado ("Ha pouco, @A passou pelos boxes"); o ritmo forte, que vale
    // para as ultimas voltas, fica como esta
    const recapPast = ago != null && story.past;
    const tpl = recapPast ? `Há pouco, ${story.past}` : story.tpl;
    const template = fill(tpl, story.who);
    if (!key) return template;
    try {
      const marks = Object.keys(story.who).map((k) => `@${k}`);
      const quando =
        ago == null
          ? ""
          : recapPast
          ? `\nIsto aconteceu ha ${ago} segundos: conte no passado, em UMA frase curta, comecando com "Há pouco".`
          : "\nE o ritmo das ultimas voltas: UMA frase curta.";
      const user = `Tipo: ${story.type}\nFatos (JSON):\n${JSON.stringify(story.facts)}\nUse ${marks.length > 1 ? `${marks.slice(0, -1).join(", ")} e ${marks[marks.length - 1]}` : marks[0]}.${quando}`;
      const raw = await generate(key, SYSTEM, user);
      const clean = spokenText(raw.replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim()); // "2m43s" vira "2 minutos e 43"
      const needs = Object.keys(story.who).filter((k) => new RegExp(`@${k}`).test(story.tpl));
      const unknown = (clean.match(/@([A-Z])/g) || []).some((m) => !story.who[m[1]]);
      const words = clean.split(/\s+/).length;
      if (!clean || unknown || words > MAX_WORDS || !needs.every((k) => clean.includes(`@${k}`)) || crava(clean, story.strict)) return template;
      if (story.type !== "finish" && falaDoFim(clean)) return template; // fim de prova so na bandeirada
      return fill(clean, story.who) || template;
    } catch (err) {
      lastError = `texto: ${err.message}`;
      return template;
    }
  }

  // Uma fala: apresentacao, o momento e (se houver) o que foi relevante nos ultimos 90 s.
  // now e recap sao historias; recap pode ser null. Os dois textos saem juntos numa voz so.
  async function speak(now, recap, recapAgo) {
    busy = true;
    const born = clock();
    try {
      const key = getKey();
      const [a, b] = await Promise.all([compose(now, key, null), recap ? compose(recap, key, recapAgo) : Promise.resolve(null)]);
      const partA = a && !crava(a, now.strict) ? a : null;
      const partB = b && !crava(b, recap && recap.strict) ? b : null;
      if (!partA && !partB) return;
      const text = [INTRO, partA, partB].filter(Boolean).join(" ");
      if (clock() - born > STORY_TTL_MS) return;
      let wav = null;
      if (key) {
        try {
          wav = await synth(key, text, cfg.voice);
        } catch (err) {
          lastError = `voz: ${err.message}`;
        }
      }
      if (partA) said.set(now.key, { at: clock(), snap: now.snap });
      if (partB) said.set(recap.key, { at: clock(), snap: recap.snap });
      recent.push({ at: clock(), text, type: now.type, recap: recap && partB ? recap.type : null });
      if (recent.length > 8) recent.shift();
      if (wav) await playWav(scaleWav(wav, cfg.volume));
      else say(text);
    } catch (err) {
      lastError = err.message;
    } finally {
      busy = false;
    }
  }

  // acompanha a sessao e guarda as historias dos ultimos 90 s; nao fala sozinho
  function update(data) {
    if (!data || !Array.isArray(data.standings) || !data.standings.length) return;
    const sess = data.session || {};
    const t = clock();
    const key = `${data.game}|${sess.state}|${sess.trackLocation || ""}|${sess.trackVariation || ""}`;
    if (key !== sessionKey) {
      sessionKey = key;
      S = fresh();
      gaps.reset();
      said.clear();
      pending = [];
    }
    lastSess = sess;
    const list = data.standings.filter((e) => e && e.name && !isSafety(e));
    if (!list.length) return;
    const events = track(data, list, t);
    // bandeirada nao espera a pausa da coleta
    const isEvent = events.length > 0 || (!S.finishSaid && list.some((e) => e.raceState === 3 && e.position === 1));
    if (!isEvent && t - lastCollect < COLLECT_EVERY_MS) return;
    lastCollect = t;
    const race = Number(sess.state) === 5;
    const fresh_ = race ? stories(events, t) : practiceStories(events, t);
    fresh_.forEach((s) => {
      pending = pending.filter((p) => p.story.key !== s.key);
      pending.push({ story: s, at: t });
    });
    pending = pending.filter((p) => t - p.at <= RECAP_MS);
  }

  // Chamado pelo atalho ou pelo botao. Monta uma fala com:
  //   1. a apresentacao;
  //   2. o momento: o mais relevante dos ultimos 5 s (ou o resumo da sessao agora);
  //   3. o panorama: o lance mais relevante dos ultimos 90 s que ainda nao foi contado.
  // Devolve na hora; a fala sai em seguida.
  function call() {
    if (busy) return { ok: false, error: "O comentarista ainda está falando." };
    if (!S || !S.order.length || !lastSess) return { ok: false, error: "Sem sessão no ar: entre na pista primeiro." };
    const t = clock();
    const byScore = (a, b) => b.story.score - a.story.score;
    const nowCands = pending.filter((p) => t - p.at <= RECENT_MS && !repeated(p.story, t)).sort(byScore);
    const now = nowCands.length ? nowCands[0].story : summary(lastSess);
    if (!now) return { ok: false, error: "Nada para contar ainda." };
    // panorama: so o que continua valendo (RECAP_TYPES), nunca contado nesta sessao
    const recapP = pending
      .filter((p) => RECAP_TYPES.has(p.story.type) && p.story.key !== now.key && !said.has(p.story.key))
      // ritmo forte e do momento e dos ultimos 90 s ao mesmo tempo; os lances, so os mais velhos que o momento
      .filter((p) => p.story.type === "rising" || t - p.at > RECENT_MS)
      .sort(byScore)[0];
    pending = pending.filter((p) => p.story.key !== now.key && (!recapP || p.story.key !== recapP.story.key));
    speak(now, recapP ? recapP.story : null, recapP ? Math.round((t - recapP.at) / 1000) : null);
    return { ok: true, type: now.type, recap: recapP ? recapP.story.type : null };
  }

  // ---------------------------------------------------------------- configuracao
  // atalho: tecla do Windows (VK) que nao seja so um modificador (Shift 16, Ctrl 17, Alt 18, Win 91/92)
  function validHotkey(h) {
    if (!h || typeof h !== "object") return null;
    const vk = Math.round(Number(h.vk));
    if (!(vk > 0 && vk < 255) || [16, 17, 18, 91, 92, 160, 161, 162, 163, 164, 165].includes(vk)) return null;
    return { vk, ctrl: !!h.ctrl, alt: !!h.alt, shift: !!h.shift };
  }

  function configure(patch) {
    const p = patch || {};
    if (p.hotkey !== undefined) {
      const h = validHotkey(p.hotkey);
      if (h) cfg.hotkey = h;
    }
    if (p.voice !== undefined && VOICES.some((v) => v[0] === p.voice)) cfg.voice = p.voice;
    if (p.volume !== undefined) cfg.volume = Math.max(0, Math.min(100, Math.round(Number(p.volume) || 0)));
    if (p.pron !== undefined && p.pron && typeof p.pron === "object") {
      const next = {};
      Object.entries(p.pron).forEach(([k, v]) => {
        if (typeof v === "string" && v.trim() && String(k).trim()) next[String(k).slice(0, 80)] = v.trim().slice(0, 80);
      });
      cfg.pron = next;
    }
    return config();
  }

  const config = () => Object.assign({}, cfg, { pron: Object.assign({}, cfg.pron) });

  // para o painel: nunca devolve a chave, so se existe e os ultimos 4 caracteres
  function status() {
    const k = getKey();
    return { hasKey: !!k, keyTail: k ? k.slice(-4) : "", keyFromEnv: !!k && !savedKey(), busy, lastError, recent: recent.slice() };
  }

  function setKey(k) {
    const v = String(k || "").trim();
    if (!v) return false;
    settings.setSecret("commentatorKey", v);
    lastError = null;
    return true;
  }

  function clearKey() {
    settings.setSecret("commentatorKey", null);
    lastError = null;
  }

  // "Testar": fala uma frase de exemplo, mesmo desligado
  async function test() {
    if (busy) return { ok: false, error: "ocupado" };
    busy = true;
    try {
      const text = "Cubic Race Coach no ar. Teste de voz.";
      const key = getKey();
      let wav = null;
      let error = null;
      if (key) {
        try {
          wav = await synth(key, text, cfg.voice);
        } catch (err) {
          error = err.message;
          lastError = `voz: ${err.message}`;
        }
      } else error = "sem chave: usando a voz do Windows";
      if (wav) await playWav(scaleWav(wav, cfg.volume));
      else say(text);
      return { ok: !!wav, error, fallback: !wav };
    } finally {
      busy = false;
    }
  }

  return { update, call, configure, config, status, setKey, clearKey, test, voices: () => VOICES.map(([id, name, desc]) => ({ id, name, desc })) };
}

module.exports = { createCommentator, DEFAULTS, VOICES, crava, falaDoFim, pcmToWav, toWav, lapSpoken, spokenText, SYSTEM };
