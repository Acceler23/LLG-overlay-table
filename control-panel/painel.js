// control-panel/painel.js
// As telas do painel (painel.html), como o menu de um jogo: Inicio, Pilotar
// (overlays no jogo, editar na tela, engenheiro, pinturas), Transmitir (ao vivo e
// preparar), Direcao de prova e, atras da engrenagem, os Ajustes.
// O que ja existia (temporada, comandos, LMU, links...) continua no panel.js;
// aqui so a navegacao e o que e novo.

(function () {
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) {
      try {
        return localStorage.getItem(k);
      } catch (_) {
        return null;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch (_) {}
    },
  };
  const inApp = !!window.llgApp;

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    if (!j.ok) throw new Error(j.error || "Falhou");
    return j;
  }

  // ================================================================ navegacao
  let tela = null;
  const pilha = [];
  const AO_ABRIR = {}; // tela -> funcao chamada ao entrar

  function mostrar(nome) {
    tela = nome;
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("on", s.dataset.screen === nome));
    const s = document.querySelector(`.screen[data-screen="${nome}"]`);
    $("screenTitle").textContent = (s && s.dataset.title) || "LLG Overlay";
    $("btnBack").hidden = nome === "inicio";
    $("brand").hidden = nome !== "inicio";
    $("chipObs").hidden = !(nome === "transmissao" && obs && obs.installed);
    document.querySelector(".screens").scrollTop = 0;
    if (AO_ABRIR[nome]) AO_ABRIR[nome]();
  }

  window.ir = function (nome) {
    if (tela && tela !== nome) pilha.push(tela);
    mostrar(nome);
  };

  window.voltar = function () {
    mostrar(pilha.pop() || "inicio");
  };

  window.escolherModo = function (modo) {
    store.set("llgModo", modo);
    pilha.length = 0;
    pilha.push("inicio");
    mostrar(modo);
  };

  // ================================================================ ajustes
  // Os Ajustes sao separados por quem usa: pilotando so aparecem os do piloto (overlays,
  // engenheiro), transmitindo so os da transmissao, na direcao de prova so os dela. Liga e
  // Sistema valem para todos. Cada categoria e cartao diz em que modos aparece (data-modos).
  const MODO_DA_TELA = { piloto: "piloto", transmissao: "transmissao", direcao: "direcao" };
  const NOME_MODO = { piloto: "Piloto", transmissao: "Transmissão", direcao: "Direção de prova" };
  let modoAjustes = "piloto";

  window.abrirAjustes = function (cat) {
    modoAjustes = MODO_DA_TELA[tela] || store.get("llgModo") || "piloto";
    // cada categoria e cartao: so nos modos dele
    document.querySelectorAll(".settings [data-modos]").forEach((el) => {
      el.hidden = !el.dataset.modos.split(",").includes(modoAjustes);
    });
    const permitidas = [...document.querySelectorAll(".cat")].filter((b) => !b.hidden).map((b) => b.dataset.cat);
    const lembrada = store.get(`llgAjustes_${modoAjustes}`);
    categoria(permitidas.includes(cat) ? cat : permitidas.includes(lembrada) ? lembrada : permitidas[0]);
    if (tela !== "ajustes") ir("ajustes");
    $("screenTitle").textContent = `Ajustes · ${NOME_MODO[modoAjustes] || ""}`;
  };

  window.categoria = function (cat) {
    document.querySelectorAll(".cat").forEach((b) => b.classList.toggle("on", b.dataset.cat === cat));
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.dataset.cat === cat));
    store.set(`llgAjustes_${modoAjustes}`, cat);
    if (cat === "engenheiro") carregarVozes();
    if (cat === "liga") carregarSemClasse();
    if (cat === "sistema") carregarPorta();
    document.querySelector(".screens").scrollTop = 0;
  };

  window.pular = function (id) {
    const el = $(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // ================================================================ jogo agora (topo e inicio)
  const NOMES = { ams2: "Automobilista 2", lmu: "Le Mans Ultimate", acc: "Assetto Corsa Competizione", ac: "Assetto Corsa" };
  const CURTOS = { ams2: "AMS2", lmu: "LMU", acc: "ACC", ac: "AC" };
  const SESSOES = { "TREINO LIVRE": "Treino", TESTE: "Teste", CLASSIFICACAO: "Quali", "VOLTA DE FORMACAO": "Formação", CORRIDA: "Corrida", "TIME ATTACK": "Time attack" };
  let jogo = null;
  let ultimoDado = 0;
  let buildId = null;

  function sessao(s) {
    const l = String((s && s.label) || "").toUpperCase();
    if (!l || l === "INVALIDA") return "no menu";
    return SESSOES[l] || l.toLowerCase();
  }

  function pista(s) {
    return String((s && (s.trackVariation || s.trackLocation)) || "").replace(/_/g, " ").trim();
  }

  function volta(d) {
    const s = d.session || {};
    if (Number(s.state) !== 5 || !(Number(s.lapsInEvent) > 0)) return "";
    const lider = (d.standings || []).reduce((a, b) => (!a || (b.position || 99) < (a.position || 99) ? b : a), null);
    return lider ? ` · V${Math.min(lider.currentLap || 0, s.lapsInEvent)}/${s.lapsInEvent}` : "";
  }

  // Direcao de prova: o botao fica sempre na tela inicial (antes so aparecia com
  // o LMU em sessao, e nao dava para preparar as mensagens antes); sem o LMU
  // aberto ele fica apagado e diz isso
  function marcarDirecao(lmuNow) {
    const b = $("homeDirecao");
    b.hidden = false;
    b.classList.toggle("off", !lmuNow);
    b.querySelector(".s").textContent = lmuNow ? "FCY e Safety Car · Le Mans Ultimate" : "FCY e Safety Car · Le Mans Ultimate (fechado agora)";
  }

  // ---- porta do aplicativo (Ajustes > Sistema) ----
  async function carregarPorta() {
    try {
      const r = await api("GET", "/api/system/port");
      if (document.activeElement !== $("httpPort")) $("httpPort").value = r.saved;
      $("portStatus").textContent = r.fixedByEnv ? `Usando a porta ${r.port}, definida pela variável HTTP_PORT (não muda por aqui).` : r.saved !== r.port ? `Agora: ${r.port}. A porta ${r.saved} vale ao abrir o aplicativo de novo.` : `Usando a porta ${r.port}.`;
    } catch (_) {}
  }

  window.salvarPorta = async function (valor) {
    const port = Number(valor || $("httpPort").value);
    $("portStatus").textContent = "Conferindo…";
    let r;
    try {
      r = await api("POST", "/api/system/port", { port });
    } catch (err) {
      $("portStatus").textContent = "Não deu: " + err.message;
      return;
    }
    $("httpPort").value = r.port;
    if (!r.restartNeeded) {
      $("portStatus").textContent = `Usando a porta ${r.port}.`;
      return;
    }
    if (inApp && window.llgApp.relaunch) {
      if (confirm(`A porta ${r.port} foi salva. Abrir o aplicativo de novo agora para valer?\n\nNo OBS, depois use "Montar no OBS" para atualizar os links.`)) {
        window.llgApp.relaunch();
        return;
      }
    }
    $("portStatus").textContent = `Porta ${r.port} salva: vale ao abrir o aplicativo de novo. No OBS, depois use "Montar no OBS".`;
  };

  // tabela completa: abre no navegador padrao (no aplicativo, os links do painel abrem fora)
  window.abrirCompleta = function () {
    window.open($("linkFull").value || "/overlay/full-timing.html", "_blank");
  };

  // Links das overlays do piloto (quadro no Pilotar): a mesma pagina que o
  // aplicativo abre por cima do jogo, para outro monitor, o navegador ou o OBS
  function linkDoPiloto(id) {
    const base = `http://localhost:${location.port || 8080}/overlay/`;
    return {
      tabela: base + "driver-table.html",
      telemetria: base + "telemetria.html",
      gforce: base + "g-force.html?piloto=1",
      completa: base + "full-timing.html",
    }[id];
  }

  window.linkPiloto = async function (id, acao, btn) {
    const url = linkDoPiloto(id);
    if (!url) return;
    if (acao === "abrir") {
      window.open(url, "_blank");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch (_) {
      const t = document.createElement("textarea"); // reserva: sem acesso a area de transferencia
      t.value = url;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    if (btn) {
      btn.textContent = "Copiado";
      btn.classList.add("ok");
      setTimeout(() => {
        btn.textContent = "Copiar";
        btn.classList.remove("ok");
      }, 1500);
    }
  };

  function renderJogo() {
    const chip = $("chipGame");
    const vivo = jogo && Date.now() - ultimoDado < 4000;
    chip.classList.toggle("ok", !!vivo);
    chip.querySelector(".dot").className = vivo ? "dot ok" : "dot";
    if (!vivo) {
      chip.querySelector("span").textContent = "Sem jogo";
      chip.title = "Nenhum jogo em sessão";
      $("homeInfo").textContent = "Aguardando o jogo: entre numa sessão no AMS2, LMU, ACC ou Assetto Corsa.";
      marcarDirecao(false);
      return;
    }
    const s = jogo.session || {};
    chip.querySelector("span").textContent = `${CURTOS[jogo.game] || jogo.game} · ${sessao(s)}${volta(jogo)}`;
    chip.title = `${NOMES[jogo.game] || jogo.game} · ${pista(s)} · ${jogo.standings.length} carros`;
    const foco = jogo.standings.find((e) => e.isPlayer);
    $("homeInfo").textContent = !jogo.standings.length
      ? `${NOMES[jogo.game] || jogo.game} aberto, no menu.`
      : `${NOMES[jogo.game] || jogo.game} · ${pista(s) || "pista"} · ${jogo.standings.length} carros${foco ? ` · em foco: ${foco.name}` : ""}`;
    // a direcao de prova so existe no LMU
    marcarDirecao(jogo.game === "lmu");
  }

  function conectar() {
    const ws = new WebSocket(`ws://${location.hostname}:${location.port || 8080}/ws`);
    ws.addEventListener("message", (ev) => {
      const head = typeof ev.data === "string" ? ev.data.slice(0, 40) : "";
      // arquivos do painel mudaram (versao nova): recarrega, como as overlays
      if (head.includes('"hello"')) {
        try {
          const id = JSON.parse(ev.data).panelBuildId;
          if (id && buildId && id !== buildId) location.reload();
          if (id) buildId = id;
        } catch (_) {}
        return;
      }
      // comentarista: atalho mudou ou alguem chamou (atalho do teclado ou botao)
      if (head.includes('"commentator"')) {
        try {
          const d = JSON.parse(ev.data).data || {};
          if (com && d.hotkey) com.config.hotkey = d.hotkey;
          if (d.hotkey) marcarAtalho(d.hotkey);
          if (d.called) marcarChamada(d.called);
        } catch (_) {}
        return;
      }
      if (!head.includes('"standings"') || Date.now() - ultimoDado < 900) return; // o topo so precisa de 1x por segundo
      try {
        const d = JSON.parse(ev.data).data || {};
        jogo = { game: d.game, session: d.session || {}, standings: Array.isArray(d.standings) ? d.standings : [] };
        ultimoDado = Date.now();
        renderJogo();
      } catch (_) {}
    });
    ws.addEventListener("close", () => setTimeout(conectar, 1000));
  }
  conectar();
  setInterval(renderJogo, 1500);

  // ================================================================ pilotar: overlays no jogo
  // Estado das overlays do piloto (app/main.js): { edit, overlays: { tabela: { visible, scale }, ... } }
  let pilot = { edit: false, overlays: {} };
  let ovAberto = false;

  function renderPiloto() {
    if (typeof renderOpacidades === "function") renderOpacidades();
    const ov = pilot.overlays || {};
    const ligadas = Object.keys(ov).filter((k) => ov[k].visible);
    const tile = $("tileOverlays");
    tile.classList.toggle("on", ligadas.length > 0);
    tile.classList.toggle("open", ovAberto);
    $("ovList").hidden = !ovAberto;
    $("overlaysEstado").textContent = ligadas.length ? (ligadas.length === 1 ? "1 LIGADA" : `${ligadas.length} LIGADAS`) : "DESLIGADAS";
    $("overlaysDica").textContent = ligadas.length ? ligadas.map((k) => ({ tabela: "Tabela", telemetria: "Telemetria", gforce: "Força G" })[k] || k).join(" · ") : "Toque para escolher";
    document.querySelectorAll(".ovrow").forEach((r) => r.classList.toggle("on", !!(ov[r.dataset.ov] && ov[r.dataset.ov].visible)));
    const ed = $("tileEditar");
    ed.classList.toggle("on", !!pilot.edit);
    ed.disabled = !inApp || !ligadas.length;
    $("editarEstado").textContent = pilot.edit ? "EDITANDO" : "TRAVADAS";
    $("editarDica").textContent = pilot.edit
      ? "Arraste as overlays no jogo; − e + mudam o tamanho. Toque aqui para travar."
      : ligadas.length
        ? "Destrava as overlays para arrastar e mudar o tamanho no jogo"
        : "Ligue uma overlay primeiro";
  }

  window.abrirOverlays = function (ev) {
    if (ev && ev.target.closest(".ovrow")) return;
    ovAberto = !ovAberto;
    renderPiloto();
  };

  window.alternarOverlay = async function (id, ev) {
    if (ev) ev.stopPropagation();
    if (!inApp) return;
    const cur = pilot.overlays[id] && pilot.overlays[id].visible;
    pilot = await window.llgApp.pilot.set({ id, visible: !cur });
    renderPiloto();
  };

  window.alternarEdicao = async function () {
    if (!inApp) return;
    pilot = await window.llgApp.pilot.set({ edit: !pilot.edit });
    renderPiloto();
  };

  window.resetOverlay = async function (id) {
    if (!inApp) return;
    pilot = await window.llgApp.pilot.set({ id, reset: true, scale: 1 });
    renderPiloto();
  };

  // opacidade de cada overlay do piloto (a janela inteira, na hora)
  function renderOpacidades() {
    document.querySelectorAll("[data-opacidade]").forEach((el) => {
      const o = pilot.overlays && pilot.overlays[el.dataset.opacidade];
      const pct = Math.round(((o && o.opacity) || 1) * 100);
      if (document.activeElement !== el) el.value = pct;
      const val = $({ tabela: "opTabelaVal", telemetria: "opTelemetriaVal", gforce: "opGforceVal" }[el.dataset.opacidade]);
      if (val) val.textContent = `${el.value}%`;
    });
  }
  document.querySelectorAll("[data-opacidade]").forEach((el) => {
    el.disabled = !inApp;
    el.addEventListener("input", async () => {
      const val = $({ tabela: "opTabelaVal", telemetria: "opTelemetriaVal", gforce: "opGforceVal" }[el.dataset.opacidade]);
      if (val) val.textContent = `${el.value}%`;
      if (!inApp) return;
      pilot = await window.llgApp.pilot.set({ id: el.dataset.opacidade, opacity: Number(el.value) / 100 });
    });
  });

  if (inApp && window.llgApp.pilot) {
    window.llgApp.pilot.get().then((s) => {
      pilot = s;
      renderPiloto();
    });
    // a barrinha de uma janela em edicao (tamanho, travar) avisa o painel
    window.llgApp.pilot.onChange((s) => {
      pilot = s;
      renderPiloto();
    });
  } else {
    $("pilotNoApp").hidden = false;
    $("pilotHint").hidden = true;
    $("tileOverlays").classList.add("off");
  }
  renderPiloto();

  // opcoes da telemetria: legenda e volante. A janela da telemetria tem a mesma origem do painel,
  // entao le a mesma escolha guardada (localStorage); o comando muda a que esta aberta na hora.
  function telCfg() {
    try {
      return Object.assign({ legend: true, steering: true, fuel: true }, JSON.parse(localStorage.getItem("telemetriaCfg") || "{}"));
    } catch (_) {
      return { legend: true, steering: true, fuel: true };
    }
  }
  $("telLegend").checked = telCfg().legend;
  $("telSteering").checked = telCfg().steering;
  $("telFuel").checked = telCfg().fuel;
  window.opcaoTelemetria = function () {
    const c = { legend: $("telLegend").checked, steering: $("telSteering").checked, fuel: $("telFuel").checked };
    store.set("telemetriaCfg", JSON.stringify(c));
    send("overlay.setTelemetry", c);
  };

  // links das overlays do piloto: o da telemetria sai do da tabela
  setTimeout(() => {
    const t = $("linkDriver").value;
    if (t) $("linkTelemetria").value = t.replace("driver-table.html", "telemetria.html");
  }, 1500);

  // ================================================================ engenheiro
  let eng = null;

  function renderEngenheiro() {
    if (!eng) return;
    const c = eng.config;
    $("tileEngenheiro").classList.toggle("on", !!(c.on || c.spotter));
    $("rowRadio").classList.toggle("on", !!c.on);
    $("rowSpotter").classList.toggle("on", !!c.spotter);
    document.querySelectorAll("[data-eng]").forEach((el) => {
      const k = el.dataset.eng;
      if (el.type === "checkbox") el.checked = !!c[k];
      else if (document.activeElement !== el) el.value = c[k] == null ? "" : c[k];
    });
    $("engVolVal").textContent = `${c.volume}%`;
    $("engRateVal").textContent = c.rate > 0 ? `+${c.rate}` : String(c.rate);
    // frases: uma linha por frase, agrupadas como no Analyser
    const box = $("engPhrases");
    if (!box.childElementCount) {
      let grupo = null;
      eng.phrases.forEach((p) => {
        if (p.group !== grupo) {
          grupo = p.group;
          const h = document.createElement("div");
          h.className = "phrase-group";
          h.textContent = grupo;
          box.appendChild(h);
        }
        const row = document.createElement("div");
        row.className = "phrase";
        row.innerHTML = '<span class="lbl"></span><input type="text" maxlength="300" /><button class="btn">Testar</button>';
        row.querySelector(".lbl").textContent = p.label;
        const input = row.querySelector("input");
        input.placeholder = p.text;
        input.dataset.key = p.key;
        input.addEventListener("change", salvarFrases);
        row.querySelector("button").onclick = () => testarFrase(p.key);
        box.appendChild(row);
      });
    }
    box.querySelectorAll("input").forEach((i) => {
      if (document.activeElement !== i) i.value = c.phrases[i.dataset.key] || "";
    });
  }

  async function carregarEngenheiro() {
    try {
      eng = await api("GET", "/api/engineer");
      renderEngenheiro();
    } catch (_) {}
  }

  async function salvarEngenheiro(patch) {
    try {
      eng = await api("POST", "/api/engineer", patch);
      renderEngenheiro();
    } catch (err) {
      $("engStatus").textContent = "Não deu: " + err.message;
    }
  }

  function salvarFrases() {
    const phrases = {};
    $("engPhrases").querySelectorAll("input").forEach((i) => {
      if (i.value.trim()) phrases[i.dataset.key] = i.value.trim();
    });
    salvarEngenheiro({ phrases });
  }

  // radio (on) e spotter, cada um por si
  window.alternarEng = function (k) {
    if (eng) salvarEngenheiro({ [k]: !eng.config[k] });
  };

  window.testarFrase = async function (key) {
    try {
      const r = await api("POST", "/api/engineer/test", { key });
      $("engStatus").textContent = `Falando: "${r.text}"`;
    } catch (err) {
      $("engStatus").textContent = "Não deu: " + err.message;
    }
  };

  document.querySelectorAll("[data-eng]").forEach((el) => {
    el.addEventListener("change", () => {
      const k = el.dataset.eng;
      salvarEngenheiro({ [k]: el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value });
    });
    if (el.type === "range") el.addEventListener("input", () => (el.dataset.eng === "volume" ? ($("engVolVal").textContent = `${el.value}%`) : ($("engRateVal").textContent = el.value > 0 ? `+${el.value}` : el.value)));
  });

  // vozes do Windows (a lista demora um pouco: so quando os ajustes do piloto abrem)
  let vozesCarregadas = false;
  async function carregarVozes() {
    if (vozesCarregadas) return;
    vozesCarregadas = true;
    try {
      const r = await api("GET", "/api/engineer/voices");
      const sel = $("engVoice");
      // so vozes em portugues: Chico (Daniel, masculina), Bia (Maria, feminina) e as classicas de reserva
      (r.voices || []).forEach((v) => {
        const o = document.createElement("option");
        o.value = v.id;
        o.textContent = v.gender ? `${v.name} · voz ${v.gender}` : v.name;
        sel.appendChild(o);
      });
      if (eng) sel.value = eng.config.voice || "";
    } catch (_) {
      vozesCarregadas = false;
    }
  }

  // ================================================================ comentarista da transmissao
  let com = null;

  function pronParaTexto(p) {
    return Object.entries(p || {})
      .map(([k, v]) => k + " = " + v)
      .join("\n");
  }

  function textoParaPron(t) {
    const p = {};
    String(t || "")
      .split(/\r?\n/)
      .forEach((l) => {
        const i = l.indexOf("=");
        if (i > 0 && l.slice(0, i).trim() && l.slice(i + 1).trim()) p[l.slice(0, i).trim()] = l.slice(i + 1).trim();
      });
    return p;
  }

  function renderComentarista() {
    if (!com) return;
    const c = com.config;
    document.querySelectorAll("[data-com]").forEach((el) => {
      if (document.activeElement === el) return;
      const v = c[el.dataset.com];
      if (el.type === "checkbox") el.checked = !!v;
      else el.value = v == null ? "" : v;
    });
    const sel = $("comVoice");
    if (sel && !sel.options.length) {
      (com.voices || []).forEach((v) => {
        const o = document.createElement("option");
        o.value = v.id;
        o.textContent = v.name + " · " + v.desc;
        sel.appendChild(o);
      });
      sel.value = c.voice;
    }
    $("comVolVal").textContent = c.volume + "%";
    if (document.activeElement !== $("comPron")) $("comPron").value = pronParaTexto(c.pron);
    $("comKeyState").textContent = com.hasKey
      ? "Chave salva neste computador (termina em " + com.keyTail + ")" + (com.keyFromEnv ? ", vinda da variável de ambiente" : "") + "."
      : "Sem chave: fala com a voz do Windows.";
    $("comKeyClear").disabled = !com.hasKey || com.keyFromEnv;
    $("comStatus").textContent = com.lastError ? "Último erro: " + com.lastError : "";
    marcarAtalho(c.hotkey);
  }

  // o botao da tela Transmitir chama o comentarista; o rotulo mostra o atalho escolhido
  let gravandoAtalho = false; // gravando o atalho em Ajustes
  const VK_NOMES = { 8: "Backspace", 9: "Tab", 13: "Enter", 19: "Pause", 20: "Caps Lock", 27: "Esc", 32: "Espaço", 33: "Page Up", 34: "Page Down", 35: "End", 36: "Home", 37: "←", 38: "↑", 39: "→", 40: "↓", 45: "Insert", 46: "Delete", 106: "Num *", 107: "Num +", 109: "Num -", 110: "Num ,", 111: "Num /", 144: "Num Lock", 145: "Scroll Lock" };
  function nomeTecla(vk) {
    if ((vk >= 65 && vk <= 90) || (vk >= 48 && vk <= 57)) return String.fromCharCode(vk);
    if (vk >= 96 && vk <= 105) return "Num " + (vk - 96);
    if (vk >= 112 && vk <= 135) return "F" + (vk - 111);
    return VK_NOMES[vk] || "Tecla " + vk;
  }
  function nomeAtalho(h) {
    if (!h || !h.vk) return "";
    return [h.ctrl && "Ctrl", h.alt && "Alt", h.shift && "Shift", nomeTecla(h.vk)].filter(Boolean).join(" + ");
  }
  // teclas que as overlays ja usam sozinhas (hotkeys.ps1)
  const TECLAS_OVERLAY = [188, 190, 219, 221, 80, 48, 56, 57, 96, 104, 105];
  function marcarAtalho(h) {
    const nome = nomeAtalho(h);
    if ($("tileComKey")) $("tileComKey").textContent = nome.replace(/ \+ /g, " ");
    if ($("comHotkey") && !gravandoAtalho) $("comHotkey").textContent = nome;
    if ($("comHotkeyNote") && !gravandoAtalho) {
      const solto = h && !h.ctrl && !h.alt;
      $("comHotkeyNote").textContent = solto
        ? "Sem Ctrl ou Alt, a tecla chama o comentarista sempre que for apertada, até digitando em outra janela." +
          (TECLAS_OVERLAY.includes(h.vk) && !h.shift ? " Ela também é um atalho das overlays: o comentarista tem prioridade." : "")
        : "Funciona com o jogo em foco. Clique em Gravar e aperte a combinação; Esc cancela.";
    }
  }
  function marcarChamada(r) {
    const s = $("tileComState");
    if (!s || !r) return;
    s.textContent = r.ok ? "falando…" : r.error || "não deu";
    clearTimeout(marcarChamada.t);
    marcarChamada.t = setTimeout(() => (s.textContent = "chamar"), r.ok ? 6000 : 4000);
  }

  window.comChamar = async function () {
    try {
      const r = await api("POST", "/api/commentator/call", {});
      marcarChamada(r);
      com = r;
      renderComentarista();
    } catch (err) {
      marcarChamada({ ok: false, error: err.message });
    }
  };

  // gravar o atalho: a proxima tecla apertada (com Ctrl/Alt/Shift) vira o atalho; Esc cancela
  function gravarAtalho() {
    if (gravandoAtalho) return;
    gravandoAtalho = true;
    $("comHotkeyRec").textContent = "Aperte as teclas…";
    $("comHotkey").textContent = "…";
    const fim = () => {
      gravandoAtalho = false;
      window.removeEventListener("keydown", onKey, true);
      $("comHotkeyRec").textContent = "Gravar";
      if (com) marcarAtalho(com.config.hotkey);
    };
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.keyCode === 27) return fim();
      if ([16, 17, 18, 91, 92, 225].includes(e.keyCode)) return; // so o modificador: espera a tecla
      const h = { vk: e.keyCode, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
      fim();
      salvarComentarista({ hotkey: h });
    };
    window.addEventListener("keydown", onKey, true);
  }
  if ($("comHotkeyRec")) $("comHotkeyRec").onclick = gravarAtalho;

  async function carregarComentarista() {
    try {
      com = await api("GET", "/api/commentator");
      renderComentarista();
    } catch (_) {}
  }

  async function salvarComentarista(patch) {
    try {
      com = await api("POST", "/api/commentator", patch);
      renderComentarista();
    } catch (err) {
      $("comStatus").textContent = "Não deu: " + err.message;
    }
  }

  document.querySelectorAll("[data-com]").forEach((el) => {
    el.addEventListener("change", () => salvarComentarista({ [el.dataset.com]: el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value }));
    if (el.type === "range") el.addEventListener("input", () => ($("comVolVal").textContent = el.value + "%"));
  });
  if ($("comPron")) $("comPron").addEventListener("change", () => salvarComentarista({ pron: textoParaPron($("comPron").value) }));
  if ($("comKeySave"))
    $("comKeySave").onclick = async () => {
      const k = $("comKey").value.trim();
      if (!k) return;
      await salvarComentarista({ key: k });
      $("comKey").value = ""; // a chave nao fica na tela
    };
  if ($("comKeyClear")) $("comKeyClear").onclick = () => salvarComentarista({ clearKey: true });
  if ($("comTest"))
    $("comTest").onclick = async () => {
      $("comStatus").textContent = "Falando…";
      try {
        com = await api("POST", "/api/commentator/test", {});
        renderComentarista();
        if (com.fallback) $("comStatus").textContent = "Falou com a voz do Windows" + (com.error ? " (" + com.error + ")" : "") + ".";
        else $("comStatus").textContent = "Voz da chave funcionando.";
      } catch (err) {
        $("comStatus").textContent = "Não deu: " + err.message;
      }
    };
  carregarComentarista();

  carregarEngenheiro();

  // ================================================================ pinturas (carsets)
  let carsetPoll = null;
  // resultado do ultimo liga/desliga: fica na tela ate a proxima acao (antes a lista
  // recarregava por cima e o aviso sumia na hora)
  let avisoCarset = "";
  let esperandoDownload = null; // temporada baixando para ligar: mostra o resultado quando terminar

  function textoRelatorio(season, report) {
    const fora = report.skipped || [];
    const assumidas = report.adopted ? ` (${report.adopted} já estavam no jogo, instaladas por fora, e passaram para o carset)` : "";
    if (!fora.length) return `${season}: ${report.applied} pinturas ligadas${assumidas}.`;
    const ocupado = fora.filter((m) => /ID ja ocupado/.test(m)).length;
    const semCarro = fora.filter((m) => /nao esta instalado/.test(m)).map((m) => m.split(":")[0]);
    const semBody = fora.filter((m) => /falta a textura BODY/.test(m)).length;
    const partes = [];
    if (ocupado) partes.push(`${ocupado} com o número (ID) já usado por outra pintura no jogo`);
    if (semCarro.length) partes.push(`carro não instalado: ${semCarro.join(", ")}`);
    if (semBody) partes.push(`${semBody} sem a textura da carroceria no carset`);
    return `${season}: ${report.applied} pinturas ligadas${assumidas}, ${fora.length} de fora (${partes.join("; ")}).`;
  }

  async function carregarPinturas() {
    let d;
    try {
      d = await api("GET", "/api/carsets/library");
    } catch (err) {
      $("carsetRows").innerHTML = "";
      $("carsetNote").textContent = "Não deu para ler as pinturas: " + err.message;
      return;
    }
    const st = d.status || {};
    const ativos = d.items.filter((i) => i.active).length;
    $("pinturasEstado").textContent = ativos ? (ativos === 1 ? "1 LIGADA" : `${ativos} LIGADAS`) : "NENHUMA";
    $("pinturasResumo").textContent = ativos ? d.items.filter((i) => i.active).map((i) => i.season).join(" · ") : "Carsets da liga";
    $("tilePinturas").classList.toggle("on", ativos > 0);
    // baixou e ligou em segundo plano: o resultado vem no status
    if (esperandoDownload && !st.running && st.season === esperandoDownload) {
      if (st.phase === "done" && st.result && st.result.report) avisoCarset = textoRelatorio(st.season, st.result.report);
      else if (st.phase === "done") avisoCarset = `${st.season}: atualizado.`;
      if (st.phase === "done") delete verificacao[st.season]; // baixou de novo: o resultado da busca nao vale mais
      esperandoDownload = null;
    }
    const base = !d.gameFound
      ? "Automobilista 2 não encontrado nas bibliotecas da Steam."
      : d.listError
        ? "Lista da liga indisponível agora: " + d.listError
        : d.gameRunning
          ? "O jogo está aberto: as pinturas mudam quando ele carregar de novo."
          : "";
    $("carsetNote").textContent = [avisoCarset, base].filter(Boolean).join(" ");
    if (!d.items.length) {
      $("carsetRows").innerHTML = '<div class="muted">Nenhum carset na lista da liga.</div>';
      return;
    }
    $("carsetRows").replaceChildren(
      ...d.items.map((it) => {
        const baixando = st.running && st.season === it.season;
        const row = document.createElement("button");
        row.className = "bigrow" + (it.active ? " on" : "") + (baixando ? " busy" : "");
        row.disabled = baixando || !d.gameFound;
        const busca = verificacao[it.season]; // resultado de "Procurar atualizações"
        const situacao = !it.downloaded
          ? ""
          : busca === "update"
            ? " · nova versão na lista da liga"
            : busca === "ok"
              ? " · em dia"
              : busca === "unknown"
                ? " · baixado antes do registro de versão: atualize para conferir"
                : busca === "error"
                  ? " · não deu para conferir agora"
                  : "";
        // data da versao (aaaammdd da lista da liga): a baixada, ou a da lista
        const dataVersao = (n) => (n ? `${String(n).slice(6, 8)}/${String(n).slice(4, 6)}/${String(n).slice(0, 4)}` : "");
        const versao = it.downloaded ? dataVersao(it.downloadedUpdate) : dataVersao(it.listUpdate);
        const sub = baixando
          ? `${{ downloading: "Baixando", extracting: "Extraindo", installing: "Instalando" }[st.phase] || "Preparando"}… ${st.percent ? st.percent + "%" : ""}`
          : it.downloaded
            ? `${it.liveries} pinturas · ${it.cars} ${it.cars === 1 ? "carro" : "carros"}${versao ? ` · versão de ${versao}` : ""}${situacao}`
            : `Ainda não baixado: ligar baixa e instala${versao ? ` · versão de ${versao}` : ""}`;
        row.innerHTML = `<span class="name"><span class="t"></span><span class="s"></span>${baixando ? '<div class="bar"><i></i></div>' : ""}</span><span class="toggle"><i></i></span>`;
        row.querySelector(".t").textContent = it.season;
        row.querySelector(".s").textContent = sub;
        row.querySelector(".s").classList.toggle("update", busca === "update");
        if (baixando) row.querySelector(".bar i").style.width = `${st.percent || 5}%`;
        row.onclick = () => alternarCarset(it.season, !it.active);

        // ao lado: atualizar (baixa de novo da lista da liga) e apagar
        const item = document.createElement("div");
        item.className = "carset-item";
        item.appendChild(row);
        if (it.downloaded) {
          const acoes = document.createElement("div");
          acoes.className = "carset-actions";
          if (it.inList !== false) {
            const up = document.createElement("button");
            up.className = "btn" + (busca === "update" || busca === "unknown" ? " update" : "");
            up.textContent = "Atualizar";
            up.title = "Baixa de novo o carset da lista da liga (se estava ligado, liga de novo)";
            up.disabled = !!st.running || !d.gameFound;
            up.onclick = () => atualizarCarset(it.season);
            acoes.appendChild(up);
          }
          const del = document.createElement("button");
          del.className = "btn danger";
          del.textContent = "Apagar";
          del.title = "Tira do jogo e apaga do aplicativo (dá para baixar de novo)";
          del.disabled = !!st.running;
          del.onclick = () => apagarCarset(it.season, it.active);
          acoes.appendChild(del);
          item.appendChild(acoes);
        }
        return item;
      })
    );
    if (st.phase === "error" && st.error && st.season) $("carsetNote").textContent = `${st.season}: ${st.error}`;
    // baixando: acompanha ate terminar
    clearTimeout(carsetPoll);
    if (st.running && tela === "pinturas") carsetPoll = setTimeout(carregarPinturas, 1000);
    else if (esperandoDownload && tela === "pinturas") carsetPoll = setTimeout(carregarPinturas, 1000); // o status ainda nao virou "baixando"
  }

  // Procurar atualizações: o servidor compara cada carset baixado com o arquivo da
  // lista da liga (tamanho, data e nome no Drive), sem baixar
  const verificacao = {}; // temporada -> "ok" | "update" | "unknown" | "error"
  window.procurarAtualizacoes = async function () {
    const btn = $("carsetCheckBtn");
    btn.disabled = true;
    $("carsetCheckStatus").textContent = "Procurando…";
    try {
      const r = await api("POST", "/api/carsets/check", {});
      Object.keys(verificacao).forEach((k) => delete verificacao[k]);
      Object.assign(verificacao, r.results || {});
      const v = Object.values(verificacao);
      const novas = v.filter((x) => x === "update").length;
      const semRegistro = v.filter((x) => x === "unknown").length;
      $("carsetCheckStatus").textContent = !v.length
        ? "Nenhum carset baixado para conferir."
        : novas
          ? `${novas === 1 ? "1 carset tem" : novas + " carsets têm"} versão nova: use Atualizar.`
          : semRegistro
            ? "Nenhuma versão nova conhecida. Os marcados foram baixados antes do registro de versão: atualize uma vez para as próximas buscas conferirem."
            : "Tudo em dia.";
    } catch (err) {
      $("carsetCheckStatus").textContent = "Não deu: " + err.message;
    } finally {
      btn.disabled = false;
    }
    carregarPinturas();
  };

  async function atualizarCarset(season) {
    avisoCarset = "";
    try {
      const r = await api("POST", "/api/carsets/update", { season });
      if (r.downloading) esperandoDownload = season;
    } catch (err) {
      avisoCarset = "Não deu: " + err.message;
    }
    carregarPinturas();
  }

  async function apagarCarset(season, ativo) {
    const ok = confirm(
      `Apagar o carset "${season}"?\n\n` +
        (ativo ? "As pinturas dele saem do jogo e os arquivos" : "Os arquivos") +
        " dele são apagados do LLG Overlay. As suas pinturas não são tocadas, e dá para baixar de novo depois."
    );
    if (!ok) return;
    avisoCarset = "";
    try {
      await api("POST", "/api/carsets/delete", { season, confirm: true });
      delete verificacao[season];
      avisoCarset = `${season}: apagado.`;
    } catch (err) {
      avisoCarset = "Não deu: " + err.message;
    }
    carregarPinturas();
  }

  async function alternarCarset(season, on) {
    avisoCarset = "";
    try {
      const r = await api("POST", "/api/carsets/toggle", { season, on });
      if (r.report) avisoCarset = textoRelatorio(season, r.report);
      else if (r.downloading) esperandoDownload = season;
      else if (!on) avisoCarset = `${season}: desligado.`;
    } catch (err) {
      avisoCarset = "Não deu: " + err.message;
    }
    carregarPinturas();
  }

  AO_ABRIR.pinturas = () => {
    avisoCarset = ""; // aviso velho de outra visita nao volta
    carregarPinturas();
  };
  AO_ABRIR.inicio = carregarPinturas; // o botao das pinturas fica na tela inicial
  AO_ABRIR.piloto = () => {
    renderPiloto();
    carregarEngenheiro();
  };

  // ================================================================ transmitir · OBS
  let obs = null;
  const OVERLAYS = [
    ["tabela", "Tabela"],
    ["card", "Driver card"],
    ["mapa", "Mapa"],
    ["gforce", "G-force"],
  ];

  async function lerObs() {
    try {
      obs = await api("GET", "/obs/status");
    } catch (_) {
      obs = null;
    }
    renderObs();
  }

  function obsSituacao() {
    if (!obs) return { cls: "", texto: "OBS: sem resposta", acao: null };
    if (!obs.installed) return { cls: "", texto: "OBS não instalado", acao: null, ajuda: "Instale o OBS Studio e abra uma vez." };
    if (!obs.wsEnabled) return { cls: "warn", texto: "Conexão com o OBS desligada", acao: "ligar", rotulo: "Ligar conexão", ajuda: obs.running ? "O OBS fecha e abre de novo sozinho." : "Depois, abra o OBS." };
    if (!obs.connected) return obs.running ? { cls: "warn", texto: "OBS sem resposta", acao: "tentar", rotulo: "Tentar de novo" } : { cls: "", texto: "OBS fechado", acao: null, ajuda: "Abra o OBS." };
    const montadas = obs.overlays.filter((o) => o.inScene).length;
    if (!montadas) return { cls: "warn", texto: `Cena "${obs.scene}" sem overlays`, acao: "montar", rotulo: "Montar no OBS" };
    return { cls: "ok", texto: `Conectado · cena "${obs.scene}"`, acao: null };
  }

  function renderObs() {
    const sit = obsSituacao();
    const chip = $("chipObs");
    chip.querySelector(".dot").className = `dot ${sit.cls}`;
    chip.classList.toggle("ok", sit.cls === "ok");
    chip.title = sit.texto;
    if (tela === "transmissao") chip.hidden = !(obs && obs.installed);

    // ao vivo: os quatro botoes das overlays, ou um botao grande que resolve o OBS
    const box = $("overlayTiles");
    if (sit.cls !== "ok") {
      const b = document.createElement("button");
      b.className = "tile span-2 warn";
      b.style.gridColumn = "1 / -1";
      b.innerHTML = '<span class="t"></span><span class="s"></span>';
      b.querySelector(".t").textContent = sit.rotulo || sit.texto;
      b.querySelector(".s").textContent = sit.rotulo ? sit.texto + (sit.ajuda ? " · " + sit.ajuda : "") : sit.ajuda || "";
      b.disabled = !sit.acao;
      b.onclick = () => obsAcao(sit.acao);
      box.replaceChildren(b);
    } else {
      const cena = obs.overlays.find((o) => o.id === "cena");
      const lista = cena && cena.inScene ? [["cena", "Todas"]] : OVERLAYS;
      box.replaceChildren(
        ...lista.map(([id, nome]) => {
          const o = obs.overlays.find((x) => x.id === id) || {};
          const b = document.createElement("button");
          b.className = "tile " + (!o.inScene ? "off" : o.visible ? "on" : "off");
          b.innerHTML = '<span class="t"></span><span class="s"></span>';
          b.querySelector(".t").textContent = nome;
          b.querySelector(".s").textContent = !o.inScene ? "fora da cena" : o.visible ? "NO AR" : "FORA";
          b.disabled = !o.inScene;
          b.onclick = async () => {
            b.disabled = true;
            try {
              await api("POST", "/obs/visible", { id, visible: !o.visible });
              o.visible = !o.visible;
            } catch (_) {}
            renderObs();
          };
          return b;
        })
      );
    }
    $("obsAjStatus").textContent = sit.texto + (sit.ajuda ? " · " + sit.ajuda : "");
    renderPreparar();
  }

  async function obsAcao(acao) {
    if (acao === "ligar" && obs && obs.running && !confirm("O OBS vai fechar e abrir de novo para ligar a conexão. Continuar?")) return;
    try {
      if (acao === "ligar") {
        const r = await api("POST", "/obs/enable-websocket");
        await new Promise((res) => setTimeout(res, r.restarted ? 7000 : 500));
      } else if (acao === "montar") {
        await api("POST", "/obs/setup", {});
      }
    } catch (err) {
      alert("Não deu: " + err.message);
    }
    lerObs();
  }

  window.obsMontar = async function () {
    $("obsAjStatus").textContent = "Montando…";
    try {
      const r = await api("POST", "/obs/setup", {});
      $("obsAjStatus").textContent = `Pronto: ${r.done.length} overlays na cena "${r.scene}".`;
    } catch (err) {
      $("obsAjStatus").textContent = "Não deu: " + err.message;
    }
    lerObs();
  };

  window.abaTx = function (aba) {
    document.querySelectorAll("#txSeg button").forEach((b) => b.classList.toggle("on", b.dataset.tx === aba));
    $("tx-aovivo").hidden = aba !== "aovivo";
    $("tx-preparar").hidden = aba !== "preparar";
    store.set("llgTx", aba);
  };
  abaTx(store.get("llgTx") || "aovivo");

  AO_ABRIR.transmissao = lerObs;
  setInterval(() => {
    if (document.visibilityState === "visible" && (tela === "transmissao" || tela === "ajustes")) lerObs();
  }, 5000);

  // ================================================================ transmitir · preparar
  let semLigacao = 0;
  let temporada = "";
  let temporadaPausada = false;

  if (typeof window.showLinks === "function") {
    const orig = window.showLinks;
    window.showLinks = function (body) {
      orig(body);
      if (body) semLigacao = (body.unmatched || []).length;
      renderPreparar();
    };
  }

  function linha(icone, titulo, sub, estado, tag, acao) {
    const b = document.createElement("button");
    b.className = `bigrow ${estado}`;
    b.innerHTML = `<span class="ico">${icone}</span><span class="name"><span class="t"></span><span class="s"></span></span><span class="tag"></span>`;
    b.querySelector(".t").textContent = titulo;
    b.querySelector(".s").textContent = sub;
    b.querySelector(".tag").textContent = tag;
    b.onclick = acao;
    return b;
  }

  const ICO = {
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/></svg>',
    opt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>',
  };

  function renderPreparar() {
    const sit = obsSituacao();
    const rows = [
      sit.cls === "ok"
        ? linha(ICO.ok, "OBS", sit.texto, "ok", "Montado", () => abrirAjustes("transmissao"))
        : linha(ICO.warn, "OBS", sit.texto + (sit.ajuda ? " · " + sit.ajuda : ""), "warn", sit.rotulo || "Ver", () => (sit.acao ? obsAcao(sit.acao) : abrirAjustes("transmissao"))),
      temporada
        ? linha(ICO.ok, "Temporada", temporadaPausada ? `${temporada} · pausada até entrar numa sessão da liga` : temporada, "ok", temporadaPausada ? "Pausada" : "Ativa", () => abrirAjustes("liga"))
        : linha(ICO.warn, "Temporada", "Sem temporada: sem nomes, equipes nem pontos", "warn", "Escolher", () => abrirAjustes("liga")),
      !temporada
        ? linha(ICO.opt, "Pilotos", "Os nomes do RLT vêm com a temporada", "", "Depois", () => abrirAjustes("liga"))
        : semLigacao
          ? linha(ICO.warn, "Pilotos", `${semLigacao} na pista sem nome do RLT`, "warn", "Corrigir", () => abrirAjustes("liga"))
          : linha(ICO.ok, "Pilotos", "Todos reconhecidos", "ok", "Pronto", () => abrirAjustes("liga")),
      linha(ICO.opt, "Fotos e logos", "Fotos do driver card e logos das equipes", "", "Conferir", () => {
        abrirAjustes("transmissao");
        setTimeout(() => pular("aj-fotos"), 50);
      }),
      linha(ICO.opt, "Visual", "Opacidade, cor da equipe, bateria, colunas", "", "Opcional", () => {
        abrirAjustes("transmissao");
        setTimeout(() => pular("aj-visual"), 50);
      }),
    ];
    $("prepRows").replaceChildren(...rows);
  }

  // temporada aplicada (o servidor avisa ao aplicar e ao abrir)
  (function () {
    const ws = new WebSocket(`ws://${location.hostname}:${location.port || 8080}/ws`);
    ws.addEventListener("message", (ev) => {
      if (typeof ev.data !== "string" || !ev.data.slice(0, 40).includes('"rltConfig"')) return;
      try {
        const d = JSON.parse(ev.data).data || {};
        temporada = d.seasonName || d.pausedSeasonName || "";
        carregarSemClasse();
        temporadaPausada = !!d.paused;
        // no topo: de onde vem a temporada agora. API numa sessao da liga; backup do
        // Drive em single player ou com a API fora do ar; pausada sem backup fora da liga
        const st = $("seasonState");
        const backup = !temporadaPausada && d.source === "backup";
        st.hidden = !temporada;
        st.textContent = temporadaPausada ? "Pausada" : backup ? "Backup" : "Ativa";
        st.classList.toggle("ok", !temporadaPausada);
        st.title = temporadaPausada
          ? "Fora de uma sessão da liga e sem backup desta temporada: as overlays mostram só os dados do jogo"
          : backup
            ? d.backupReason === "api"
              ? "A API do RLT não respondeu: nomes, equipes e pontos vêm do backup da liga (Drive). A API é tentada de novo a cada 5 min."
              : "Sessão single player (fora da liga): nomes, equipes e pontos vêm do backup da liga (Drive), sem gastar a API"
            : "Sessão da liga: nomes, equipes, classes e pontos da API do RLT nas overlays";
        renderPreparar();
      } catch (_) {}
    });
  })();

  // ================================================================ liga · pilotos sem classe
  // Quem veio da temporada sem classe (ex: lineup do backup do Drive que ainda
  // nao pontuou): um menu com as classes da temporada para cada um.
  let semClasseBusy = false;

  async function carregarSemClasse() {
    let d;
    try {
      d = await api("GET", "/api/rlt/classless");
    } catch (_) {
      return;
    }
    renderSemClasse(d);
  }

  function renderSemClasse(d) {
    const card = $("aj-semclasse");
    const drivers = (d && d.drivers) || [];
    card.hidden = !drivers.length || !(d.classes || []).length;
    if (card.hidden) return;
    const box = $("semClasseRows");
    // nao refaz enquanto alguem esta escolhendo num menu
    if (box.contains(document.activeElement)) return;
    box.replaceChildren(
      ...drivers.map((p) => {
        const row = document.createElement("div");
        row.className = "row";
        const lbl = document.createElement("span");
        lbl.className = "lbl";
        lbl.textContent = p.displayName || p.name;
        const sel = document.createElement("select");
        // sem escolha: vale a classe automatica (categoria do piloto ou classe do carro), se houver
        const auto = p.autoClass ? d.classes.find((c) => c.uniqueName === p.autoClass) : null;
        sel.innerHTML = "";
        const first = document.createElement("option");
        first.value = "";
        first.textContent = auto ? `Automática: ${auto.name}` : "Sem classe";
        sel.appendChild(first);
        d.classes.forEach((c) => {
          const o = document.createElement("option");
          o.value = c.uniqueName;
          o.textContent = c.name;
          sel.appendChild(o);
        });
        sel.value = p.classUniqueName || "";
        sel.onchange = async () => {
          if (semClasseBusy) return;
          semClasseBusy = true;
          try {
            const r = await api("POST", "/api/rlt/classless", { driver: p.name, classUniqueName: sel.value || null });
            $("semClasseStatus").textContent = sel.value ? `${p.displayName || p.name}: ${sel.selectedOptions[0].textContent}.` : `${p.displayName || p.name}: sem classe.`;
            sel.blur();
            renderSemClasse(r);
          } catch (err) {
            $("semClasseStatus").textContent = "Não deu: " + err.message;
          } finally {
            semClasseBusy = false;
          }
        };
        row.append(lbl, sel);
        return row;
      })
    );
  }

  // ================================================================ inicio
  // a categoria dos Ajustes e escolhida ao abrir, pelo modo (abrirAjustes)
  const modo = store.get("llgModo");
  if (modo && document.querySelector(`.screen[data-screen="${modo}"]`)) {
    pilha.push("inicio");
    mostrar(modo);
  } else {
    mostrar("inicio");
  }
  renderPreparar();
})();
