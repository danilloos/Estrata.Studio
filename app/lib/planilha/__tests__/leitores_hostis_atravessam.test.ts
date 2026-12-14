import { describe, it, expect, vi } from "vitest";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ErroPlanilha, gerarPlanilhaMalha, lerPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { ErroPlanilhaSondagens, lerArquivoSondagens } from "@/lib/sondagem/planilha_xlsx";
import { verificarLimitesXlsx } from "../limites_xlsx";
import { verificarZip } from "../zip";
import { SHEET1, alterarEntrada } from "./_xlsx_hostil";

/**
 * Arquivos hostis que ATRAVESSAM as guardas (`verificarZip` e `verificarLimitesXlsx`) e chegam ao
 * SheetJS: entidades aninhadas ("billion laughs") na planilha e nas strings compartilhadas, entidade
 * externa (DTD) e aba chamada `__proto__`. O leitor tem de terminar sem cair, sem expandir entidade, sem
 * ler arquivo local e sem poluir `Object.prototype`.
 *
 * Para provar o "sem cair" com pouca memória: `NODE_OPTIONS=--max-old-space-size=256 npx vitest run`
 * neste arquivo (o relatório da troca de biblioteca registra o resultado).
 */

vi.mock("@/lib/logger", async () => (await import("./_logger_mock")).moduloLogger);

const MODELO = readFileSync(path.join(process.cwd(), "public/modelos/modelo-sondagens.xlsx"));
const SST = "xl/sharedStrings.xml";
const WORKBOOK = "xl/workbook.xml";

/** 10 níveis de entidades que multiplicam por 10: expandidas seriam 10^10 caracteres (10 GB). */
const LAUGHS =
  '<!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa">' +
  Array.from({ length: 9 }, (_, i) => `<!ENTITY ${String.fromCharCode(98 + i)} "${`&${String.fromCharCode(97 + i)};`.repeat(10)}">`).join("") +
  "]>";
const EXTERNA = '<!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>';

/** Põe o DOCTYPE logo depois da declaração `<?xml ... ?>`. */
const comDoctype = (doctype: string) => (xml: string) => xml.replace(/(<\?xml[^>]*\?>)/, `$1${doctype}`);

async function malhaBase() {
  return gerarPlanilhaMalha([]);
}

function textoMaior(valores: unknown, limite: number): boolean {
  return JSON.stringify(valores).length > limite;
}

describe("arquivos hostis que passam pelas guardas chegam ao SheetJS e não causam dano", () => {
  it("as guardas deixam passar estes arquivos (é por isso que o teste existe)", async () => {
    const hostis = [
      await alterarEntrada(MODELO, SST, comDoctype(LAUGHS)),
      await alterarEntrada(MODELO, SHEET1, comDoctype(LAUGHS)),
      await alterarEntrada(MODELO, SHEET1, comDoctype(EXTERNA)),
    ];
    for (const b of hostis) {
      expect(verificarZip(new Uint8Array(b))).toBeNull();
      expect(await verificarLimitesXlsx(b)).toBeNull();
    }
  });

  it("entidades aninhadas nas strings compartilhadas: recusa controlada ou leitura sem expandir", async () => {
    const zip = await JSZip.loadAsync(MODELO);
    const sst = await zip.file(SST)!.async("string");
    // A primeira string passa a ser a entidade mais externa (10^9 repetições se fosse expandida).
    const bytes = await alterarEntrada(MODELO, SST, (xml) =>
      comDoctype(LAUGHS)(xml.replace(/<si>.*?<\/si>/, "<si><t>&j;</t></si>"))
    );
    expect(sst).toContain("<si>");
    let linhas: unknown;
    try {
      linhas = await lerArquivoSondagens(bytes, "x.xlsx");
    } catch (e) {
      expect(e).toBeInstanceOf(ErroPlanilhaSondagens);
      return;
    }
    expect(textoMaior(linhas, 5_000_000)).toBe(false);
  });

  it("entidades aninhadas na planilha: lê sem expandir", async () => {
    const bytes = await alterarEntrada(MODELO, SHEET1, (xml) =>
      comDoctype(LAUGHS)(xml.replace("</sheetData>", '<row r="900"><c r="A900" t="inlineStr"><is><t>&j;</t></is></c></row></sheetData>'))
    );
    const linhas = await lerArquivoSondagens(bytes, "x.xlsx").catch((e) => e);
    if (linhas instanceof Error) {
      expect(linhas).toBeInstanceOf(ErroPlanilhaSondagens);
      return;
    }
    expect(textoMaior(linhas, 5_000_000)).toBe(false);
  });

  it("entidade externa (DTD): não lê o arquivo local", async () => {
    for (const alterar of [
      (xml: string) => comDoctype(EXTERNA)(xml.replace("</sheetData>", '<row r="900"><c r="A900" t="inlineStr"><is><t>&xxe;</t></is></c></row></sheetData>')),
      (xml: string) => comDoctype(EXTERNA)(xml),
    ]) {
      const bytes = await alterarEntrada(MODELO, SHEET1, alterar);
      const resultado = await lerArquivoSondagens(bytes, "x.xlsx").catch((e) => e);
      if (resultado instanceof Error) expect(resultado).toBeInstanceOf(ErroPlanilhaSondagens);
      else expect(JSON.stringify(resultado)).not.toMatch(/root:|\/bin\/(ba)?sh|nologin/);
    }
  });

  it("malha: entidades aninhadas e entidade externa terminam em leitura ou recusa controlada", async () => {
    const base = await malhaBase();
    for (const doctype of [LAUGHS, EXTERNA]) {
      const bytes = await alterarEntrada(base, SHEET1, comDoctype(doctype));
      const r = await lerPlanilhaMalha(bytes).catch((e) => e);
      if (r instanceof Error) expect(r).toBeInstanceOf(ErroPlanilha);
      else expect(textoMaior(r, 5_000_000)).toBe(false);
    }
  });

  it("aba chamada __proto__ (e constructor): lê as demais abas e não polui Object.prototype", async () => {
    const nomes = ["__proto__", "constructor", "hasOwnProperty"];
    for (const nome of nomes) {
      // sondagem: a aba GEOL do modelo vira `nome`; a LOCA continua sendo lida.
      const bytesS = await alterarEntrada(MODELO, WORKBOOK, (xml) => xml.replace('name="GEOL"', `name="${nome}"`));
      const normal = await lerArquivoSondagens(MODELO, "m.xlsx");
      const lidas = await lerArquivoSondagens(bytesS, "x.xlsx");
      expect(lidas.filter((l) => l.aba === "LOCA")).toEqual(normal.filter((l) => l.aba === "LOCA"));
      // malha: a aba Malha vira `nome`; sem aba "Malha", o leitor usa a primeira aba.
      const bytesM = await alterarEntrada(await malhaBase(), WORKBOOK, (xml) => xml.replace('name="Malha"', `name="${nome}"`));
      const m = await lerPlanilhaMalha(bytesM);
      expect(m.cabecalho.length).toBeGreaterThan(0);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(Object.getPrototypeOf(Object.getPrototypeOf({}))).toBeNull();
  });
});
