// overlay/ticker.js
// Barra de classificacao (para o OBS): a classificacao geral passando da
// direita para a esquerda em velocidade constante, sem parar, com o intervalo
// para o carro da frente. Cada carro ocupa uma caixa de largura fixa: a volta
// da barra tem sempre o mesmo tamanho e os dados mudam sem ela dar saltos.
// Dados, nomes e intervalos: shared/livefeed.js (o mesmo do letreiro dos lideres).

const BASE_WIDTH = 1920; // largura do desenho em px (ticker.css)
const ITEM_W = 460; // --item-w em ticker.css
const LABEL_W = 152; // rotulo fixo a esquerda, com a borda
const params = new URLSearchParams(location.search);
const SPEED = Math.max(10, Math.min(600, Number(params.get("speed")) || 90)); // px por segundo

const trackEl = document.getElementById("tkTrack");
let cars = [];
let classPos = []; // posicao de cada carro dentro da classe (mesma ordem de cars)
let multiClass = false;
let copies = 0;
let count = 0;
let offset = 0; // quanto a barra ja andou (px, negativo)

const feed = LLGLiveFeed.create({ onChange: () => render() });

function formatLap(ms) {
  if (!(ms > 0)) return "";
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

function makeItem() {
  const el = document.createElement("div");
  el.className = "tk-item";
  el.innerHTML = '<span class="tk-pos"></span><span class="tk-num"></span><span class="tk-name"></span><span class="tk-logo"><img alt="" /></span><span class="tk-gap"></span>';
  return el;
}

// quantas voltas da lista cabem: sempre o bastante para a janela nunca ter buraco
function rebuild(n) {
  const loopW = n * ITEM_W;
  const view = BASE_WIDTH - LABEL_W;
  const need = Math.max(2, Math.ceil(view / loopW) + 1);
  if (n === count && need === copies) return;
  count = n;
  copies = need;
  trackEl.replaceChildren(...Array.from({ length: n * need }, makeItem));
  if (offset <= -loopW) offset = 0;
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
  rebuild(cars.length);
  const items = trackEl.children;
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
  const loopW = count * ITEM_W;
  while (offset <= -loopW) offset += loopW;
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

feed.connect();
