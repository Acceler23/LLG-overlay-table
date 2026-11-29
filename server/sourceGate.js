// server/sourceGate.js
//
// Qual fonte de dados as overlays seguem. Varias ficam ligadas ao mesmo tempo:
// os listeners do AMS2 e do LMU (pela ponte TCP) e os clientes do ACC e do AC.
// A fonte que esta numa sessao (manda carros) e a "ativa"; as outras sao
// ignoradas ate a ativa parar de mandar carros, para a tabela nao alternar
// entre duas corridas a cada atualizacao.
//
// A fonte e o jogo + a conexao, nao so o jogo: duas conexoes que dizem "ams2"
// (o listener.ps1 com o jogo aberto e o tools/replay-sessao.js, por exemplo)
// sao fontes diferentes, e so uma passa.

function createSourceGate(opts) {
  const o = opts || {};
  const now = o.now || Date.now;
  const timeoutMs = o.timeoutMs || 3000;
  const log = o.log || (() => {});
  const names = o.names || {};

  let active = null; // { key, game }
  let seenAt = 0;
  let carsAt = 0; // ultima vez que a fonte ativa mandou carros
  const warned = new Set(); // fontes ignoradas ja avisadas no log

  // source: identifica a conexao (ex.: "bridge:3"). Sem ela, o jogo e a fonte.
  function accept(payload, source) {
    const game = (payload && payload.game) || "ams2";
    const key = source ? `${game}@${source}` : game;
    const cars = payload && Array.isArray(payload.standings) ? payload.standings.length : 0;
    const t = now();
    const isActive = active !== null && active.key === key;
    const activeIsBusy = active !== null && t - carsAt <= timeoutMs;
    if (!isActive && activeIsBusy) {
      if (cars > 0 && !warned.has(key)) {
        warned.add(key);
        const label = names[game] || game;
        log(active.game === game ? `Outra fonte de ${label} ignorada: ja ha uma mandando carros` : `${label} ignorado: ${names[active.game] || active.game} esta em sessao`);
      }
      return false;
    }
    if (isActive && cars > 0) carsAt = t;
    if (cars > 0 || isActive || t - seenAt > timeoutMs) {
      if (!isActive) {
        if (cars > 0) carsAt = t;
        if (!active || active.game !== game || cars > 0) log(`Recebendo dados de: ${names[game] || game}`);
        active = { key, game };
        warned.delete(key);
      }
      seenAt = t;
      return true;
    }
    return false;
  }

  // a fonte caiu (conexao fechada): outra pode assumir na hora
  function drop(source) {
    if (active && source && active.key.endsWith(`@${source}`)) {
      active = null;
      carsAt = 0;
      seenAt = 0;
    }
    for (const k of warned) if (source && k.endsWith(`@${source}`)) warned.delete(k);
  }

  return {
    accept,
    drop,
    isLive: () => active !== null && now() - carsAt <= timeoutMs,
    activeGame: () => (active ? active.game : null),
  };
}

module.exports = { createSourceGate };
