const CLASS_NAME_OVERRIDES = {
  "SafetyCar": "Safety Car",
  "ARC_Cam": "ARC Camaro",
  "Cat620R": "Caterham 620R",
  "Cat_Academy": "Caterham Academy",
  "Cat_Superlight": "Caterham Superlight",
  "Cat_Supersport": "Caterham Supersport",
  "CopaClassicFL": "Copa Classic FL",
  "CopaClassicB": "Copa Classic B",
  "CopaTruck": "Copa Truck",
  "CopaFusca": "Copa Fusca",
  "Montana": "Copa Montana",
  "CopaUno": "Copa Uno",
  "DPI": "DPI",
  "F-Hitech_Gen1": "F-Hitech Gen 1",
  "F-Hitech_Gen2": "F-Hitech Gen 2",
  "F-3": "Formula 3",
  "F-Classic_Gen1": "F-Classic Gen 1",
  "F-Classic_Gen2": "F-Classic Gen 2",
  "F-Classic_Gen3": "F-Classic Gen 3",
  "F-Classic_Gen4": "F-Classic Gen 4",
  "F-Dirt": "Formula Dirt",
  "FE-G1": "F-Edge",
  "F-Inter": "F-Inter",
  "F-Junior": "F-Junior",
  "F-Retro_Gen1": "F-Retro Gen 1",
  "F-Retro_Gen2": "F-Retro Gen 2",
  "F-Retro_Gen3": "F-Retro Gen 3",
  "F-Trainer": "F-Trainer",
  "F-Trainer_A": "F-Trainer Advanced",
  "F-Ultimate_Gen1": "F-Ultimate Gen 1",
  "F-Ultimate_Gen2": "F-Ultimate Gen 2",
  "F-Ultimate": "F-Ultimate",
  "F-USA_2023": "F-USA 2023",
  "F-USA_Gen1": "F-USA Gen 1",
  "F-USA_Gen2": "F-USA Gen 2",
  "F-USA_Gen3": "F-USA Gen 3",
  "F-V10_Gen1": "F-V10 Gen 1",
  "F-V10_Gen2": "F-V10 Gen 2",
  "F-V10_Gen3": "F-V10 Gen 3",
  "F-V8_Gen1": "F-V8 Gen 1",
  "F-V8_Gen2": "F-V8 Gen 2",
  "F-Reiza": "F-V8 Gen 3",
  "F-Vee": "F-Vee",
  "F-Vee_Gen2": "F-Vee Gen 2",
  "F-Vintage_Gen1": "F-Vintage Gen 1",
  "F-Vintage_Gen2": "F-Vintage Gen 2",
  "G40Cup": "G40 Cup",
  "G55Supercup": "G55 Supercup",
  "Group A": "Group A",
  "Group C": "Group C",
  "TC70S": "GT Classics",
  "GTOpen": "GT Open",
  "GT1": "GT1",
  "GT1_05": "GT1 '05",
  "GT2_05": "GT2 '05",
  "GT3": "GT3",
  "GT3_Gen2": "GT3 Gen 2",
  "GT4": "GT4",
  "GT5": "GT5",
  "GTE": "GTE",
  "GTR_04": "GTR '04",
  "Hot Cars": "Hot Cars",
  "Hypercars": "Hypercars",
  "Kart125cc": "Kart 125cc",
  "KartGX390": "Kart GX390",
  "KartRental": "Kart Rental",
  "KartShifter": "Kart Shifter",
  "Kartcross": "Kartcross",
  "LancerCup": "Lancer Cup",
  "LES_2025": "Ligier Cup",
  "LMDh": "LMDh",
  "LMP1_05": "LMP1 '05",
  "LMP2_05": "LMP2 '05",
  "LMP2_Gen1": "LMP2 Gen 1",
  "LMP2": "LMP2",
  "MiniChallenge": "Mini Challenge",
  "OldStock": "Old Stock",
  "Opala79": "Opala '79",
  "opala 86": "opala '86",
  "P1": "P1",
  "P1Gen2": "P1 Gen 2",
  "P2": "P2",
  "P3": "P3",
  "P4": "P4",
  "Carrera Cup": "Carrera Cup",
  "Procar": "M1 Procar",
  "RX": "Rallycross",
  "SprintRace": "Sprint Race",
  "StockCar99": "Stock Car '99",
  "StockCarV8": "Stock Car '19",
  "StockCarV8_2020": "StockCar '20",
  "StockCarV8_2021": "StockCar '21",
  "StockCarV8_2022": "StockCar '22",
  "StockCarV8_2023": "StockCar '23",
  "StockCarV8_2024": "StockCar '24",
  "Stock_USA_Gen1": "Stock USA Gen1",
  "Stock_USA_Gen2": "Stock USA Gen2",
  "Stock_USA_Gen3": "Stock USA Gen3",
  "Stock_USA_Gen3_LM": "Stock USA Gen3 LM",
  "Street": "Street",
  "STT": "Trophy Trucks",
  "Super Trofeo": "Super Trofeo",
  "S96T": "Diablo Trofeo",
  "SuperV8": "Super V8",
  "Supercars": "Super Cars",
  "SuperKart": "Super Kart",
  "TSICup": "TSI Cup",
  "TC60S": "Vintage Tier 1",
  "TC60S2": "Vintage Tier 2",

  //Cars
  "Porsche 911 GT3 Cup 4.0": "Cup Pro",
  "Porsche 911 GT3 Cup 3.8": "Cup AM",
  "Mitsubishi Lancer RS": "Lancer PRO",
  "Mitsubishi Lancer R": "Lancer AM",
  "Ligier JS2 R": "GT",
  "Ligier JS P4": "P4",
  "Volkswagen Virtus": "Virtus",
  "Volkswagen Virtus GTS": "Virtus GTS",
  "Volkswagen Polo": "Polo",
  "Volkswagen Polo GTS": "Polo GTS",
};

const CLASS_COLORS = {
  "SafetyCar": "#fffb00",
  "ARC_Cam": "#f4ce25",
  "Cat620R": "#85ce26",
  "Cat_Academy": "#85ce26",
  "Cat_Superlight": "#85ce26",
  "Cat_Supersport": "#85ce26",
  "CopaClassicFL": "#fcf300",
  "CopaClassicB": "#d8251c",
  "CopaTruck": "#ffe126",
  "CopaFusca": "#ae2e27",
  "Montana": "#ae8136",
  "CopaUno": "#f6f95d",
  "DPI": "#ed5a00",
  "Ferrari Challenge": "#f50303",
  "F-Hitech_Gen1": "#40bbff",
  "F-Hitech_Gen2": "#c63232",
  "F-3": "#37a2d6",
  "F-Classic_Gen1": "#f50303",
  "F-Classic_Gen2": "#f50303",
  "F-Classic_Gen3": "#f50303",
  "F-Classic_Gen4": "#f50303",
  "F-Dirt": "#ef7625",
  "FE-G1": "#14be47",
  "F-Inter": "#e2141f",
  "F-Junior": "#334372",
  "F-Retro_Gen1": "#e19560",
  "F-Retro_Gen2": "#8e2a4e",
  "F-Retro_Gen3": "#456843",
  "F-Trainer": "#f0eb27",
  "F-Trainer_A": "#ce6e12",
  "F-Ultimate_Gen1": "#ff2727",
  "F-Ultimate_Gen2": "#0df9f2",
  "F-Ultimate": "#26a6ff",
  "F-USA_2023": "#d86c12",
  "F-USA_Gen1": "#000000",
  "F-USA_Gen2": "#26bc7e",
  "F-USA_Gen3": "#e0222f",
  "F-V10_Gen1": "#005ce7",
  "F-V10_Gen2": "#dc2625",
  "F-V10_Gen3": "#ddbc17",
  "F-V8_Gen1": "#1e6fbd",
  "F-V8_Gen2": "#fec90a",
  "F-Reiza": "#da0014",
  "F-Vee": "#ec1c26",
  "F-Vee_Gen2": "#ed1c24",
  "F-Vintage_Gen1": "#227164",
  "F-Vintage_Gen2": "#8f1900",
  "G40Cup": "#f0800d",
  "G55Supercup": "#f0800d",
  "Group A": "#c9c9c9",
  "Group C": "#0a439c",
  "TC70S": "#999185",
  "GTOpen": "#d50000",
  "GT1": "#cdcdcd",
  "GT1_05": "#46d4f2",
  "GT2": "#f0ca19",
  "GT2_05": "#f0ca19",
  "GT3": "#006630",
  "LMGT3": "#006630",
  "GT3_Gen2": "#00a950",
  "GT4": "#5b616a",
  "GT5": "#3144e6",
  "LMGTE": "#f0ca19",
  "GTE": "#ec0030",
  "GTR_04": "#dae1e2",
  "Hot Cars": "#f2e2b4",
  "Kart125cc": "#2cb06e",
  "KartGX390": "#4adad9",
  "KartRental": "#f03232",
  "KartShifter": "#ec7034",
  "Kartcross": "#f1cf3b",
  "LancerCup": "#da171b",
  "LES_2025": "#dcac03",
  "LMDh": "#3f4349",
  "Hypercars": "#eaca62", // AMS2: hipercarros de rua
  "Hypercar": "#aa0000", // LMU: classe Hypercar (LMH/LMDh), ver LMU_CLASS_NAMES
  "Innovative": "#000000", // LMU: Garage 56 (Camaro ZL1 da Hendrick)
  "LMP1_05": "#f22a3e",
  "LMP1": "#f22a3e",
  "LMP2_05": "#e5e25c",
  "LMP2_Gen1": "#3144e6",
  "LMP2": "#3852a4",
  "LMP3": "#6d076d",
  "LMP2 ELMS": "#163dbb",
  "MiniChallenge": "#dddddd",
  "OldStock": "#ffcb06",
  "Opala79": "#8c4ab0",
  "opala 86": "#125ce0",
  "P1": "#c42323",
  "P1Gen2": "#c42323",
  "P2": "#bf9e14",
  "P3": "#1e1e1e",
  "P4": "#b946bc",
  "Porsche Cup": "#ce0a24",
  "Carrera Cup": "#ce0a24",
  "Procar": "#353188",
  "RX": "#9dd000",
  "SprintRace": "#f51925",
  "StockCar99": "#e40a14",
  "StockCarV8": "#ffffff",
  "StockCarV8_2020": "#ffffff",
  "StockCarV8_2021": "#e6c156",
  "StockCarV8_2022": "#e6c156",
  "StockCarV8_2023": "#06a9eb",
  "StockCarV8_2024": "#06a9eb",
  "Stock_USA_Gen1": "#f93c20",
  "Stock_USA_Gen2": "#5ff3fd",
  "Stock_USA_Gen3": "#fef332",
  "Stock_USA_Gen3_LM": "#f52045",
  "Street": "#65d3d3",
  "STT": "#ef7d1c",
  "Super Trofeo": "#ffffff",
  "S96T": "#e42938",
  "SuperV8": "#ff2f25",
  "Supercars": "#c7c7c7",
  "SuperKart": "#0a61ce",
  "TSICup": "#001e50",
  "TCX": "#0065b1",
  "TC60S": "#df8826",
  "TC60S2": "#a2a2a1",

  //Cars
  "Porsche 911 GT3 Cup 4.0": "#d11212",
  "Porsche 911 GT3 Cup 3.8": "#128512",
  "Mitsubishi Lancer RS": "#d11212",
  "Mitsubishi Lancer R": "#128512",
  "Ligier JS2 R": "#d11212",
  "Ligier JS P4": "#1d60dd",
  "Volkswagen Virtus": "#d32a2a",
  "Volkswagen Virtus GTS": "#640909",
  "Volkswagen Polo": "#1c6199",
  "Volkswagen Polo GTS": "#1f357e",

  //Driver Class
  "Amador": "#bd0000",
  "Pro": "#009200",
};

const DEFAULT_COLOR = "rgb(0, 98, 255)";

// Logo de cada carro (arquivo na pasta cars/ do repositorio de imagens).
// A chave pode ser:
//   - o nome inteiro do carro, como o jogo informa ("Copa Uno")
//   - a primeira palavra do nome, a marca ("Porsche" vale para "Porsche 911 GT3 R")
//   - um trecho com "*" na frente: vale para qualquer carro com aquele trecho no
//     nome, sem diferenciar maiusculas ("*Corvette" pega "Chevrolet Corvette C8.R").
//     Tem prioridade sobre a marca, para um modelo com logo proprio dentro de
//     outra marca.
const CAR_LOGOS = {
  // marcas do Le Mans Ultimate que faltavam (a chave e a primeira palavra do modelo)
  "Lexus": "lexus.png",
  //Corvette: logo proprio, tambem nos carros com nome "Chevrolet Corvette ..."
  "Corvette": "corvette.png",
  "*Corvette": "corvette.png",
  "Genesis": "genesis.png",
  "Glickenhaus": "glickenhaus.png",
  "Vanwall": "vanwall.png",
  "Duqueine": "duqueine.png",
  "Isotta": "isotta.fraschini.png",
  // GT1 e GT2 2005 do AMS2 ("Saleen S7-R GT1", "Spyker C8 Spyder GT2-R", "TVR Tuscan T400R GT2")
  "Saleen": "saleen.png",
  "Spyker": "spyker.png",
  "TVR": "tvr.png",
  // LMU (LMP3) e AMS2 que estavam sem logo
  "ADESS": "adess.png",
  "Gillet": "gillet.png",
  "Lister": "lister.png",
  "Citroen": "citroen.png",
  "Citroën": "citroen.png",
  // marcas com logo na pasta cars/ (AC, ACC, rFactor 2 e outros); a marca e a
  // primeira palavra do nome do carro, sem diferenciar maiusculas
  "*Alfa Romeo": "alfa.romeo.png",
  "Alfa": "alfa.romeo.png",
  "*Austin Healey": "austinhealey.png",
  "*Austin-Healey": "austinhealey.png",
  "*De Tomaso": "detomaso.png",
  "DeTomaso": "detomaso.png",
  "*Eagle Weslake": "eagleweslake.png",
  "*Gordon Murray": "gordonmurray.png",
  "GMA": "gordonmurray.png",
  "*Lynk": "lynkco.png",
  "*Matra": "matrasimca.png",
  "*Spania": "spaniagta.png",
  "Abarth": "abarth.png",
  "AMC": "amc.png",
  "Apollo": "apollo.png",
  "Ariel": "ariel.png",
  "BAC": "bac.png",
  "BRM": "brm.png",
  "Bugatti": "bugatti.png",
  "Buick": "buick.png",
  "Chaparral": "chaparral.png",
  "Chevron": "chevron.png",
  "Chrysler": "chrysler.png",
  "Datsun": "datsun.png",
  "Donkervoort": "donkervoort.png",
  "Eagle": "eagle.png",
  "Elemental": "elemental.png",
  "Exomotive": "exomotive.png",
  "HDT": "hdt.png",
  "Hennessey": "hennessey.png",
  "Holden": "holden.png",
  "HSV": "hsv.png",
  "Hyundai": "hyundai.png",
  "Infiniti": "infiniti.png",
  "Koenigsegg": "koenigsegg.png",
  "Lancia": "lancia.png",
  "Mercury": "mercury.png",
  "Merkur": "merkur.png",
  "MG": "mg.png",
  "NIO": "nio.png",
  "Oldsmobile": "oldsmobile.png",
  "Opel": "opel.png",
  "Pagani": "pagani.png",
  "Plymouth": "plymouth.png",
  "Pontiac": "pontiac.png",
  "RAESR": "raesr.png",
  "Reiter": "reiter.png",
  "Rimac": "rimac.png",
  "Shelby": "shelby.png",
  "SRT": "srt.png",
  "Subaru": "subaru.png",
  "Vauxhall": "vauxhall.png",
  "Vuhl": "vuhl.png",
  "XPeng": "xpeng.png",
  "Zenvo": "zenvo.png",
  //Acura
  "Acura": "acura.png",
  //Alpine
  "Alpine": "alpine.png",
  //Aston Martin
  "Aston": "aston_martin.png",
  //Audi
  "Audi": "audi.png",
  //Bentley
  "Bentley": "bentley.png",
  //BMw
  "BMW": "bmw.png",
  //Brabham
  "Brabham": "brabham.png",
  //Cadillac
  "Cadillac": "cadillac.png",
  //Caterham
  "Caterham": "caterham.png",
  //Chevrolet
  "Chevrolet": "chevrolet.png",
  "MetalMoro AJR Chevrolet": "chevrolet.png",
  "MetalMoro AJR Gen2 Chevrolet": "chevrolet.png",
  "Camaro SafetyCar": "chevrolet.png",
  "ARC Camaro": "chevrolet.png",
  "*Camaro": "chevrolet.png", // LMU: Camaro ZL1 (Garage 56)
  "Copa Montana": "chevrolet.png",
  //Dallara
  "Dallara": "dallara.png",
  //Dodge
  "Dodge": "dodge.png",
  //Ferrari
  "Ferrari": "ferrari.png",
  "Milano": "ferrari.png",
  //Fiat
  "Fiat": "fiat.png",
  "Copa Uno": "fiat.png",
  "Uno": "fiat.png",
  //Ford
  "Ford": "ford.png",
  "MetalMoro MRX Duratec P4": "ford.png",
  "MetalMoro MRX Duratec Turbo P3": "ford.png",
  "MetalMoro MRX Duratec Turbo P2": "ford.png",
  "Reynard 95i Ford-Cosworth": "ford.png",
  "Lola T95/00 Ford-Cosworth": "ford.png",
  "Reynard 98i Ford-Cosworth": "ford.png",
  "Lola T98/00 Ford-Cosworth": "ford.png",
  "Reynard 2Ki Ford-Cosworth": "ford.png",
  "Lola B2K00 Ford-Cosworth": "ford.png",
  "Swift 009c Ford-Cosworth": "ford.png",
  //Ginetta
  "Ginetta": "ginetta.png",
  //Honda
  "Honda": "honda.png",
  "MetalMoro MRX Honda P3": "honda.png",
  "MetalMoro AJR Honda": "honda.png",
  "MetalMoro AJR Gen2 Honda": "honda.png",
  "Reynard 95i Honda": "honda.png",
  "Reynard 98i Honda": "honda.png",
  "Reynard 2Ki Honda": "honda.png",
  //Iveco
  "Iveco": "iveco.png",
  //Jaguar
  "Jaguar": "jaguar.png",
  //Judd
  "Judd": "judd.png",
  "MetalMoro AJR Judd": "judd.png",
  //KTM
  "KTM": "ktm.png",
  //Lamborghini
  "Lamborghini": "lamborghini.png",
  //Ligier
  "Ligier": "ligier.png",
  //Lola
  "Lola": "lola.png",
  //Lotus
  "Lotus": "lotus.png",
  //Man
  "Man": "man.truck.png",
  //Maseratti
  "Maserati": "maserati.png",
  //Mazda
  "Mazda": "mazda.png",
  //McLaren
  "McLaren": "mclaren.png",
  //MCR
  "MCR": "mcr.png",
  //Mercedes
  "Mercedes-AMG": "mercedes.png",
  "Mercedes-Benz": "mercedes.png",
  "Mercedes": "mercedes.png",
  "Reynard 95i Mercedes-Benz": "mercedes.png",
  "Lola T95/00 Mercedes-Benz": "mercedes.png",
  "Reynard 98i Mercedes-Benz": "mercedes.png",
  "Reynard 2Ki Mercedes-Benz": "mercedes.png",
  "Sauber Mercedes C9": "mercedes.png",
  //Mini
  "MINI": "mini.png",
  //Mitsubishi
  "Mitsubishi": "mitsubishi.png",
  //Nissan
  "Nissan": "nissan.png",
  "MetalMoro AJR Nissan": "nissan.png",
  "MetalMoro AJR Gen2 Nissan": "nissan.png",
  //Oreca
  "Oreca": "oreca.png",
  //Panoz
  "Panoz": "panoz.png",
  //Peugeot
  "Peugeot": "peugeot.png",
  //Porsche
  "Porsche": "porsche.png",
  //Puma
  "Puma": "puma.png",
  //Radical
  "Radical": "radical.png",
  //Renault
  "Renault": "renault.png",
  //Roco
  "Roco": "roco.png",
  //Sigma
  "Sigma": "sigma.png",
  //Toyota
  "Toyota": "toyota.png",
  "Reynard 98i Toyota": "toyota.png",
  "Reynard 2Ki Toyota": "toyota.png",
  "Lola B2K00 Toyota": "toyota.png",
  //Ultima
  "Ultima": "ultima.png",
  //Volkswagen
  "Volkswagen": "volkswagen.png",
  "Gol": "volkswagen.png",
  "Fusca": "volkswagen.png",
  "Copa Fusca": "volkswagen.png",
  "Passat": "volkswagen.png",
  //volvo
  "Volvo": "volvo.png",
  "Vulkan": "volvo.png",
};

const RLT_INGAME_MAP = {
};

// Logo de cada equipe (arquivo na pasta teams/ do repositorio de imagens).
// Sem entrada aqui, o arquivo e o nome da equipe em minusculas com "_"
// ("Hell Machine" -> hell_machine.png). A chave pode ser:
//   - o nome exato da equipe ("Apex")
//   - um trecho com "*" na frente: vale para qualquer equipe com aquele trecho
//     no nome, sem diferenciar maiusculas. Serve para o nome que o jogo informa
//     (LMU sem temporada do RLT), que costuma ter mais coisa:
//       "*WRT": "wrt.png",      pega "BMW M Team WRT"
const TEAM_LOGO_OVERRIDES = {
  "E.C.H.O": "echo.png",
  "E.C.H.O.": "echo.png",
  "Apex": "apex_racing.png",
  "Heat": "heat_racing.png",
  "Overtake": "overtake_simracing.png",
  "Calangos": "calango.png",
  "Martins": "team_martins.png",
  "VTT": "vtt_motorsport.png",
  "DIMA": "dima_racing.png",
};

// Pontos por posicao de chegada, usados na coluna "Pts proj." da tela de
// pontuacao (primeiro valor = P1). Quem abandona nao projeta pontos.
const RACE_POINTS_DEFAULT = [45, 38, 32, 27, 23, 20, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5];

// Tabela propria para uma temporada: use o nome exato da season no RLT
// (ou o id dela) como chave. Temporadas fora desta lista usam RACE_POINTS_DEFAULT.
const RACE_POINTS_BY_SEASON = {
  // "Porsche Cup - Temporada 4": [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
};

// Classes do jogo em que todos os carros tem a mesma carClass mas a liga
// separa por modelo (ex: Carrera Cup 3.8 e 4.0). Numa sessao so com uma
// dessas classes, cada modelo de carro vira uma classe na tabela e no driver
// card. Nao se aplica quando ha temporada do RLT com classes definidas.
const SPLIT_BY_CAR_CLASSES = [
  "Carrera Cup",
  "LancerCup",
  "LES_2025",
  "TSICup",
];

// Le Mans Ultimate: nome que o jogo da a cada classe -> nome usado aqui.
// O nome da direita e o que vale em CLASS_NAME_OVERRIDES e CLASS_COLORS, entao
// as cores das classes do LMU sao as definidas la em cima para esses nomes.
// So se aplica a dados do LMU; o "GT3" do AMS2 continua sendo "GT3".
const LMU_CLASS_NAMES = {
  "Hyper": "Hypercar",
  "GT3": "LMGT3",
  "LMP2": "LMP2",
  "GTE": "LMGTE",
  "Innovative": "Innovative", // Garage 56 (Camaro ZL1)
  "Innov": "Innovative",
};

// Assetto Corsa Competizione: classe que o programa da a cada carro -> nome
// usado aqui (o que vale em CLASS_NAME_OVERRIDES e CLASS_COLORS). O ACC nao
// informa a classe; ela vem do modelo do carro (server/accClient.js):
// GT3, GT4, GT2, CUP (Porsche Cup), ST (Super Trofeo), CHL (Ferrari
// Challenge) e TCX (BMW M2).
const ACC_CLASS_NAMES = {
  "GT3": "GT3",
  "GT4": "GT4",
  "GT2": "GT2",
  "CUP": "Porsche Cup",
  "ST": "Super Trofeo",
  "CHL": "Ferrari Challenge",
  "TCX": "TCX",
};

// Assetto Corsa (o primeiro): o jogo nao tem classes de corrida. A classe de
// cada carro vem da etiqueta com "#" do proprio carro (ex: "#GT3" vira "GT3",
// "#Supercars" vira "Supercars"); sem etiqueta, vale "Street" ou "Race".
// Use esta lista para trocar esses nomes pelos usados em CLASS_NAME_OVERRIDES
// e CLASS_COLORS. O que nao estiver aqui aparece como o jogo informa.
const AC_CLASS_NAMES = {
  // "Supercars": "Hypercars",
};

// ---- cabecalho da tabela ----
// Texto da faixa do campeonato quando nao ha temporada aplicada (com
// temporada, aparece o nome dela) e a cor dessa faixa.
const HEADER_TITLE = "Liga Let's Go";
const HEADER_COLOR = "#0b5ed7";

// Os nomes de pista do cabecalho ficam em outro arquivo: overlay/track-names.js
