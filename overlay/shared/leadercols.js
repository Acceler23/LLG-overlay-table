// overlay/shared/leadercols.js
// Colunas do letreiro dos lideres (overlay/leaders-bar.html), pelo numero de
// classes na pista:
//   1 classe:  2 colunas. A 1a fixa com os primeiros; a 2a roda pelo resto do grid.
//   2 classes: 2 colunas, os lideres de cada classe.
//   3 classes: 3 colunas, os lideres de cada classe.
//   4 classes: 2 colunas, alternando as classes de 2 em 2.
//   5 ou mais: a classe principal (a primeira) fixa na 1a coluna; as outras
//              alternam de 2 em 2 nas outras duas.
// groups: [{ key, items }] na ordem das classes (a principal primeiro); items
// ja na ordem da classe. page: o tique do rodizio (o mesmo da tabela).
// Devolve { columns: [{ key, items, rotating, pageKey }], pages }.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LLGLeaderCols = api;
})(typeof self !== "undefined" ? self : this, function () {
  const mod = (n, m) => ((n % m) + m) % m;

  // paginas na ordem e sem repetir ninguem: a ultima mostra so quem sobra (com
  // 6 no resto e 4 linhas, a pagina 2 tem o 9o e o 10o e o resto fica vazio)
  function cyclicPage(arr, page, count) {
    if (arr.length <= count) return { items: arr.slice(), start: 0, pages: 1 };
    const pages = Math.ceil(arr.length / count);
    const start = mod(page, pages) * count;
    return { items: arr.slice(start, start + count), start, pages };
  }

  function layout(groups, page, rows) {
    const n = rows > 0 ? rows : 4;
    const list = (groups || []).filter((g) => g && g.items && g.items.length);
    if (!list.length) return { columns: [], pages: 1 };

    if (list.length === 1) {
      const g = list[0];
      const columns = [{ key: g.key, items: g.items.slice(0, n), rotating: false, pageKey: `${g.key}#top` }];
      const rest = g.items.slice(n);
      if (!rest.length) return { columns, pages: 1 };
      const p = cyclicPage(rest, page, n);
      columns.push({ key: g.key, items: p.items, rotating: p.pages > 1, pageKey: `${g.key}#${p.start}` });
      return { columns, pages: p.pages };
    }

    const top = (g) => ({ key: g.key, items: g.items.slice(0, n), rotating: false, pageKey: g.key });
    if (list.length <= 3) return { columns: list.map(top), pages: 1 };

    // 4: todas alternam; 5 ou mais: a principal fica
    const fixed = list.length >= 5 ? [list[0]] : [];
    const others = list.length >= 5 ? list.slice(1) : list;
    const p = cyclicPage(others, page, 2);
    return {
      columns: fixed.map(top).concat(p.items.map((g) => Object.assign(top(g), { rotating: true }))),
      pages: p.pages,
    };
  }

  return { layout, cyclicPage };
});
