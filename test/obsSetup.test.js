const test = require("node:test");
const assert = require("node:assert/strict");
const { createObsSetup, PRESETS, fontesDoPreset } = require("../server/obsSetup");

// OBS falso: uma cena com itens, e os pedidos que o obsSetup faz
function fakeObs(canvas = [1920, 1080], nomes = ["Jogo"]) {
  let next = 1;
  const items = nomes.map((sourceName) => ({ sourceName, sceneItemId: next++, sceneItemEnabled: true }));
  const byId = (id) => items.find((i) => i.sceneItemId === id);
  const h = {
    GetVideoSettings: () => ({ baseWidth: canvas[0], baseHeight: canvas[1] }),
    GetCurrentProgramScene: () => ({ currentProgramSceneName: "Corrida" }),
    GetInputList: () => ({ inputs: items.map((i) => ({ inputName: i.sourceName })) }),
    GetSceneItemList: () => ({ sceneItems: items.slice() }),
    GetSceneItemId: ({ sourceName }) => ({ sceneItemId: items.find((i) => i.sourceName === sourceName).sceneItemId }),
    CreateInput: ({ inputName, inputSettings, sceneItemEnabled }) => {
      items.push({ sourceName: inputName, sceneItemId: next, sceneItemEnabled, settings: inputSettings });
      return { sceneItemId: next++ };
    },
    SetInputSettings: ({ inputName, inputSettings }) => void (items.find((i) => i.sourceName === inputName).settings = inputSettings),
    SetSceneItemTransform: ({ sceneItemId, sceneItemTransform }) => void (byId(sceneItemId).t = sceneItemTransform),
    SetSceneItemEnabled: ({ sceneItemId, sceneItemEnabled }) => void (byId(sceneItemId).sceneItemEnabled = sceneItemEnabled),
    RemoveSceneItem: ({ sceneItemId }) => void items.splice(items.indexOf(byId(sceneItemId)), 1),
    RemoveInput: ({ inputName }) => void items.splice(items.findIndex((i) => i.sourceName === inputName), 1),
    SetSceneItemIndex: () => {},
  };
  const client = { connect: async () => {}, on() {}, disconnect: async () => {}, call: async (name, args) => h[name](args || {}) };
  const setup = createObsSetup({ httpPort: 8090, createClient: () => client, readConfig: () => ({ server_enabled: true }) });
  return { setup, items, get: (n) => items.find((i) => i.sourceName === n), noAr: () => items.filter((i) => i.sceneItemEnabled).map((i) => i.sourceName).sort() };
}

test("presets: nomes e margens pedidas", () => {
  assert.deepEqual(PRESETS.map((p) => p.nome), ["Table Lateral", "Tabela Superior"]);
  const caixa = (preset, id) => {
    const f = fontesDoPreset(preset).find((x) => x.id === id);
    return { esq: f.x, topo: f.y, dir: 1920 - f.x - f.w, baixo: 1080 - f.y - f.h };
  };
  assert.deepEqual([caixa("lateral", "tabela").esq, caixa("lateral", "tabela").topo, caixa("lateral", "tabela").baixo], [10, 20, 20]);
  assert.deepEqual([caixa("lateral", "mapa").dir, caixa("lateral", "mapa").topo], [20, 20]);
  assert.deepEqual([caixa("lateral", "card").dir, caixa("lateral", "card").baixo + 12], [20, 20]); // 12 px: base=12
  assert.deepEqual([caixa("superior", "lideres").esq + 4, caixa("superior", "lideres").topo + 4], [20, 20]); // 4 px: margem do letreiro
  assert.deepEqual([caixa("superior", "barra").esq, caixa("superior", "barra").dir, caixa("superior", "barra").baixo], [0, 0, 10]);
  assert.equal(caixa("superior", "card").esq, caixa("superior", "card").dir);
  assert.equal(caixa("superior", "card").baixo + 12 - (10 + 48), 10); // 10 px acima da barra
});

test("montar: troca de preset esconde as do outro, tira o G-force e nao duplica", async () => {
  const o = fakeObs([2560, 1440], ["Jogo", "LLG G-force"]);
  const r = await o.setup.setup({});
  assert.equal(r.preset, "lateral");
  assert.equal(r.count, 3);
  assert.deepEqual(o.noAr(), ["Jogo", "LLG Driver card", "LLG Mapa", "LLG Tabela"]);
  assert.equal(o.get("LLG Tabela").settings.url, "http://localhost:8090/overlay/timing-table.html?altura=1040");
  assert.equal(Math.round(o.get("LLG Mapa").t.positionX), Math.round(1480 * (2560 / 1920))); // canvas 1440p

  await o.setup.setup({ preset: "superior" });
  assert.deepEqual(o.noAr(), ["Jogo", "LLG Barra", "LLG Driver card", "LLG Lideres"]);
  assert.equal(Math.round(o.get("LLG Driver card").t.positionX), Math.round(680 * (2560 / 1920)));

  await o.setup.setup({ preset: "lateral" });
  assert.deepEqual(o.noAr(), ["Jogo", "LLG Driver card", "LLG Mapa", "LLG Tabela"]);
  assert.equal(o.items.length, 6); // jogo + 5 overlays, sem repetir
});
