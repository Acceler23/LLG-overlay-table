const test = require("node:test");
const assert = require("node:assert/strict");
const { layout } = require("../overlay/shared/leadercols");

const cls = (key, count) => ({ key, items: Array.from({ length: count }, (_, i) => `${key}${i + 1}`) });
const keys = (r) => r.columns.map((c) => c.key);

test("1 classe: 2 colunas, a 1a fixa com os 4 primeiros e a 2a rodando pelo resto", () => {
  const g = [cls("GT3", 14)];
  const a = layout(g, 0, 4);
  assert.equal(a.columns.length, 2);
  assert.deepEqual(a.columns[0].items, ["GT31", "GT32", "GT33", "GT34"]);
  assert.deepEqual(a.columns[1].items, ["GT35", "GT36", "GT37", "GT38"]);
  assert.equal(a.columns[1].rotating, true);
  assert.equal(a.pages, 3);
  assert.deepEqual(layout(g, 1, 4).columns[1].items, ["GT39", "GT310", "GT311", "GT312"]);
  // ultima pagina cheia: completa com o comeco do resto, sem linha vazia
  assert.deepEqual(layout(g, 2, 4).columns[1].items, ["GT313", "GT314", "GT35", "GT36"]);
  assert.deepEqual(layout(g, 3, 4).columns[1].items, a.columns[1].items, "volta ao comeco");
  assert.deepEqual(layout(g, 5, 4).columns[0].items, a.columns[0].items, "a 1a coluna nunca roda");
});

test("1 classe com grid pequeno: a 2a coluna so com quem sobra, sem rodar", () => {
  const r = layout([cls("SC", 6)], 3, 4);
  assert.deepEqual(r.columns[1].items, ["SC5", "SC6"]);
  assert.equal(r.columns[1].rotating, false);
  assert.equal(layout([cls("SC", 3)], 0, 4).columns.length, 1, "3 carros: 1 coluna so");
});

test("2 e 3 classes: uma coluna por classe, com os lideres, fixas", () => {
  const two = layout([cls("PRO", 9), cls("AM", 9)], 7, 4);
  assert.deepEqual(keys(two), ["PRO", "AM"]);
  assert.deepEqual(two.columns[1].items, ["AM1", "AM2", "AM3", "AM4"]);
  const three = layout([cls("HY", 10), cls("P2", 6), cls("GT3", 12)], 7, 4);
  assert.deepEqual(keys(three), ["HY", "P2", "GT3"]);
  assert.ok(three.columns.every((c) => !c.rotating));
});

test("4 classes: 2 colunas alternando as classes de 2 em 2", () => {
  const g = [cls("A", 5), cls("B", 5), cls("C", 5), cls("D", 5)];
  assert.deepEqual(keys(layout(g, 0, 4)), ["A", "B"]);
  assert.deepEqual(keys(layout(g, 1, 4)), ["C", "D"]);
  assert.deepEqual(keys(layout(g, 2, 4)), ["A", "B"]);
  assert.equal(layout(g, 0, 4).pages, 2);
});

test("5 classes: a principal fixa, as outras 4 alternam nas outras 2 colunas", () => {
  const g = [cls("HY", 5), cls("P2", 5), cls("P3", 5), cls("GTE", 5), cls("GT3", 5)];
  assert.deepEqual(keys(layout(g, 0, 4)), ["HY", "P2", "P3"]);
  assert.deepEqual(keys(layout(g, 1, 4)), ["HY", "GTE", "GT3"]);
  assert.deepEqual(keys(layout(g, 2, 4)), ["HY", "P2", "P3"]);
  assert.equal(layout(g, 1, 4).columns[0].rotating, false);
});

test("classe sem carros nao conta; nenhuma classe: nada", () => {
  assert.deepEqual(keys(layout([cls("A", 4), { key: "B", items: [] }], 0, 4)), ["A"]);
  assert.deepEqual(layout([], 0, 4).columns, []);
});
