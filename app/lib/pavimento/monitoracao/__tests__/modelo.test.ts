import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { NOME_PRODUTO } from "@/lib/brand";
import { lerXlsx, type AbaXlsx, type LinhaXlsx } from "@/lib/planilha/ler_xlsx";
import {
  ABA_LEITURAS,
  COLUNAS_MONITORACAO,
  ERROS_COMUNS,
  FRASE_CAMPO_INVALIDO,
  TEXTO_COORDENADA,
  TEXTO_UM_PROBLEMA_POR_LINHA,
  UNIDADES_PARAMETRO,
  VERSAO_MANUAL,
  cabecalhoDaColuna,
} from "../colunas";
import { lerLeituras, reconhecerFormato } from "../planilhas";
import { PARAMETROS, PISTAS, SENTIDOS } from "../schema";

const PUBLICO = path.resolve(__dirname, "../../../../public/modelos");
const XLSX = path.join(PUBLICO, "modelo-monitoracao-pavimento.xlsx");
const PDF = path.join(PUBLICO, "manual-monitoracao-pavimento.pdf");
const LEITOR = path.resolve(__dirname, "../planilhas.ts");

const abaPorNome = (abas: AbaXlsx[], nome: string): AbaXlsx => {
  const a = abas.find((x) => x.nome === nome);
  if (!a) throw new Error(`aba ${nome} não existe`);
  return a;
};

describe("modelo-monitoracao-pavimento.xlsx publicado", () => {
  it("tem as abas Leituras, Exemplo e Instruções e os cabeçalhos de COLUNAS_MONITORACAO", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(XLSX);
    expect(wb.worksheets.map((w) => w.name)).toEqual([ABA_LEITURAS, "Exemplo", "Instruções"]);
    expect(wb.creator).toBe(NOME_PRODUTO);
    const cabecalho: string[] = [];
    wb.getWorksheet(ABA_LEITURAS)!.getRow(1).eachCell({ includeEmpty: false }, (c, i) => (cabecalho[i - 1] = String(c.value)));
    expect(cabecalho).toEqual(COLUNAS_MONITORACAO.map(cabecalhoDaColuna));
  });

  it("cabeçalho congelado, listas suspensas em 5.000 linhas e obrigatório no comentário das colunas obrigatórias", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(XLSX);
    const ws = wb.getWorksheet(ABA_LEITURAS)!;
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(ws.rowCount).toBe(5000);
    COLUNAS_MONITORACAO.forEach((c, i) => {
      const celula = ws.getCell(1, i + 1);
      const nota = JSON.stringify(celula.note ?? "");
      expect(nota.includes("obrigatório"), c.campo).toBe(c.obrigatoria);
      if (c.lista) {
        for (const r of [2, 5000]) {
          expect(ws.getCell(r, i + 1).dataValidation?.formulae, `${c.campo} linha ${r}`).toEqual([`"${c.lista.join(",")}"`]);
        }
        expect(ws.getCell(5001, i + 1).dataValidation?.type ?? null, c.campo).toBeNull();
      }
    });
    const listas = COLUNAS_MONITORACAO.filter((c) => c.lista).map((c) => c.campo);
    expect(listas).toEqual(["pista", "sentido", "parametro"]);
    // sem linha de exemplo: a linha 2 não traz nenhum valor
    expect(ws.getRow(2).hasValues).toBe(false);
  });

  it("o modelo vazio é reconhecido como padrão, com zero leituras e zero problemas", () => {
    const abas = lerXlsx(readFileSync(XLSX));
    expect(reconhecerFormato(abas)).toBe("padrao");
    const r = lerLeituras(abas, "padrao");
    expect(r.leituras).toEqual([]);
    expect(r.problemas).toEqual([]);
    expect(r.abasPuladas).toEqual(["Exemplo", "Instruções"]);
  });

  it("as linhas da aba Exemplo, copiadas para Leituras, importam sem problema, uma por parâmetro", () => {
    const abas = lerXlsx(readFileSync(XLSX));
    const exemplo = abaPorNome(abas, "Exemplo");
    expect(exemplo.porNumero.get(1)?.celulas.size).toBe(1); // título sozinho na linha 1
    const cab = abaPorNome(abas, ABA_LEITURAS).porNumero.get(1)!;
    expect(exemplo.porNumero.get(2)?.celulas.get(1)).toBe(cab.celulas.get(1)); // cabeçalho repetido
    const dados = exemplo.linhas.filter((l) => l.numero >= 3);
    expect(dados).toHaveLength(PARAMETROS.length);
    const linhas: LinhaXlsx[] = [cab, ...dados.map((l, i) => ({ ...l, numero: i + 2 }))];
    const copia: AbaXlsx = { nome: ABA_LEITURAS, linhas, porNumero: new Map(linhas.map((l) => [l.numero, l])) };
    expect(reconhecerFormato([copia])).toBe("padrao");
    const r = lerLeituras([copia], "padrao");
    expect(r.problemas).toEqual([]);
    expect(r.leituras.map((l) => l.parametro)).toEqual([...PARAMETROS]);
    for (const l of r.leituras) {
      expect(l.rodovia).toBe("BR-999");
      expect(l.uf).toBe("BA");
    }
    const d0 = r.leituras.find((l) => l.parametro === "D0")!;
    expect(d0.km_fim).toBe(d0.km_ini);
    expect(d0.detalhe).toHaveProperty("d20");
    expect(r.leituras.find((l) => l.parametro === "IRI")!.detalhe).toHaveProperty("esquerda");
  });

  it("a aba Exemplo sozinha não é lida como dado", () => {
    const abas = lerXlsx(readFileSync(XLSX)).filter((a) => a.nome === "Exemplo");
    expect(reconhecerFormato(abas)).toBeNull();
  });
});

describe("colunas.ts", () => {
  it("colunas na ordem do plano; obrigatórias e listas conforme o schema", () => {
    expect(COLUNAS_MONITORACAO.map((c) => c.campo)).toEqual([
      "rodovia", "uf", "pista", "sentido", "faixa", "km_ini", "km_fim", "lat", "lon", "parametro", "valor", "medido_em", "observacao",
      "esquerda", "direita", "carga_kn", "d20", "d30", "d45", "d60", "d90", "d120", "temp_ar", "temp_pav",
    ]);
    expect(COLUNAS_MONITORACAO.filter((c) => c.obrigatoria).map((c) => c.campo)).toEqual([
      "rodovia", "uf", "sentido", "faixa", "km_ini", "km_fim", "parametro", "medido_em",
    ]);
    const lista = (campo: string) => COLUNAS_MONITORACAO.find((c) => c.campo === campo)!.lista;
    expect(lista("sentido")).toEqual([...SENTIDOS]);
    expect(lista("pista")).toEqual([...PISTAS]);
    expect(lista("parametro")).toEqual([...PARAMETROS]);
    expect(cabecalhoDaColuna(COLUNAS_MONITORACAO.find((c) => c.campo === "km_ini")!)).toBe("Km inicial (km_ini)");
  });

  it("todo parâmetro de PARAMETROS tem nome, unidade e registro", () => {
    expect(Object.keys(UNIDADES_PARAMETRO).sort()).toEqual([...PARAMETROS].sort());
    for (const p of PARAMETROS) {
      expect(UNIDADES_PARAMETRO[p].nome.length, p).toBeGreaterThan(0);
      expect(UNIDADES_PARAMETRO[p].unidade.length, p).toBeGreaterThan(0);
      expect(UNIDADES_PARAMETRO[p].registro.length, p).toBeGreaterThan(0);
    }
    expect(UNIDADES_PARAMETRO.IRI.unidade).toBe("m/km");
    expect(UNIDADES_PARAMETRO.D0.unidade).toBe("0,01 mm");
    expect(UNIDADES_PARAMETRO.DESNIVEL.unidade).toBe("cm");
  });

  it("cada frase de erro do manual existe no leitor", () => {
    const fonte = readFileSync(LEITOR, "utf-8").replace("${EXTENSAO_MAXIMA_KM}", "1.1");
    expect(ERROS_COMUNS.length).toBeGreaterThan(8);
    for (const e of ERROS_COMUNS) {
      // "<campo> inválido" é montada com o nome da coluna de detalhe: no código aparece como `${chave} inválido`.
      const noCodigo = e.frase === FRASE_CAMPO_INVALIDO ? "${chave} inválido" : e.frase;
      expect(fonte.includes(`"${noCodigo}"`) || fonte.includes(`\`${noCodigo}\``), e.frase).toBe(true);
      expect(e.significado.length).toBeGreaterThan(0);
      expect(e.correcao.length).toBeGreaterThan(0);
    }
  });
});

/** Trecho do código-fonte do leitor entre `inicio` e a próxima `}` em coluna zero. */
function trechoDoLeitor(inicio: string): string {
  const fonte = readFileSync(LEITOR, "utf-8");
  const de = fonte.indexOf(inicio);
  expect(de, inicio).toBeGreaterThanOrEqual(0);
  return fonte.slice(de, fonte.indexOf("\n}\n", de));
}

describe("manual x leitor do formato padrão", () => {
  it("toda frase de erro que o leitor padrão pode emitir está no manual, ou casa com `<campo> inválido`", () => {
    const fonte = (trechoDoLeitor("function montar(") + trechoDoLeitor("function lerPadrao(")).replaceAll("${EXTENSAO_MAXIMA_KM}", "1.1");
    const frases = [...fonte.matchAll(/new Falha\((["`])(.*?)\1\)/g)].map((m) => m[2]);
    expect(frases.length).toBeGreaterThan(10);
    const doManual = new Set(ERROS_COMUNS.map((e) => e.frase));
    for (const f of frases) {
      const campoInvalido = /^\$\{\w+\} inválido$/.test(f);
      expect(campoInvalido || doManual.has(f), f).toBe(true);
    }
    expect(doManual.has(FRASE_CAMPO_INVALIDO)).toBe(true);
  });

  it("uma linha mostra um problema por vez: corrigir um pode revelar outro", () => {
    const abas = lerXlsx(readFileSync(XLSX));
    const cab = abaPorNome(abas, ABA_LEITURAS).porNumero.get(1)!;
    const exemplo = abaPorNome(abas, "Exemplo").linhas.find((l) => l.numero === 3)!;
    const col = (campo: string) => COLUNAS_MONITORACAO.findIndex((c) => c.campo === campo) + 1;
    const celulas = new Map(exemplo.celulas);
    celulas.set(col("uf"), "Bahia");
    celulas.set(col("valor"), "abc");
    const linha: LinhaXlsx = { numero: 2, celulas };
    const linhas = [cab, linha];
    const aba: AbaXlsx = { nome: ABA_LEITURAS, linhas, porNumero: new Map(linhas.map((l) => [l.numero, l])) };
    const r = lerLeituras([aba], "padrao");
    expect(r.problemas).toHaveLength(1);
    expect(r.problemas[0].mensagem).toBe("UF inválida");
  });

  it("data: o leitor aceita dia e mês com dois algarismos e ano com quatro, e recusa o resto; o manual diz isso", () => {
    const abas = lerXlsx(readFileSync(XLSX));
    const cab = abaPorNome(abas, ABA_LEITURAS).porNumero.get(1)!;
    const exemplo = abaPorNome(abas, "Exemplo").linhas.find((l) => l.numero === 3)!;
    const col = COLUNAS_MONITORACAO.findIndex((c) => c.campo === "medido_em") + 1;
    const mensagem = (data: string) => {
      const linha: LinhaXlsx = { numero: 2, celulas: new Map(exemplo.celulas).set(col, data) };
      const linhas = [cab, linha];
      const aba: AbaXlsx = { nome: ABA_LEITURAS, linhas, porNumero: new Map(linhas.map((l) => [l.numero, l])) };
      return lerLeituras([aba], "padrao").problemas[0]?.mensagem ?? null;
    };
    expect(mensagem("10/03/2026")).toBeNull();
    expect(mensagem("2026-03-10")).toBeNull();
    expect(mensagem("1/3/2026")).toBe("data da medição ausente ou inválida");
    expect(mensagem("10/03/26")).toBe("data da medição ausente ou inválida");
    const explicacao = COLUNAS_MONITORACAO.find((c) => c.campo === "medido_em")!.explicacao;
    expect(explicacao).toMatch(/dois algarismos/);
    expect(explicacao).toMatch(/quatro/);
  });

  it("as colunas de detalhe marcadas em colunas.ts são as que o leitor guarda em `detalhe`", () => {
    const marcadas = COLUNAS_MONITORACAO.filter((c) => c.detalhe).map((c) => c.campo);
    expect(marcadas).toHaveLength(11);
    const abas = lerXlsx(readFileSync(XLSX));
    const cab = abaPorNome(abas, ABA_LEITURAS).porNumero.get(1)!;
    const exemplo = abaPorNome(abas, "Exemplo").linhas.find((l) => l.numero === 3)!;
    const celulas = new Map(exemplo.celulas);
    for (const campo of marcadas) celulas.set(COLUNAS_MONITORACAO.findIndex((c) => c.campo === campo) + 1, 1);
    const linhas = [cab, { numero: 2, celulas }];
    const aba: AbaXlsx = { nome: ABA_LEITURAS, linhas, porNumero: new Map(linhas.map((l) => [l.numero, l])) };
    const r = lerLeituras([aba], "padrao");
    expect(r.problemas).toEqual([]);
    expect(Object.keys(r.leituras[0].detalhe).sort()).toEqual([...marcadas].sort());
  });

  it("o manual explica a coordenada pelo que o sistema cumpre", () => {
    expect(TEXTO_COORDENADA).toMatch(/100 m/);
    expect(TEXTO_COORDENADA).toMatch(/km escrito/);
    expect(TEXTO_COORDENADA).toMatch(/marcada/);
    expect(TEXTO_COORDENADA).not.toMatch(/permite conferir/);
    expect(TEXTO_UM_PROBLEMA_POR_LINHA).toMatch(/um problema por vez/);
  });
});

describe("manual-monitoracao-pavimento.pdf publicado", () => {
  it("existe, tem mais de uma página e traz a versão", () => {
    const bytes = readFileSync(PDF);
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const texto = bytes.toString("latin1");
    const paginas = texto.match(/\/Type\s*\/Page[^s]/g) ?? [];
    expect(paginas.length).toBeGreaterThan(1);
    // o título do documento (metadado) leva a versão; o PDF o grava em UTF-16 (um byte zero antes de cada letra)
    expect(texto.replace(/\0/g, "")).toContain(`Manual de preenchimento, versão ${VERSAO_MANUAL}`);
  });
});
