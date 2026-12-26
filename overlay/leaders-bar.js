// overlay/leaders-bar.js
// Letreiro dos lideres (para o OBS): a sessao e o tempo (ou a volta) a esquerda e colunas de
// 4 pilotos, com o logo do carro e a diferenca para o lider (o da classe, com
// mais de uma classe). Quais classes aparecem em cada coluna: shared/leadercols.js.
// Dados, nomes e diferencas: shared/livefeed.js (o mesmo da barra de rolagem).
// As colunas que rodam viram junto com o rodizio da tabela (o mesmo tempo, e o
// botao Rodizio do painel vira os dois).

const BASE_WIDTH = 1300; // largura do desenho em px (leaders-bar.css)
const ROWS = 4; // linhas de piloto por coluna; com a faixa da classe em cima, uma a menos

// ---- rodizio: o mesmo tempo da tabela (painel) ----
let rotateTick = 0;
let rotateMs = 10000;
let rotateManual = false;
let rotateTimer = null;
try {
  const saved = Number(localStorage.getItem("rotateSeconds"));
  if (saved > 0) rotateMs = Math.max(4, Math.min(30, saved)) * 1000;
  rotateManual = localStorage.getItem("rotateManual") === "1";
} catch (_) {}

function startRotate() {
  clearInterval(rotateTimer);
  rotateTimer = null;
  if (rotateManual) return;
  rotateTimer = setInterval(() => {
    rotateTick += 1;
    render();
  }, rotateMs);
}

function setRotate(payload) {
  const v = Math.max(4, Math.min(30, Math.round(Number(payload && payload.value)) || 10));
  const manual = !!(payload && payload.manual);
  try {
    localStorage.setItem("rotateSeconds", String(v));
    localStorage.setItem("rotateManual", manual ? "1" : "0");
  } catch (_) {}
  if (v * 1000 === rotateMs && manual === rotateManual) return;
  rotateMs = v * 1000;
  rotateManual = manual;
  startRotate();
}

const feed = LLGLiveFeed.create({
  onChange: () => render(),
  onCommand: (name, payload) => {
    if (name === "overlay.setRotateSeconds") setRotate(payload);
    else if (name === "overlay.sponsorsChanged") sponsors.refresh();
    else if (name === "overlay.rotateNext" || name === "overlay.rotatePrev") {
      rotateTick += name === "overlay.rotatePrev" ? -1 : 1;
      render();
      if (!rotateManual) startRotate();
    }
  },
});

// ---- desenho ----
function buildGroups() {
  const cars = feed.cars();
  const byKey = new Map();
  cars.forEach((e) => {
    const k = feed.groupKey(e, cars);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(e);
  });
  // piloto sem classe na temporada ("—"): entra so quando ninguem mais tem
  // classe; senao fica de fora, como na tabela
  if (byKey.size > 1) byKey.delete("—");
  const best = (k) => byKey.get(k)[0].position || 999;
  // a classe principal primeiro: a ordem da temporada; sem temporada, a do carro mais a frente
  return [...byKey.keys()]
    .sort((a, b) => feed.classOrder(a) - feed.classOrder(b) || best(a) - best(b))
    .map((k) => ({ key: k, items: byKey.get(k).map((e, i) => ({ e, pos: i + 1, leader: byKey.get(k)[0] })) }));
}

const colsEl = document.getElementById("lbCols");
const lastPageKeys = [];

function columnElement(i) {
  let col = colsEl.children[i];
  if (col) return col;
  col = document.createElement("div");
  col.className = "lb-col";
  col.innerHTML = '<div class="lb-tag"></div><div class="lb-rows"></div>';
  const rows = col.querySelector(".lb-rows");
  for (let r = 0; r < ROWS; r++) {
    const row = document.createElement("div");
    row.className = "lb-row empty";
    row.innerHTML = '<span class="lb-pos"></span><span class="lb-logo"><img alt="" /></span><span class="lb-name"></span><span class="lb-gap"></span>';
    rows.appendChild(row);
  }
  colsEl.appendChild(col);
  return col;
}

// Nome da sessao sempre inteiro: a letra diminui ate 18 px numa linha e, se ainda
// nao couber, o nome vai para duas linhas.
const trackBox = document.querySelector(".lb-track");
const trackEl = document.getElementById("lbTrack");
let fittedName = null;
function fitTrackName(name) {
  if (name === fittedName) return;
  fittedName = name;
  trackEl.textContent = name;
  const fits = (from, to, ok) => {
    for (let px = from; px >= to; px--) {
      trackEl.style.fontSize = `${px}px`;
      if (ok(px)) return true;
    }
    return false;
  };
  trackBox.classList.remove("two");
  if (fits(22, 18, () => trackEl.scrollWidth <= trackEl.clientWidth)) return;
  trackBox.classList.add("two");
  fits(19, 12, (px) => trackEl.scrollWidth <= trackEl.clientWidth && trackEl.scrollHeight <= px * 2 + 4);
}

// Tempo ou voltas, centralizado. A Orbitron nao tem algarismos de largura fixa
// (o 1 e bem mais estreito): no formato de relogio cada digito vai numa caixa
// da mesma largura (.dg no CSS), e o texto nao balanca quando o tempo muda.
const statusEl = document.getElementById("lbStatus");
function setStatus(html) {
  if (statusEl.dataset.raw === html) return;
  statusEl.dataset.raw = html;
  if (/^\d{1,2}(:\d{2})+$/.test(html)) {
    statusEl.innerHTML = html.replace(/[0-9]/g, (d) => `<span class="dg">${d}</span>`).replace(/:/g, '<span class="cl">:</span>');
  } else statusEl.innerHTML = html;
}

// redesenho no limite de FPS do painel (shared/framecap.js)
function render() {
  return LLGFrameCap.run(renderNow, []);
}

function renderNow() {
  const groups = buildGroups();
  document.body.classList.toggle("no-session", !groups.length);
  if (!groups.length) return;
  const multi = groups.length > 1;
  // mais de uma classe: a faixa da classe ocupa a primeira linha, e cada
  // coluna mostra do P1 ao P3
  const rows = multi ? ROWS - 1 : ROWS;
  const { columns } = LLGLeaderCols.layout(groups, rotateTick, rows);

  const overall = groups.reduce((acc, g) => (!acc || (g.items[0].e.position || 999) < (acc.position || 999) ? g.items[0].e : acc), null);
  // em cima o nome da sessao (no lugar da pista); embaixo so o tempo ou as voltas
  const session = feed.session() || {};
  const st = Number(session.state);
  fitTrackName(feed.sessionName(st) || "");
  setStatus(st === 5 ? feed.statusHtml(overall) : LLGLiveFeed.clock(session.timeRemainingSec));
  document.getElementById("lbLeague").textContent = feed.leagueName();

  while (colsEl.children.length > columns.length) colsEl.lastChild.remove();
  columns.forEach((c, i) => {
    const col = columnElement(i);
    col.classList.toggle("has-tag", multi);
    const tag = col.querySelector(".lb-tag");
    if (multi) {
      const color = feed.classColor(c.key);
      tag.style.background = color;
      tag.style.color = LLGColors.readableOnColor(color);
      tag.textContent = feed.classLabel(c.key);
    }
    // pagina nova nesta coluna: as linhas entram de novo (vertical, como na tabela)
    if (lastPageKeys[i] !== undefined && lastPageKeys[i] !== c.pageKey) {
      col.classList.remove("turn");
      void col.offsetWidth;
      col.classList.add("turn");
    }
    lastPageKeys[i] = c.pageKey;

    col.querySelectorAll(".lb-row").forEach((row, r) => {
      row.hidden = r >= rows; // a linha que a faixa da classe tomou
      const it = r < rows ? c.items[r] : null;
      row.classList.toggle("empty", !it);
      if (!it) return;
      row.classList.toggle("player", !!it.e.isPlayer);
      row.querySelector(".lb-pos").textContent = String(it.pos);
      feed.applyCarLogo(row.querySelector(".lb-logo img"), it.e);
      row.querySelector(".lb-name").textContent = feed.shortName(it.e);
      const gap = feed.gap(it.e, it.leader);
      const gapEl = row.querySelector(".lb-gap");
      gapEl.textContent = gap.text;
      gapEl.classList.toggle("leader", !!gap.leader);
    });
  });
  lastPageKeys.length = columns.length;
}

function fitToWindow() {
  document.documentElement.style.zoom = String(Math.max(0.3, window.innerWidth / BASE_WIDTH));
}
window.addEventListener("resize", fitToWindow);
fitToWindow();

// ---- patrocinadores: a cada 20 s, um deles ocupa o lugar do nome da liga por 7 s ----
const SPONSOR_EVERY_MS = 20000;
const SPONSOR_SHOW_MS = 7000;
let sponsorIdx = 0;
const sponsors = LLGSponsors.create({
  onChange: (list) => {
    sponsorIdx = 0;
    document.getElementById("lbFoot").classList.toggle("has-sponsor", list.length > 0);
    if (!list.length) document.getElementById("lbSponsor").classList.remove("on");
  },
});
function sponsorTurn() {
  const list = sponsors.list;
  if (!list.length) return;
  const el = document.getElementById("lbSponsor");
  sponsors.show(document.getElementById("lbSponsorPlate"), list[sponsorIdx % list.length]);
  sponsorIdx = LLGSponsors.nextIndex(sponsorIdx, list.length);
  setTimeout(() => el.classList.add("on"), 300); // tempo da imagem carregar
  setTimeout(() => el.classList.remove("on"), 300 + SPONSOR_SHOW_MS);
}
setInterval(sponsorTurn, SPONSOR_EVERY_MS + SPONSOR_SHOW_MS);
sponsors.start();

startRotate();
feed.connect();
