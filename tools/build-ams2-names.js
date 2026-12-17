// tools/build-ams2-names.js
// Gera overlay/ams2-names.js com os nomes que o Automobilista 2 usa por dentro
// e o nome para mostrar, a partir da pasta data do MultiGame_SeverHost:
//   lists.json          classes do jogo e o nome traduzido delas
//   media-map.json      pistas: cidade (trackVenue), nome oficial e pais
//                       (trackInfo) e o codigo do tracado (trackLayout, o
//                       mesmo das pistas do RLT)
//   track-names.json    pistas com nome ou tracado corrigido a mao
//   vehicle-names.json  carros que o jogo lista com nome generico
//
// Uso: node tools/build-ams2-names.js "<pasta data do MultiGame_SeverHost>"
// Rode de novo quando a lista do servidor mudar (pista ou carro novo).

const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
if (!dir) {
  console.error('Uso: node tools/build-ams2-names.js "<pasta data do MultiGame_SeverHost>"');
  process.exit(1);
}
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const lists = read("lists.json");
const media = read("media-map.json");
let trackFix = {};
let carFix = {};
try {
  trackFix = read("track-names.json");
} catch (_) {}
try {
  carFix = read("vehicle-names.json").names || {};
} catch (_) {}

// pistas: id interno (o "tracado" que o jogo manda) -> [nome, pais, tracado do RLT]
const tracks = {};
for (const t of lists.tracks || []) {
  const id = t.name;
  const info = (media.trackInfo || {})[id] || {};
  const fix = trackFix[id] || {};
  // "Estoril (Cascais)", "Kansai (Suzuka)": o nome de fora e o que o jogo mostra
  const venue = String((media.trackVenue || {})[id] || "").replace(/\s*\(.*\)\s*$/, "").trim();
  const name = fix.name || (media.trackName || {})[id] || venue;
  if (!name) continue;
  tracks[id] = [name, info.nation || "", fix.layout || (media.trackLayout || {})[id] || ""];
}

// classes: nome interno -> nome traduzido (so quando muda alguma coisa)
const classes = {};
for (const c of lists.classes || []) {
  if (c.name && c.translated_name && c.translated_name !== c.name) classes[c.name] = c.translated_name;
}

const sortObj = (o) => Object.fromEntries(Object.keys(o).sort((a, b) => a.localeCompare(b)).map((k) => [k, o[k]]));
const json = (o) => JSON.stringify(sortObj(o), null, 2);

const out = `// overlay/ams2-names.js
// GERADO por tools/build-ams2-names.js (a partir da pasta data do
// MultiGame_SeverHost). Nao edite aqui: para corrigir um nome, use o
// track-names.js (pistas) ou o drivers-config.js (CLASS_NAME_OVERRIDES), que
// tem prioridade sobre esta lista.
//
// Nomes internos do Automobilista 2 e o nome para mostrar:
//   AMS2_TRACKS:      tracado que o jogo manda ("Road_Atlanta") ->
//                     [nome da pista, pais (em ingles), tracado do RLT]
//   AMS2_CLASS_NAMES: classe do jogo ("StockCarV8_2020") -> nome oficial
//   AMS2_CAR_NAMES:   carro com nome generico no jogo -> nome de verdade

const AMS2_TRACKS = ${json(tracks)};

const AMS2_CLASS_NAMES = ${json(classes)};

const AMS2_CAR_NAMES = ${json(carFix)};

if (typeof module === "object" && module.exports) module.exports = { AMS2_TRACKS, AMS2_CLASS_NAMES, AMS2_CAR_NAMES };
`;
const target = path.join(__dirname, "..", "overlay", "ams2-names.js");
fs.writeFileSync(target, out);
console.log(`ams2-names.js: ${Object.keys(tracks).length} pistas, ${Object.keys(classes).length} classes, ${Object.keys(carFix).length} carros`);
