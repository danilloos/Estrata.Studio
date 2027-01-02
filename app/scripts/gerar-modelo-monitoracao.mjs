/**
 * Gera a planilha-modelo da monitoração do pavimento a partir de COLUNAS_MONITORACAO, a mesma constante
 * que o leitor `padrao` e o manual usam (lib/pavimento/monitoracao/colunas.ts).
 *
 * ONE-SHOT: rodar à mão, com o vite-node, que entende os imports de .ts:
 *   npx vite-node -c vitest.config.ts scripts/gerar-modelo-monitoracao.mjs
 * e COMMITAR public/modelos/modelo-monitoracao-pavimento.xlsx. O CI não roda este script; o teste
 * lib/pavimento/monitoracao/__tests__/modelo.test.ts barra divergência entre o arquivo e as colunas.
 */
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ExcelJS from "exceljs";
import {
  ABA_EXEMPLO,
  ABA_INSTRUCOES,
  ABA_LEITURAS,
  COLUNAS_MONITORACAO,
  UNIDADES_PARAMETRO,
  cabecalhoDaColuna,
} from "../lib/pavimento/monitoracao/colunas";
import { PARAMETROS } from "../lib/pavimento/monitoracao/schema";
import { NOME_PRODUTO } from "../lib/brand";

const SAIDA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/modelos/modelo-monitoracao-pavimento.xlsx");
const LINHAS_COM_LISTA = 5000;
const FORMATO_DATA = "dd/mm/yyyy";

/** Uma linha inventada por parâmetro, na BR-999/BA. Deflexão: um ponto, km final igual ao inicial. */
const base = { rodovia: "BR-999", uf: "BA", pista: "principal", sentido: "crescente", faixa: "1", medido_em: new Date(Date.UTC(2026, 2, 10)) };
const EXEMPLOS = [
  { ...base, km_ini: 24.8, km_fim: 25, lat: -12.345678, lon: -41.5, parametro: "IRI", valor: 2.35, esquerda: 2.3, direita: 2.4 },
  { ...base, km_ini: 25, km_fim: 25.2, lat: -12.347, lon: -41.5, parametro: "ATR", valor: 4.1, esquerda: 4, direita: 4.2 },
  {
    ...base, km_ini: 24.8, km_fim: 24.8, lat: -12.345678, lon: -41.5, parametro: "D0", valor: 30, carga_kn: 50,
    d20: 20, d30: 15, d45: 12, d60: 10, d90: 8, d120: 6, temp_ar: 28, temp_pav: 41,
  },
  { ...base, km_ini: 25.2, km_fim: 25.4, parametro: "TRINCAS", valor: 12.5 },
  { ...base, km_ini: 25.4, km_fim: 25.6, parametro: "BURACOS", valor: 3 },
  { ...base, km_ini: 25.6, km_fim: 25.8, parametro: "IFI", valor: 0.42 },
  { ...base, km_ini: 25.8, km_fim: 26, parametro: "ICP", valor: 75 },
  { ...base, km_ini: 26, km_fim: 26.2, parametro: "DESNIVEL", valor: 2 },
];

const INSTRUCOES = [
  ["Como preencher a planilha de monitoração do pavimento", "t"],
  ["", ""],
  ["Onde preencher", "h"],
  [`• Preencha só a aba ${ABA_LEITURAS}. Uma linha é um segmento medido, de um parâmetro.`, ""],
  [`• A aba ${ABA_EXEMPLO} mostra uma linha por parâmetro, com dados inventados. O sistema não a lê como dado.`, ""],
  ["• As colunas com fundo verde são obrigatórias. Passe o mouse sobre o cabeçalho para ler a explicação de cada coluna.", ""],
  ["• Não troque o código entre parênteses no cabeçalho. Pode mudar o texto antes dele.", ""],
  ["", ""],
  ["Regras do dia a dia", "h"],
  ["• Segmento de IRI e ATR: 200 m. Extensão máxima de qualquer segmento: 1,1 km.", ""],
  ["• Deflexão (D0): um ponto por linha, com km final igual ao km inicial.", ""],
  ["• Km: escreva 24,8 ou 24+800. Use só um tipo de quilometragem no arquivo: SNV ou PER.", ""],
  ["• Segmento sem medição: deixe o valor vazio e escreva o motivo na observação. Nunca escreva zero.", ""],
  ["• #N/A e traço (-) contam como valor inválido. Deixe a célula vazia.", ""],
  ["• Números com vírgula decimal (2,35). Data no formato dia/mês/ano.", ""],
  ["• Coordenadas em graus decimais. Preencha latitude e longitude juntas, ou nenhuma.", ""],
  ["", ""],
  ["Parâmetros e unidades", "h"],
  ...PARAMETROS.map((p) => [`• ${p}: ${UNIDADES_PARAMETRO[p].nome}. Unidade: ${UNIDADES_PARAMETRO[p].unidade}. ${UNIDADES_PARAMETRO[p].registro}`, ""]),
  ["", ""],
  ["Antes de entregar", "h"],
  ["• Confira as colunas obrigatórias, as unidades, as datas e o tipo de km. O manual em PDF traz a lista completa.", ""],
  ["• Entregue o arquivo .xlsx à concessionária, que faz a importação.", ""],
];

const wb = new ExcelJS.Workbook();
wb.creator = NOME_PRODUTO;

function cabecalho(ws, linha) {
  const cab = ws.getRow(linha);
  cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cab.alignment = { vertical: "middle", wrapText: true };
  cab.height = 34;
  COLUNAS_MONITORACAO.forEach((c, i) => {
    cab.getCell(i + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.obrigatoria ? "FF045820" : "FF3F5C5C" } };
    ws.getColumn(i + 1).width = Math.min(34, Math.max(14, cabecalhoDaColuna(c).length * 0.9));
    if (c.formato === "data") ws.getColumn(i + 1).numFmt = FORMATO_DATA;
  });
}

// Leituras: cabeçalho congelado, comentário em cada coluna, listas suspensas, sem linha de exemplo.
const leituras = wb.addWorksheet(ABA_LEITURAS, { views: [{ state: "frozen", ySplit: 1 }] });
leituras.addRow(COLUNAS_MONITORACAO.map(cabecalhoDaColuna));
cabecalho(leituras, 1);
COLUNAS_MONITORACAO.forEach((c, i) => {
  const partes = [c.explicacao, c.unidade ? `Unidade: ${c.unidade}.` : null, `Exemplo: ${c.exemplo}.`, c.obrigatoria ? "Campo obrigatório." : "Opcional."];
  leituras.getCell(1, i + 1).note = { texts: [{ text: partes.filter(Boolean).join(" ") }] };
  if (c.lista) {
    for (let r = 2; r <= LINHAS_COM_LISTA; r++) {
      leituras.getCell(r, i + 1).dataValidation = {
        type: "list",
        allowBlank: true,
        showErrorMessage: false,
        formulae: [`"${c.lista.join(",")}"`],
      };
    }
  }
});

// Exemplo: título na linha 1 (a aba não é lida como dado), cabeçalho na 2, uma linha por parâmetro.
const exemplo = wb.addWorksheet(ABA_EXEMPLO, { views: [{ state: "frozen", ySplit: 2 }] });
exemplo.addRow(["Exemplo com dados inventados. Copie o formato, não os valores."]);
exemplo.getRow(1).font = { bold: true, size: 12 };
exemplo.addRow(COLUNAS_MONITORACAO.map(cabecalhoDaColuna));
cabecalho(exemplo, 2);
for (const ex of EXEMPLOS) exemplo.addRow(COLUNAS_MONITORACAO.map((c) => ex[c.campo] ?? null));

const ins = wb.addWorksheet(ABA_INSTRUCOES);
for (const [texto, estilo] of INSTRUCOES) {
  const r = ins.addRow([texto]);
  if (estilo === "t") r.font = { bold: true, size: 14 };
  if (estilo === "h") r.font = { bold: true };
}
ins.getColumn(1).width = 130;
ins.getColumn(1).alignment = { wrapText: true, vertical: "top" };

await mkdir(path.dirname(SAIDA), { recursive: true });
await wb.xlsx.writeFile(SAIDA);
console.log(`Modelo gravado em ${SAIDA}`);
