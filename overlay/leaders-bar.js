// overlay/leaders-bar.js
// Letreiro dos lideres (para o OBS): a pista e a volta a esquerda e colunas de
// 4 pilotos, com o logo do carro e a diferenca para o lider (o da classe, com
// mais de uma classe). Quais classes aparecem em cada coluna: shared/leadercols.js.
// Dados, nomes e diferencas: shared/livefeed.js (o mesmo da barra de rolagem).
// As colunas que rodam viram junto com o rodizio da tabela (o mesmo tempo, e o
// botao Rodizio do painel vira os dois).

const BASE_WIDTH = 1300; // largura do desenho em px (leaders-bar.css)
const ROWS = 4;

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

// redesenho no limite de FPS do painel (shared/framecap.js)
function render() {
  return LLGFrameCap.run(renderNow, []);
}

function renderNow() {
  const groups = buildGroups();
  document.body.classList.toggle("no-session", !groups.length);
  if (!groups.length) return;
  const { columns } = LLGLeaderCols.layout(groups, rotateTick, ROWS);
  const multi = groups.length > 1;

  const overall = groups.reduce((acc, g) => (!acc || (g.items[0].e.position || 999) < (acc.position || 999) ? g.items[0].e : acc), null);
  document.getElementById("lbTrack").textContent = feed.trackName();
  document.getElementById("lbStatus").innerHTML = feed.statusHtml(overall);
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
      const it = c.items[r];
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

startRotate();
feed.connect();
