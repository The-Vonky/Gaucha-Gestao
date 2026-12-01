import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, basename, join } from "node:path";
import { parse } from "parse5";

const clean = text => text.replace(/\s+/g, " ").trim();
const normalized = text => clean(text).toLocaleLowerCase("pt-BR");

const blocks = [
  ["Dashboard gerencial", "Evolução, participação e ritmo das vendas no recorte autorizado.", "Panorama Gaúcha"],
  ["Desempenho das unidades", "Evolução mensal", "Ranking de unidades"],
  ["Composição mensal por unidade", "A legenda oculta somente séries visuais"],
  ["Comparativo por unidade", "Heatmap · unidade × competência", "Resumo mensal", "Consolidado da API"],
  ["Ritmo de vendas", "Acumulado diário e projeção", "Valores diários e referência anterior", "Acumulado sem ajustes"],
  ["Indicadores complementares", "Composição Stone × PIX", "Leitura do recorte"],
  ["Contexto da base e reconciliação", "Histórico de status", "Identidade aritmética dos componentes"],
];

// Executado no navegador em mídia de tela. A expectativa vem das mesmas células que o usuário lê.
export function salesPrintScreen() {
  const rows = selector => [...document.querySelectorAll(selector)].map(row => [...row.cells].map(cell => cell.innerText));
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function rgb(color) {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }
  const legends = [...document.querySelectorAll(".sales-legend button")];
  const seriesColors = legends.map(button => {
    const bar = document.querySelector(`.sales-stack-month rect[data-unit="${button.dataset.unit}"]`);
    const swatch = getComputedStyle(button.querySelector(".sales-swatch")).backgroundColor;
    return { swatch: rgb(swatch), bar: bar ? rgb(getComputedStyle(bar).fill) : null };
  });
  const monthlyColors = [...document.querySelectorAll(".sales-monthly-summary tbody tr")]
    .map(row => rgb(getComputedStyle(row).backgroundColor === "rgba(0, 0, 0, 0)" ? "white" : getComputedStyle(row).backgroundColor));
  return {
    titles: [...document.querySelectorAll(".sales-paper-block")].map(block => block.querySelector("h1, h2").textContent),
    monthly: rows(".sales-monthly-summary :is(tbody, tfoot) tr"),
    reconciliation: rows(".sales-reconciliation :is(tbody, tfoot) tr"),
    daily: rows(".sales-daily-content details[open] tbody tr"),
    ranking: [...document.querySelectorAll(".sales-rank-name strong")].map(name => name.innerText),
    series: legends.map(series => series.innerText),
    seriesColors,
    monthlyColors,
  };
}

function readPageWords(path) {
  const xml = execFileSync("pdftotext", ["-bbox-layout", path, "-"], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  const pages = [];
  function visit(node, page, line) {
    if (node.tagName === "page") {
      page = [];
      pages.push(page);
    }
    if (node.tagName === "line") line = Number(node.attrs.find(attr => attr.name === "ymin").value);
    if (node.tagName === "word") {
      const { xmin, xmax, ymin, ymax } = Object.fromEntries(node.attrs.map(attr => [attr.name, Number(attr.value)]));
      page.push({ text: node.childNodes[0].value, left: xmin, right: xmax, top: ymin, bottom: ymax, line });
    }
    for (const child of node.childNodes ?? []) visit(child, page, line);
  }
  visit(parse(xml));
  return pages;
}

function textOf(words) {
  return clean(words.toSorted((a, b) => a.line - b.line || a.left - b.left).map(word => word.text).join(" "));
}

function assertTable(pages, rows, kind, monthlyColors, path) {
  const monthly = kind === "monthly";
  const tailHeader = monthly ? "comparação" : "status";
  const footerStart = monthly ? "total" : "período";
  const tablePages = [];
  let matched = 0;
  for (const [index, words] of pages.entries()) {
    const header = words.find(word => normalized(word.text) === "competência"
      && words.some(other => normalized(other.text) === tailHeader && Math.abs(word.top - other.top) < 2
        && other.left - word.left > 350));
    if (!header) continue;
    const tail = words.find(word => normalized(word.text) === tailHeader && Math.abs(header.top - word.top) < 2
      && word.left - header.left > 350);
    const starts = words.filter(word => word.top > header.bottom && Math.abs(word.left - header.left) < 2
      && (/^\d{2}\/\d{4}$/.test(word.text) || normalized(word.text) === footerStart))
      .toSorted((a, b) => a.top - b.top);
    assert.ok(starts.length, `Cabeçalho sem linhas em ${kind}, página ${index + 1}`);
    tablePages.push(index);
    const image = monthly && monthlyColors.length > 1 ? rasterPage(path, index + 1) : null;
    for (const [position, start] of starts.entries()) {
      const expected = rows[matched++];
      assert.ok(expected, `Linha excedente em ${kind}, página ${index + 1}`);
      const footer = matched === rows.length;
      if (image && !footer) {
        const color = image.pixel(Math.ceil(start.right + 4), Math.round((start.top + start.bottom) / 2));
        assert.deepEqual(color, monthlyColors[matched - 1], `Fundo alternado em ${expected[0]} · página ${index + 1}`);
      }
      const row = words.filter(word => word.top >= start.top - 1 && word.top < (starts[position + 1]?.top ?? Infinity) - 1);
      assert.equal(normalized(start.text), normalized(expected[0]).split(" ")[0], `Ordem das linhas em ${kind}`);
      if (!monthly || !footer) {
        const last = row.filter(word => word.left >= tail.left - 1);
        assert.equal(normalized(textOf(last)), normalized(expected.at(-1)),
          `Última célula integral em ${kind} · ${expected[0]} · página ${index + 1}`);
      }
      const cells = monthly ? footer ? expected.slice(1) : expected.slice(1, -1) : expected.slice(1, -1);
      const content = normalized(textOf(row));
      const amounts = text => text.match(/−?r\$ \d[\d.]*,\d{2}/g) ?? [];
      const allAmounts = rows => rows.flatMap(cell => amounts(normalized(cell))).sort();
      const moneyWords = monthly && footer ? row : row.filter(word => word.left < tail.left - 1);
      assert.deepEqual(amounts(normalized(textOf(moneyWords))).sort(), allAmounts(cells),
        `Valores completos em ${kind} · ${expected[0]} · página ${index + 1}`);
      for (const cell of cells) {
        if (cell.includes("%")) assert.ok(content.includes(normalized(cell)), `Percentual integral: ${cell}`);
      }
      if (footer && rows.length > 1) {
        assert.ok(position > 0, `Total isolado da última competência em ${kind}, página ${index + 1}`);
        assert.ok(content.includes(normalized(expected.at(-1))), `Texto do total em ${kind}`);
      }
    }
  }
  assert.equal(matched, rows.length, `Todas as linhas de ${kind} presentes e com cabeçalhos repetidos`);
  return tablePages;
}

function rasterPage(path, number) {
  const ppm = execFileSync("pdftoppm", ["-f", String(number), "-l", String(number), "-singlefile", "-r", "72", path], { maxBuffer: 2 * 1024 * 1024 });
  const header = ppm.subarray(0, 48).toString("ascii").match(/^P6\n(\d+) (\d+)\n255\n/);
  assert.ok(header, "Raster RGB do PDF");
  const pixels = ppm.subarray(header[0].length);
  return {
    pixels,
    pixel(x, y) {
      const offset = (y * Number(header[1]) + x) * 3;
      return [...pixels.subarray(offset, offset + 3)];
    },
  };
}

function renderPage(path, number, label) {
  execFileSync("pdftoppm", ["-f", String(number), "-l", String(number), "-singlefile", "-r", "105", "-png", path,
    join(dirname(path), `${basename(path, ".pdf")}-${label}`)]);
}

export function validateSalesPdf(path, {
  screen, required = [], maximumPages = 15, minimumPages = 1, common = false, dense = false, extended = false, capture = false,
} = {}) {
  const info = execFileSync("pdfinfo", [path], { encoding: "utf8" });
  assert.match(info, /Page size:\s+84[012](?:\.\d+)? x 59[456](?:\.\d+)? pts/);
  const pages = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f").slice(0, -1);
  assert.ok(pages.length >= minimumPages && pages.length <= maximumPages, `Páginas inesperadas: ${pages.length}`);
  const pageText = pages.map(normalized);
  pageText.forEach((page, index) => assert.ok(page.length >= 25, `Página vazia ${index + 1}`));
  const text = clean(pages.join(" "));
  for (const value of required) assert.ok(normalized(text).includes(normalized(value)), `Texto obrigatório no PDF: ${value}`);
  assert.doesNotMatch(text, /Aplicar filtros|Ir para lançamentos|Redefinir|Comparar tudo|Usuários|Pessoa sintética proibida|justificativa privada|00000000-0000|localhost|127\.0\.0\.1|Dashboard gerencial de Vendas|Mapa de intensidade · bloco|Preparando impressão|Competência em destaque|valor absoluto da referência/);
  const positions = readPageWords(path);
  assert.equal(positions.length, pages.length);
  for (const [index, words] of positions.entries()) {
    for (const { left, right, top, bottom, text } of words) {
      assert.ok(left >= 33 && right <= 813 && top >= 27 && bottom <= 571, `Texto fora das margens na página ${index + 1}: ${text} (${left}, ${right}, ${top}, ${bottom})`);
    }
  }
  if (!screen) {
    assert.equal(pages.length, 1);
    assert.match(text, /Use Imprimir \/ PDF/);
    assert.doesNotMatch(text, /Panorama Gaúcha|Resumo mensal/);
    console.log(`${basename(path)} · 1 página de orientação`);
    return { pages, text };
  }

  assert.doesNotMatch(text, /Use Imprimir \/ PDF/);
  assert.deepEqual(screen.titles, blocks.map(([title]) => title), "Mesmos títulos e ordem em mídia de tela");
  const starts = blocks.map(([title, witness], block) => {
    const found = pageText.flatMap((page, index) => page.includes(normalized(title)) ? [index] : []);
    assert.equal(found.length, 1, `Título único para ${title}`);
    const [index] = found;
    assert.ok(normalized(pages[index].trimStart().split("\n")[0]).startsWith(normalized(title)),
      `${title} abre a página ${index + 1}`);
    assert.ok(pageText[index].includes(normalized(witness)),
      `Título de ${title} junto ao primeiro componente na página ${index + 1}`);
    if (common) assert.equal(index, block + Number(block > 1), `Início do bloco ${title} no cenário comum`);
    if (capture) renderPage(path, index + 1, `bloco-${block + 1}`);
    return index;
  });
  assert.equal(starts[0], 0);
  const owner = page => starts.findLastIndex(start => start <= page);
  const blockText = block => pageText.slice(starts[block], starts[block + 1]).join(" ");
  blocks.forEach((anchors, block) => {
    if (block > 0) assert.ok(starts[block] > starts[block - 1], `Quebras e ordem dos blocos: ${anchors[0]}`);
    for (const anchor of anchors) {
      for (const [index, page] of pageText.entries()) {
        // O gráfico de evolução cita a tabela em uma nota, sem renderizar seu título.
        const found = anchor === "Resumo mensal"
          ? pages[index].split("\n").some(line => normalized(line) === normalized(anchor))
          : page.includes(normalized(anchor));
        if (found) assert.equal(owner(index), block, `${anchor} fora do bloco, página ${index + 1}`);
      }
    }
  });
  const rankingStart = starts[1] + 1;
  assert.ok(pages[rankingStart].trimStart().startsWith("Ranking de unidades"), "O ranking abre a folha seguinte à Evolução mensal");
  assert.ok(rankingStart < starts[2], "O ranking termina dentro do bloco de Desempenho");
  assert.doesNotMatch(pages[starts[1]], /Ranking de unidades|Líder do recorte/);
  if (capture) renderPage(path, rankingStart + 1, "ranking");
  if (common) assert.equal(pages.length, 8);
  const monthlyPages = assertTable(positions, screen.monthly, "monthly", screen.monthlyColors, path);
  const reconciliationPages = assertTable(positions, screen.reconciliation, "reconciliation");
  monthlyPages.forEach(index => assert.equal(owner(index), 3));
  reconciliationPages.forEach(index => assert.equal(owner(index), 6));
  assert.equal(reconciliationPages.at(-1), pages.length - 1, "Reconciliação e total encerram o PDF");

  const dailyPages = pageText.flatMap((page, index) => page.includes("acumulado sem ajustes") ? [index] : []);
  assert.equal(dailyPages.length > 0, screen.daily.length > 0, "Mantém tabela diária aberta ou recolhida");
  const dailyText = dailyPages.map(index => pageText[index]).join(" ");
  for (const row of screen.daily) assert.ok(dailyText.includes(normalized(row.join(" "))), `Detalhe diário completo no bloco 5: ${row.join(" | ")}`);
  if (capture && dailyPages.length > 1) renderPage(path, dailyPages[1] + 1, "continuacao-diaria");
  for (const series of screen.series) {
    assert.ok(blockText(2).includes(normalized(series)), `Legenda completa e estado da série no bloco 3: ${series}`);
  }
  if (common || dense) {
    const { seriesColors, monthlyColors } = screen;
    assert.equal(new Set(seriesColors.map(({ swatch }) => swatch.join())).size, screen.series.length, "Cores diferentes para todas as séries");
    assert.notDeepEqual(monthlyColors[0], monthlyColors[1], "Zebrado visível na tela");
    for (const { swatch, bar } of seriesColors) {
      if (bar) assert.deepEqual(bar, swatch, "A mesma cor na barra e na legenda");
      const [red, green, blue] = swatch.map(channel => {
        const value = channel / 255;
        return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
      });
      const luminance = .2126 * red + .7152 * green + .0722 * blue;
      assert.ok(1.05 / (luminance + .05) >= 3, `Contraste da série contra o fundo branco: ${swatch.join(", ")}`);
    }
    if (common) {
      const { pixels } = rasterPage(path, starts[2] + 1);
      for (const { bar } of seriesColors.filter(series => series.bar)) {
        let matches = 0;
        for (let i = 0; i < pixels.length; i += 3) {
          if (bar.every((channel, index) => Math.abs(pixels[i + index] - channel) <= 2)) matches++;
        }
        assert.ok(matches >= 25, `Cor de série preservada no PDF: ${bar.join(", ")}`);
      }
    }
  }

  if (dense || extended) {
    assert.ok(starts[2] > rankingStart + 1, "Ranking continua entre páginas do bloco 2");
    // No ranking empilhado, os valores ficam à direita. A extração da página
    // pode intercalá-los entre as linhas de um nome que precisou quebrar.
    const rankPages = positions.slice(rankingStart, starts[2])
      .map(words => normalized(textOf(words.filter(word => word.left < 620))));
    const rankText = rankPages.join(" ");
    let cursor = 0;
    for (const rank of screen.ranking) {
      const start = rankText.indexOf(normalized(rank), cursor);
      assert.ok(start >= cursor, `Unidade do ranking completa e na ordem no bloco 2: ${rank}`);
      cursor = start + normalized(rank).length;
    }
    const lastRankPage = starts[2] - 1;
    assert.ok(rankPages.at(-1).includes(normalized(screen.ranking.at(-1))), "A última unidade antecede a quebra do bloco 3");
    if (extended) {
      assert.ok(Math.max(...positions[lastRankPage].map(word => word.bottom)) < 500, "A sobra na última página do ranking é preservada");
      if (capture) renderPage(path, lastRankPage + 1, "final-do-ranking");
    }
  }
  const heatmapPages = pageText.flatMap((page, index) => owner(index) === 3 && /unidade\s+\d\d\/20\d\d/.test(page) ? [index] : []);
  if (dense) {
    assert.ok(heatmapPages.length > 6 && monthlyPages.length > 1, "Heatmap e resumo mensal continuam em outras páginas");
    if (capture) {
      renderPage(path, heatmapPages[1] + 1, "continuacao-do-heatmap");
      renderPage(path, monthlyPages[0] + 1, "resumo-mensal");
      renderPage(path, reconciliationPages.at(-1) + 1, "total-da-reconciliacao");
    }
  }
  console.log(`${basename(path)} · ${pages.length} páginas · blocos em ${starts.map(index => index + 1).join(", ")}`);
  return { pages, text };
}
