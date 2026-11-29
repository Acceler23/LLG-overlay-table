const test = require("node:test");
const assert = require("node:assert/strict");
const { createSourceGate } = require("../server/sourceGate");

function setup() {
  const clock = { t: 0 };
  const logs = [];
  const gate = createSourceGate({ now: () => clock.t, timeoutMs: 3000, log: (m) => logs.push(m), names: { ams2: "Automobilista 2" } });
  return { clock, logs, gate };
}
const carros = (game, n) => ({ game, standings: Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, position: i + 1 })) });

test("duas conexoes de AMS2 com carros: so a primeira passa (o jogo e o replay nao se misturam)", () => {
  const { clock, logs, gate } = setup();
  assert.equal(gate.accept(carros("ams2", 20), "bridge:1"), true, "o jogo");
  for (let i = 1; i <= 10; i++) {
    clock.t = i * 100;
    assert.equal(gate.accept(carros("ams2", 23), "bridge:3"), false, "o replay fica de fora");
    assert.equal(gate.accept(carros("ams2", 20), "bridge:1"), true, "o jogo continua");
  }
  assert.equal(logs.filter((m) => m.startsWith("Outra fonte")).length, 1, "avisa uma vez so");
});

test("a fonte ativa para de mandar carros: a outra assume depois do tempo limite", () => {
  const { clock, gate } = setup();
  gate.accept(carros("ams2", 20), "bridge:1");
  clock.t = 1000;
  gate.accept(carros("ams2", 0), "bridge:1"); // foi para o menu
  clock.t = 2000;
  assert.equal(gate.accept(carros("ams2", 23), "bridge:3"), false, "ainda dentro do tempo limite");
  clock.t = 4100;
  assert.equal(gate.accept(carros("ams2", 23), "bridge:3"), true, "agora o replay");
  assert.equal(gate.accept(carros("ams2", 0), "bridge:1"), false, "o menu vazio nao apaga a tabela");
});

test("a conexao ativa cai: a outra assume na hora", () => {
  const { gate } = setup();
  gate.accept(carros("ams2", 23), "bridge:3");
  assert.equal(gate.accept(carros("ams2", 20), "bridge:1"), false);
  gate.drop("bridge:3");
  assert.equal(gate.accept(carros("ams2", 20), "bridge:1"), true);
  assert.equal(gate.isLive(), true);
});

test("jogos diferentes: continua a regra de antes (LMU vazio nao atrapalha o AMS2)", () => {
  const { clock, gate } = setup();
  assert.equal(gate.accept(carros("ams2", 20), "bridge:1"), true);
  assert.equal(gate.accept(carros("lmu", 0), "bridge:2"), false);
  assert.equal(gate.accept(carros("lmu", 10), "bridge:2"), false, "AMS2 em sessao");
  assert.equal(gate.activeGame(), "ams2");
  clock.t = 5000;
  assert.equal(gate.accept(carros("lmu", 10), "bridge:2"), true, "AMS2 parou de mandar");
  assert.equal(gate.activeGame(), "lmu");
});

test("ACC e AC sem conexao: a fonte e o jogo", () => {
  const { gate } = setup();
  assert.equal(gate.accept(carros("acc", 15)), true);
  assert.equal(gate.accept(carros("acc", 15)), true);
  assert.equal(gate.accept(carros("ams2", 20), "bridge:1"), false);
});
