// overlay/ticker.js
// Barra de classificacao (para o OBS): a classificacao geral passando da
// direita para a esquerda em velocidade constante, sem parar, com o intervalo
// para o carro da frente. Cada carro ocupa uma caixa de largura fixa: a volta
// da barra tem sempre o mesmo tamanho e os dados mudam sem ela dar saltos.
// Dados, nomes e intervalos: shared/livefeed.js (o mesmo do letreiro dos lideres).
// LMU: quem tem energia virtual (nao LMP2/LMP3) mostra a energia numa barrinha degrade.
// Entre o ultimo e o primeiro (o fim e o comeco da volta da lista), um
// patrocinador (shared/sponsors.js), o proximo a cada volta da barra.

const BASE_WIDTH = 1920; // largura do desenho em px (ticker.css)
const ITEM_W = 460; // --item-w em ticker.css
const LABEL_W = 152; // rotulo fixo a esquerda, com a borda
const SPONSOR_W = 240; // --sponsor-w em ticker.css
const params = new URLSearchParams(location.search);
const SPEED = Math.max(10, Math.min(600, Number(params.get("speed")) || 90)); // px por segundo

const trackEl = document.getElementById("tkTrack");
let cars = [];
let classPos = []; // posicao de cada carro dentro da classe (mesma ordem de cars)
let multiClass = false;
let copies = 0;
let count = 0;
let offset = 0; // quanto a barra ja andou (px, negativo)
let withSponsor = false; // tem patrocinador entre o fim e o comeco
let passes = 0; // voltas completas da barra (troca o patrocinador)

const sponsors = LLGSponsors.create({ onChange: () => render() });

const feed = LLGLiveFeed.create({
  onChange: () => render(),
  onCommand: (name) => {
    if (name === "overlay.sponsorsChanged") sponsors.refresh();
  },
});

function formatLap(ms) {
  if (!(ms > 0)) return "";
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

function makeItem() {
  const el = document.createElement("div");
  el.className = "tk-item";
  el.innerHTML =
    '<span class="tk-pos"></span><span class="tk-num"></span><span class="tk-name"></span><span class="tk-ve"><i></i><b></b></span><span class="tk-logo"><img alt="" /></span><span class="tk-gap"></span>';
  return el;
}

function makeSponsor() {
  const el = document.createElement("div");
  el.className = "tk-sponsor";
  el.innerHTML = '<div class="tk-sponsor-plate"><img alt="" /></div>';
  return el;
}

const loopWidth = () => count * ITEM_W + (withSponsor ? SPONSOR_W : 0);

// patrocinador de cada copia: a copia k mostra o (voltas + k)-esimo; quando a
// barra da a volta, a copia k ocupa o lugar da k+1, entao nada troca na tela
function showSponsors() {
  const list = sponsors.list;
  if (!withSponsor || !list.length) return;
  trackEl.querySelectorAll(".tk-sponsor").forEach((el, k) => sponsors.show(el.querySelector(".tk-sponsor-plate"), list[(passes + k) % list.length]));
}

const hasVe = (e) => feed.game() === "lmu" && typeof e.virtualEnergy === "number" && !/LMP\s*[23]/i.test(String(e.carClass || ""));

// quantas voltas da lista cabem: sempre o bastante para a janela nunca ter buraco
function rebuild(n, sponsor) {
  const loopW = n * ITEM_W + (sponsor ? SPONSOR_W : 0);
  const view = BASE_WIDTH - LABEL_W;
  const need = Math.max(2, Math.ceil(view / loopW) + 1);
  if (n === count && need === copies && sponsor === withSponsor) return;
  count = n;
  copies = need;
  withSponsor = sponsor;
  const els = [];
  for (let c = 0; c < need; c++) {
    for (let i = 0; i < n; i++) els.push(makeItem());
    if (sponsor) els.push(makeSponsor());
  }
  trackEl.replaceChildren(...els);
  if (offset <= -loopW) offset = 0;
  showSponsors();
}

function fill(el, e, i) {
  el.classList.toggle("player", !!e.isPlayer);
  el.querySelector(".tk-pos").textContent = String(e.position || i + 1);
  const num = el.querySelector(".tk-num");
  const key = feed.groupKey(e, cars);
  const color = feed.classColor(key);
  // com mais de uma classe, a posicao na classe; com uma so, o numero do carro
  const n = multiClass ? String(classPos[i]) : feed.carNumber(e);
  num.textContent = n || feed.classLabel(key).slice(0, 4);
  num.style.background = color;
  num.style.color = LLGColors.readableOnColor(color);
  el.querySelector(".tk-name").textContent = feed.shortName(e);
  // energia virtual (LMU): barrinha degrade com a %
  const ve = hasVe(e);
  el.classList.toggle("has-ve", ve);
  if (ve) {
    const pct = Math.round(Math.max(0, Math.min(1, e.virtualEnergy)) * 100);
    el.querySelector(".tk-ve i").style.width = `${100 - pct}%`;
    el.querySelector(".tk-ve b").textContent = `${pct}%`;
  }
  feed.applyCarLogo(el.querySelector(".tk-logo img"), e);
  // intervalo para o carro da frente; o primeiro mostra LIDER (fora da
  // corrida, a melhor volta dele)
  const gap = feed.gap(e, cars[i - 1] || e, feed.isRace() ? "LÍDER" : formatLap(e.fastestLapMs) || "LÍDER");
  const gapEl = el.querySelector(".tk-gap");
  gapEl.textContent = gap.text;
  gapEl.classList.toggle("leader", !!gap.leader && gap.text === "LÍDER");
}

function render() {
  return LLGFrameCap.run(renderNow, []);
}

function renderNow() {
  cars = feed.cars();
  document.body.classList.toggle("no-session", !cars.length);
  if (!cars.length) return;
  const seen = {};
  classPos = cars.map((e) => {
    const key = feed.groupKey(e, cars);
    seen[key] = (seen[key] || 0) + 1;
    return seen[key];
  });
  multiClass = Object.keys(seen).length > 1;
  rebuild(cars.length, sponsors.list.length > 0);
  const items = trackEl.querySelectorAll(".tk-item");
  for (let k = 0; k < items.length; k++) fill(items[k], cars[k % cars.length], k % cars.length);
}

// ---- movimento: velocidade constante, sem depender de quantos quadros/s ----
let lastT = null;
let lastDraw = 0;

function frame(t) {
  requestAnimationFrame(frame);
  const dt = lastT == null ? 0 : Math.min(0.1, (t - lastT) / 1000); // aba parada: nao da salto
  lastT = t;
  if (!count || LLGFrameCap.isHidden()) return;
  offset -= SPEED * dt;
  const loopW = loopWidth();
  let wrapped = false;
  while (offset <= -loopW) {
    offset += loopW;
    wrapped = true;
  }
  if (wrapped) {
    passes++;
    showSponsors();
  }
  // limite de FPS do painel: so redesenha na taxa escolhida (a posicao segue o relogio)
  const cap = LLGFrameCap.get();
  if (cap > 0 && t - lastDraw < 1000 / cap) return;
  lastDraw = t;
  trackEl.style.transform = `translate3d(${offset.toFixed(2)}px, 0, 0)`;
}
requestAnimationFrame(frame);

function fitToWindow() {
  document.documentElement.style.zoom = String(Math.max(0.3, window.innerWidth / BASE_WIDTH));
}
window.addEventListener("resize", fitToWindow);
fitToWindow();

sponsors.start();
feed.connect();
