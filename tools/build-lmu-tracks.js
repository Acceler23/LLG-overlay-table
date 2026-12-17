// tools/build-lmu-tracks.js
// Gera overlay/lmu-tracks.js com as pistas do Le Mans Ultimate: o nome que o
// jogo manda ao vivo -> nome curto, pais e tracado para mostrar. A lista vem da
// API local do jogo (GET /rest/sessions/getTracksAll), entao o LMU precisa
// estar aberto. Alguns nomes ao vivo nao estao na API ("Paul Ricard - ELMS"):
// eles saem dos resultados gravados pelo jogo, se a pasta for informada.
//
// Uso: node tools/build-lmu-tracks.js ["<Le Mans Ultimate>/UserData/Log/Results"]
// Rode de novo quando o jogo ganhar pista. Pista fora da lista aparece com o
// nome do jogo, como antes.

const fs = require("fs");
const path = require("path");

const URL = `http://127.0.0.1:${process.env.LMU_API_PORT || 6397}/rest/sessions/getTracksAll`;

// nome oficial da pista -> nome curto (o track-names.js continua valendo por cima)
const SHORT = {
  "Algarve International Circuit": "Portimão",
  "Autodromo Enzo e Dino Ferrari": "Imola",
  "Autodromo Nazionale Monza": "Monza",
  "Autódromo José Carlos Pace": "Interlagos",
  "Bahrain International Circuit": "Bahrain",
  "Circuit de Barcelona": "Barcelona",
  "Circuit de Spa-Francorchamps": "Spa-Francorchamps",
  "Circuit de la Sarthe": "Le Mans",
  "Circuit of the Americas": "COTA",
  "Daytona International Speedway": "Daytona",
  "Fuji Speedway": "Fuji",
  "Grand Prix of Long Beach": "Long Beach",
  "Indianapolis Motor Speedway": "Indianapolis",
  "Lusail International Circuit": "Lusail",
  "Michelin Raceway Road Atlanta": "Road Atlanta",
  "Paul Ricard Circuit": "Paul Ricard",
  "Sebring International Raceway": "Sebring",
  "Silverstone Circuit": "Silverstone",
  "Watkins Glen": "Watkins Glen",
  "WeatherTech Raceway Laguna Seca": "Laguna Seca",
};

// tracado alternativo -> o que aparece na segunda linha. O principal fica sem
// nada (a segunda linha mostra o pais).
const LAYOUT = {
  MONZAWEC_GRANDE: "Curva Grande",
  BAHRAINWEC_ENDCE: "Endurance",
  BAHRAINWEC_OUTER: "Outer",
  BAHRAINWEC_PADDOCK: "Paddock",
  SPAWEC_ENDCE: "Endurance",
  LEMANSWEC_MULSANNE: "Mulsanne",
  COTAWEC_NATIONAL: "National",
  DAYTONARC: "",
  FUJIWEC_CL: "Classic",
  INDIANAPOLIS_RC: "",
  QATARWEC_SHORT: "Short",
  PAULRICARD1A: "1A",
  "PAULRICARD1A-V2": "1A-V2",
  "PAULRICARD1A-V2-SHORT": "1A-V2 Short",
  PAULRICARD3A: "3A",
  SEBRINGWEC_SCHOOL: "School",
  SILVERSTONE_INTERNATIONAL: "International",
  SILVERSTONE_NATIONAL: "National",
  WATKINSGLEN: "",
  WATKINSGLEN_SHORT: "Short",
};

// codigo do pais -> nome em ingles, o mesmo dos arquivos de bandeira
const COUNTRY = {
  PT: "Portugal", IT: "Italy", BR: "Brazil", BH: "Bahrain", ES: "Spain", BE: "Belgium", FR: "France",
  US: "United States Of America", JP: "Japan", QA: "Qatar", GB: "United Kingdom", DE: "Germany", AU: "Australia",
  CA: "Canada", MX: "Mexico", CN: "China", AE: "United Arab Emirates", SA: "Saudi Arabia", NL: "Netherlands", AT: "Austria",
};

const tag = (text, name) => ((text.match(new RegExp(`<${name}>([^<]*)`)) || [])[1] || "").trim();

(async () => {
  const res = await fetch(URL, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`O jogo respondeu HTTP ${res.status}`);
  const list = (await res.json()).filter((t) => t.countryCode); // sem o showroom
  const tracks = {};
  const byEvent = new Map();
  for (const t of list) {
    const venue = t.trackName;
    const country = COUNTRY[t.countryCode];
    if (!country) console.warn(`País sem nome na lista: ${t.countryCode} (${venue})`);
    if (!SHORT[venue]) console.warn(`Pista sem nome curto: ${venue}`);
    const entry = [SHORT[venue] || venue, country || "", "", venue];
    tracks[venue] = entry;
    byEvent.set(t.grandPrixName, entry);
    if (t.sceneDesc in LAYOUT) {
      tracks[t.grandPrixName] = [entry[0], entry[1], LAYOUT[t.sceneDesc], venue];
    } else if (/_/.test(t.sceneDesc)) {
      console.warn(`Traçado sem nome na lista: ${t.sceneDesc} (${t.grandPrixName})`);
      tracks[t.grandPrixName] = [entry[0], entry[1], t.grandPrixName, venue];
    }
  }
  // nomes vistos nos resultados que nao estao na API
  const dir = process.argv[2];
  if (dir) {
    for (const f of fs.readdirSync(dir).filter((n) => /\.xml$/i.test(n))) {
      const head = fs.readFileSync(path.join(dir, f), "utf8").slice(0, 8000);
      const live = tag(head, "TrackCourse");
      const entry = byEvent.get(tag(head, "TrackEvent"));
      if (live && entry && !tracks[live]) tracks[live] = entry;
    }
  }
  const keys = Object.keys(tracks).sort((a, b) => a.localeCompare(b));
  const body = keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(tracks[k])},`).join("\n");
  fs.writeFileSync(
    path.join(__dirname, "..", "overlay", "lmu-tracks.js"),
    `// overlay/lmu-tracks.js
// GERADO por tools/build-lmu-tracks.js (lista de pistas da API do Le Mans
// Ultimate). Nao edite aqui: para trocar um nome, use o track-names.js, que tem
// prioridade.
//   "nome que o jogo manda": [nome curto, pais, tracado, nome oficial]
const LMU_TRACKS = {
${body}
};

if (typeof module === "object" && module.exports) module.exports = { LMU_TRACKS };
`
  );
  console.log(`${keys.length} nomes de pista em overlay/lmu-tracks.js`);
})().catch((err) => {
  console.error(`Não deu: ${err.message} (o LMU está aberto?)`);
  process.exitCode = 1;
});
