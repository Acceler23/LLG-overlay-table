// overlay/shared/sponsors.js
// Patrocinadores das overlays (faixa da tabela de transmissao e letreiro dos
// lideres). A lista vem do servidor (/overlay/sponsors.json: os arquivos da
// pasta "sponsors" das imagens e se estao ligados no painel) e e lida de novo
// a cada minuto e quando o painel avisa (comando overlay.sponsorsChanged).
//
// Cada logo aparece sobre uma placa da cor do proprio fundo dele (o pixel do
// canto da imagem): logo de caixa preta vira uma placa preta, logo de fundo
// branco vira uma placa branca, e nenhum fica cortado ou com borda estranha.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LLGSponsors = api;
})(typeof self !== "undefined" ? self : this, function () {
  const REFRESH_MS = 60000;

  // proximo da lista, dando a volta
  function nextIndex(i, n) {
    return n > 0 ? (((i + 1) % n) + n) % n : 0;
  }

  // cor do fundo de uma imagem ja carregada: o pixel do canto de cima, a esquerda
  function cornerColor(img) {
    try {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a < 20) return null; // fundo transparente: fica a cor da overlay
      return `rgb(${r}, ${g}, ${b})`;
    } catch (_) {
      return null;
    }
  }

  // onChange(list): a lista mudou ([] = nada para mostrar)
  function create(opts) {
    const onChange = (opts && opts.onChange) || function () {};
    let list = [];
    let key = "";
    let timer = null;

    async function refresh() {
      let data = null;
      try {
        const res = await fetch("/overlay/sponsors.json", { cache: "no-store" });
        data = await res.json();
      } catch (_) {
        return; // servidor fora: fica a lista de antes
      }
      const files = data && data.enabled !== false && Array.isArray(data.files) ? data.files : [];
      const next = files.map((f) => ({ file: f, url: `/overlay/sponsors/${encodeURIComponent(f)}` }));
      const k = next.map((s) => s.file).join("|");
      if (k === key) return;
      key = k;
      list = next;
      onChange(list);
    }

    function start() {
      refresh();
      clearInterval(timer);
      timer = setInterval(refresh, REFRESH_MS);
    }

    // Mostra o patrocinador numa placa: <div class="..."><img></div>. A cor da
    // placa e a do fundo do logo (vem depois que a imagem carrega).
    function show(plate, sponsor) {
      if (!plate) return;
      const img = plate.querySelector("img");
      if (!img) return;
      if (!sponsor) {
        img.removeAttribute("src");
        plate.style.backgroundColor = "";
        return;
      }
      if (img.dataset.file === sponsor.file) return;
      img.dataset.file = sponsor.file;
      img.onload = () => {
        plate.style.backgroundColor = cornerColor(img) || "";
      };
      img.src = sponsor.url;
    }

    return {
      start,
      refresh,
      show,
      get list() {
        return list;
      },
    };
  }

  return { create, nextIndex };
});
