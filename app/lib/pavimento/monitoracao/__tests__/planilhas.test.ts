import { describe, it, expect } from "vitest";
import type { AbaXlsx, LinhaXlsx, ValorXlsx } from "@/lib/planilha/ler_xlsx";
import { lerLeituras, reconhecerFormato } from "../planilhas";

/** Colunas a partir de 0, como no enunciado; o leitor de xlsx numera a partir de 1. */
type Cols = Record<number, ValorXlsx>;
function linha(numero: number, cols: Cols): LinhaXlsx {
  return { numero, celulas: new Map(Object.entries(cols).map(([c, v]) => [Number(c) + 1, v])) };
}
function aba(nome: string, linhas: Record<number, Cols>): AbaXlsx {
  const lista = Object.entries(linhas)
    .map(([n, c]) => linha(Number(n), c))
    .sort((a, b) => a.numero - b.numero);
  return { nome, linhas: lista, porNumero: new Map(lista.map((l) => [l.numero, l])) };
}
const DATA = new Date(Date.UTC(2026, 2, 10));

function iri(dados: Record<number, Cols>, cab: { rodovia?: ValorXlsx; sentido?: ValorXlsx; pista?: ValorXlsx; data?: ValorXlsx } = {}, nome = "CF1") {
  return aba(nome, {
    2: { 0: "LEVANTAMENTO DE IRREGULARIDADE LONGITUDINAL - IR" },
    3: {
      0: "RODOVIA: ",
      1: cab.rodovia === undefined ? "BR-999/BA" : cab.rodovia,
      3: "PISTA:",
      4: cab.pista === undefined ? "NORTE" : cab.pista,
      6: "FAIXA:",
      8: 1,
      10: "SENTIDO:",
      12: cab.sentido === undefined ? "CRESCENTE" : cab.sentido,
    },
    4: { 0: "DATA:", 1: cab.data === undefined ? DATA : cab.data },
    6: { 0: "Inicio (km)", 1: "Fim (km)", 8: "IRI Esq", 9: "IRI Dir", 10: "IRI Médio", 15: "Obs" },
    ...dados,
  });
}
const L_IRI: Cols = { 0: 24.8, 1: 25, 2: -12.345678, 3: -41.5, 8: 2.3, 9: 2.4, 10: 2.35 };

function atr(dados: Record<number, Cols>) {
  return aba("CF1", {
    1: { 0: "AFUNDAMENTO DE TRILHA DE RODA - ATR" },
    2: { 0: "Rodovia", 4: "Esq" },
    3: { 0: "BR-999/BA", 3: "CRESCENTE", 4: "NORTE", 5: 1 },
    4: { 5: "DATA" },
    5: { 1: 24.8, 2: "km 24,80", 5: DATA },
    7: { 0: "km", 1: "km", 2: "Extensão (m)", 4: "ATR_TRI (mm)", 5: "ATR_TRE (mm)", 6: "ATR MÉDIO" },
    ...dados,
  });
}

function fwd(dados: Record<number, Cols>) {
  return aba("DF1", {
    1: { 0: "ENSAIOS DEFLECTOMÉTRICOS - FWD" },
    2: { 0: "Rodovia", 1: "Trecho", 2: "Pista", 3: "Sentido", 4: "Faixa", 5: "Marco", 8: "Força ", 10: "Deflexões (0,01 mm)", 18: "Temp. (ºC)", 20: "Data", 22: "Informações GPS" },
    ...dados,
  });
}
const L_FWD: Cols = {
  0: "BR-999/BA", 1: "Pista Principal", 2: "Sul", 3: "Crescente", 4: 1, 5: 24.8, 8: 50,
  10: 30, 11: 20, 12: 15, 13: 12, 14: 10, 15: 8, 16: 6, 18: 28, 19: 41, 20: DATA, 22: -12.3, 23: "-41,5",
};

const NOMES_PADRAO = ["rodovia", "uf", "sentido", "pista", "faixa", "km_ini", "km_fim", "parametro", "valor", "medido_em", "observacao"];
function padrao(dados: Record<number, Cols>) {
  return aba("Dados", { 1: Object.fromEntries(NOMES_PADRAO.map((n, i) => [i, n])), ...dados });
}

describe("lerLeituras: IRI", () => {
  it("lê IRI com trilhas no detalhe", () => {
    const { leituras, problemas } = lerLeituras([iri({ 7: L_IRI })], "iri");
    expect(problemas).toEqual([]);
    expect(leituras).toEqual([
      {
        aba: "CF1", linha: 7, rodovia: "BR-999", uf: "BA", sentido: "crescente", pista: "principal", faixa: "1",
        km_ini: 24.8, km_fim: 25, lat: -12.345678, lon: -41.5, parametro: "IRI", valor: 2.35,
        detalhe: { esquerda: 2.3, direita: 2.4 }, medido_em: "2026-03-10", observacao: null,
      },
    ]);
  });

  it("usa o sentido, não o nome da pista", () => {
    const [l] = lerLeituras([iri({ 7: L_IRI }, { pista: "NORTE", sentido: "CRESCENTE" })], "iri").leituras;
    expect(l.sentido).toBe("crescente");
    expect(l.pista).toBe("principal");
  });

  it("segmento sem valor fica nulo com a observação", () => {
    const { leituras } = lerLeituras([iri({ 7: { 0: 24.8, 1: 25, 10: "", 15: " OAE (i) " } })], "iri");
    expect(leituras[0].valor).toBeNull();
    expect(leituras[0].observacao).toBe("OAE (i)");
    expect(leituras[0].detalhe).toEqual({});
  });

  it("aceita coordenada com vírgula", () => {
    const { leituras } = lerLeituras([iri({ 7: { ...L_IRI, 2: "-12,345678", 3: "-41,5" } })], "iri");
    expect(leituras[0].lat).toBe(-12.345678);
    expect(leituras[0].lon).toBe(-41.5);
  });

  it("recusa coordenada fora do Brasil ou trocada", () => {
    const { leituras, problemas } = lerLeituras(
      [iri({ 7: { ...L_IRI, 2: 0, 3: 0 }, 8: { ...L_IRI, 0: 25, 1: 25.2, 2: -39, 3: -12 } })],
      "iri",
    );
    expect(leituras).toEqual([]);
    expect(problemas.map((p) => [p.aba, p.linha])).toEqual([["CF1", 7], ["CF1", 8]]);
  });

  it("recusa extensão maior que 1,1 km, valor negativo e data ausente", () => {
    const longa = lerLeituras([iri({ 7: { ...L_IRI, 0: 24, 1: 25.2 } })], "iri");
    expect(longa.leituras).toEqual([]);
    expect(longa.problemas).toHaveLength(1);
    const neg = lerLeituras([iri({ 7: { ...L_IRI, 10: -1 } })], "iri");
    expect(neg.leituras).toEqual([]);
    expect(neg.problemas).toHaveLength(1);
    const semData = lerLeituras([iri({ 7: L_IRI }, { data: "" })], "iri");
    expect(semData.leituras).toEqual([]);
    expect(semData.problemas).toHaveLength(1);
  });

  it("aceita extensão de exatamente 1,1 km", () => {
    expect(lerLeituras([iri({ 7: { ...L_IRI, 0: 24, 1: 25.1 } })], "iri").leituras).toHaveLength(1);
  });

  it("aceita km final menor que o inicial", () => {
    const { leituras } = lerLeituras([iri({ 7: { ...L_IRI, 0: 25, 1: 24.8 } })], "iri");
    expect(leituras[0].km_ini).toBe(25);
    expect(leituras[0].km_fim).toBe(24.8);
  });

  it("sem indicação de marginal, a pista é principal; com a palavra, marginal", () => {
    expect(lerLeituras([iri({ 7: L_IRI }, { pista: "SUL" })], "iri").leituras[0].pista).toBe("principal");
    expect(lerLeituras([iri({ 7: L_IRI }, { pista: "Marginal Norte" })], "iri").leituras[0].pista).toBe("marginal");
  });

  it("arredonda ruído de ponto flutuante e trata célula vazia como nulo", () => {
    const { leituras } = lerLeituras(
      [iri({ 7: { 0: 0.39999999999999998 + 24.4, 1: 218.39999999999998 - 193.2, 8: 2.3000000000000003, 9: "", 10: 2.3499999999999996 } })],
      "iri",
    );
    expect(leituras[0].km_ini).toBe(24.8);
    expect(leituras[0].km_fim).toBe(25.2);
    expect(leituras[0].valor).toBe(2.35);
    expect(leituras[0].detalhe).toEqual({ esquerda: 2.3 });
    expect(leituras[0].lat).toBeNull();
  });

  it("lê até o fim, pulando linhas sem km (linhas vazias no meio)", () => {
    const { leituras } = lerLeituras([iri({ 7: L_IRI, 8: { 15: "nota" }, 20: { ...L_IRI, 0: 25, 1: 25.2 } })], "iri");
    expect(leituras.map((l) => l.linha)).toEqual([7, 20]);
  });

  it("aceita data como número serial", () => {
    const { leituras } = lerLeituras([iri({ 7: L_IRI }, { data: 46091 })], "iri");
    expect(leituras[0].medido_em).toBe("2026-03-10");
  });

  it("normaliza rodovia com espaços e recusa sentido inválido", () => {
    const { leituras } = lerLeituras([iri({ 7: L_IRI }, { rodovia: "br-999 / ba" })], "iri");
    expect([leituras[0].rodovia, leituras[0].uf]).toEqual(["BR-999", "BA"]);
    const ruim = lerLeituras([iri({ 7: L_IRI }, { sentido: "NORTE" })], "iri");
    expect(ruim.leituras).toEqual([]);
    expect(ruim.problemas).toEqual([{ aba: "CF1", linha: 3, mensagem: expect.any(String) }]);
  });

  it("cabeçalho ilegível gera um problema na linha do cabeçalho e nenhuma leitura", () => {
    const { leituras, problemas } = lerLeituras([iri({ 7: L_IRI, 8: { ...L_IRI, 0: 25, 1: 25.2 } }, { rodovia: "" })], "iri");
    expect(leituras).toEqual([]);
    expect(problemas).toHaveLength(1);
    expect(problemas[0].linha).toBe(3);
  });

  it("junta várias abas de dados e pula as que não são do formato", () => {
    const grafico = aba("Gráficos", { 1: { 0: "Gráfico de IRI" } });
    const { leituras } = lerLeituras([iri({ 7: L_IRI }, {}, "CF1"), grafico, iri({ 7: L_IRI }, {}, " CF2 ")], "iri");
    expect(leituras.map((l) => l.aba)).toEqual(["CF1", "CF2"]);
  });
});

describe("lerLeituras: ATR", () => {
  it("lê ATR com as trilhas no detalhe", () => {
    const { leituras, problemas } = lerLeituras([atr({ 9: { 0: 24.8, 1: 25, 4: 3.1, 5: 3.3, 6: 3.2, 11: "obs", 12: -12.3, 13: -41.5 } })], "atr");
    expect(problemas).toEqual([]);
    expect(leituras).toEqual([
      {
        aba: "CF1", linha: 9, rodovia: "BR-999", uf: "BA", sentido: "crescente", pista: "principal", faixa: "1",
        km_ini: 24.8, km_fim: 25, lat: -12.3, lon: -41.5, parametro: "ATR", valor: 3.2,
        detalhe: { esquerda: 3.1, direita: 3.3 }, medido_em: "2026-03-10", observacao: "obs",
      },
    ]);
  });
});

describe("lerLeituras: FWD", () => {
  it("ponto de FWD vira segmento de extensão zero", () => {
    const { leituras, problemas } = lerLeituras([fwd({ 4: L_FWD })], "fwd");
    expect(problemas).toEqual([]);
    expect(leituras).toHaveLength(1);
    const l = leituras[0];
    expect(l.km_ini).toBe(24.8);
    expect(l.km_fim).toBe(l.km_ini);
    expect(l.parametro).toBe("D0");
    expect(l.valor).toBe(30);
    expect(l.lat).toBe(-12.3);
    expect(l.lon).toBe(-41.5);
    expect(l.sentido).toBe("crescente");
    expect(l.pista).toBe("principal");
    expect(l.detalhe).toEqual({ carga_kn: 50, d20: 20, d30: 15, d45: 12, d60: 10, d90: 8, d120: 6, temp_ar: 28, temp_pav: 41 });
  });

  it("marginal vem do texto do trecho", () => {
    const { leituras } = lerLeituras([fwd({ 4: { ...L_FWD, 1: "Pista MARGINAL" } })], "fwd");
    expect(leituras[0].pista).toBe("marginal");
  });

  it("pula a aba de gráficos, que repete o título mas não tem as colunas de dados", () => {
    const graficos = aba("Gráficos", {
      1: { 0: "CONDIÇÃO DEFLECTOMÉTRICA - FWD - D0" },
      2: { 0: "Rodovia", 5: "Trecho", 11: "Sentido" },
      3: { 0: "BR-999/BA", 5: "texto", 11: "Crescente" },
      4: { 0: "BR-999/BA", 5: "texto" },
      5: { 0: "texto", 5: "texto" },
    });
    const abas = [fwd({ 4: L_FWD }), graficos];
    expect(reconhecerFormato(abas)).toBe("fwd");
    const { leituras, problemas } = lerLeituras(abas, "fwd");
    expect(problemas).toEqual([]);
    expect(leituras.map((l) => l.aba)).toEqual(["DF1"]);
  });

  it("só põe no detalhe o que existe", () => {
    const { leituras } = lerLeituras([fwd({ 4: { ...L_FWD, 11: "", 19: "", 18: "" } })], "fwd");
    expect(leituras[0].detalhe).not.toHaveProperty("d20");
    expect(leituras[0].detalhe).not.toHaveProperty("temp_ar");
    expect(leituras[0].detalhe).toHaveProperty("d30", 15);
  });
});

describe("lerLeituras: padrão", () => {
  it("lê pelo nome das colunas e assume pista principal", () => {
    const { leituras, problemas } = lerLeituras(
      [padrao({ 2: { 0: "br-999", 1: "ba", 2: "Decrescente", 3: "", 4: "2", 5: "10,5", 6: "11", 7: "icp", 8: 75, 9: "10/03/2026", 10: "  " } })],
      "padrao",
    );
    expect(problemas).toEqual([]);
    expect(leituras[0]).toMatchObject({
      aba: "Dados", linha: 2, rodovia: "BR-999", uf: "BA", sentido: "decrescente", pista: "principal", faixa: "2",
      km_ini: 10.5, km_fim: 11, parametro: "ICP", valor: 75, medido_em: "2026-03-10", observacao: null, lat: null, lon: null, detalhe: {},
    });
  });

  it("rodovia: mesma regra do banco (maiúsculas, pontas sem espaço, espaços internos reduzidos a um) nos formatos padrão e IRI", () => {
    const p = lerLeituras([padrao({ 2: { 0: "  br   999 ", 1: "ba", 2: "crescente", 4: "1", 5: 1, 6: 2, 7: "IRI", 9: "2026-03-10" } })], "padrao");
    expect(p.leituras[0].rodovia).toBe("BR 999");
    const i = lerLeituras([iri({ 7: L_IRI }, { rodovia: " br   999 / ba " })], "iri");
    expect([i.leituras[0].rodovia, i.leituras[0].uf]).toEqual(["BR 999", "BA"]);
  });

  it("aceita data AAAA-MM-DD e recusa campo obrigatório vazio", () => {
    const ok = lerLeituras([padrao({ 2: { 0: "BR-999", 1: "BA", 2: "crescente", 4: "1", 5: 1, 6: 2, 7: "IRI", 9: "2026-03-10" } })], "padrao");
    expect(ok.leituras[0].medido_em).toBe("2026-03-10");
    const ruim = lerLeituras([padrao({ 2: { 0: "BR-999", 1: "BA", 2: "crescente", 4: "1", 5: 1, 6: 2, 7: "XYZ", 9: "2026-03-10" } })], "padrao");
    expect(ruim.leituras).toEqual([]);
    expect(ruim.problemas).toHaveLength(1);
  });
});

describe("lerLeituras: padrão com rótulo e código", () => {
  const cabecalho = (nomes: string[]) => Object.fromEntries(nomes.map((n, i) => [i, n]));
  const dados: Cols = { 0: "BR-999", 1: "BA", 2: "crescente", 3: "1", 4: "10+500", 5: 11, 6: "IRI", 7: 2.5, 8: "10/03/2026", 9: 2.4, 10: 2.6, 11: 50, 12: 31 };

  it("o código entre parênteses vale; o rótulo pode mudar e o nome sozinho também", () => {
    const rotulos = [
      "Rodovia (rodovia)", "UF (uf)", "Sentido (sentido)", "Faixa (faixa)", "Quilômetro do início (km_ini)", "km_fim",
      "Parâmetro medido (parametro)", "Valor (valor)", "Data (medido_em)", "Trilha esquerda (esquerda)", "direita", "Carga (carga_kn)", "Deflexão a 20 cm (d20)",
    ];
    const a = aba("Leituras", { 1: cabecalho(rotulos), 2: dados });
    expect(reconhecerFormato([a])).toBe("padrao");
    const { leituras, problemas } = lerLeituras([a], "padrao");
    expect(problemas).toEqual([]);
    expect(leituras).toHaveLength(1);
    expect(leituras[0]).toMatchObject({ rodovia: "BR-999", km_ini: 10.5, km_fim: 11, parametro: "IRI", valor: 2.5, medido_em: "2026-03-10" });
  });

  it("colunas de detalhe chegam em detalhe, com a mesma chave dos outros formatos", () => {
    const nomes = ["rodovia", "uf", "sentido", "faixa", "km_ini", "km_fim", "parametro", "valor", "medido_em", "Esquerda (esquerda)", "direita", "carga_kn", "D20 (d20)"];
    const { leituras } = lerLeituras([aba("Leituras", { 1: cabecalho(nomes), 2: dados })], "padrao");
    expect(leituras[0].detalhe).toEqual({ esquerda: 2.4, direita: 2.6, carga_kn: 50, d20: 31 });
  });

  it("detalhe ilegível é problema; #N/A e traço no valor são valor inválido", () => {
    const nomes = ["rodovia", "uf", "sentido", "faixa", "km_ini", "km_fim", "parametro", "valor", "medido_em", "esquerda"];
    const um = (cols: Cols) => lerLeituras([aba("Leituras", { 1: cabecalho(nomes), 2: { ...dados, ...cols } })], "padrao");
    expect(um({ 9: "x" }).problemas.map((p) => p.mensagem)).toEqual(["esquerda inválido"]);
    expect(um({ 7: "#N/A" }).problemas.map((p) => p.mensagem)).toEqual(["valor inválido"]);
    expect(um({ 7: "-" }).problemas.map((p) => p.mensagem)).toEqual(["valor inválido"]);
    expect(um({ 7: { error: "#N/A" } }).problemas.map((p) => p.mensagem)).toEqual(["valor inválido"]);
  });
});

describe("lerLeituras: rodada 3", () => {
  const sem = (r: ReturnType<typeof lerLeituras>) => [r.leituras.length, r.problemas.map((p) => p.mensagem)];

  it("linha com valor ou coordenada e sem km vira problema; só observação continua pulada", () => {
    const comValor = lerLeituras([iri({ 7: { 10: 2.3 } })], "iri");
    expect(sem(comValor)).toEqual([0, ["km inicial ausente ou inválido"]]);
    const comCoord = lerLeituras([iri({ 7: { 2: -12.3, 3: -41.5 } })], "iri");
    expect(comCoord.problemas).toHaveLength(1);
    const atrVal = lerLeituras([atr({ 9: { 6: 3.2 } })], "atr");
    expect(atrVal.problemas).toHaveLength(1);
    const fwdD0 = lerLeituras([fwd({ 4: { ...L_FWD, 5: "" } })], "fwd");
    expect(sem(fwdD0)).toEqual([0, ["km inicial ausente ou inválido"]]);
    const fwdCoord = lerLeituras([fwd({ 4: { 0: "BR-999/BA", 22: -12.3, 23: -41.5 } })], "fwd");
    expect(fwdCoord.problemas).toHaveLength(1);
    const pad = lerLeituras([padrao({ 2: { 0: "BR-999", 8: 75 } })], "padrao");
    expect(pad.problemas).toHaveLength(1);
    const soObs = lerLeituras([iri({ 7: { 15: "nota" } }), fwd({ 4: { 0: "BR-999/BA", 5: "" } })], "iri");
    expect(soObs.problemas).toEqual([]);
    expect(lerLeituras([padrao({ 2: { 10: "nota" } })], "padrao").problemas).toEqual([]);
  });

  it("devolve os nomes das abas não lidas, na ordem do arquivo", () => {
    const abas = [aba("Unifilar", { 1: { 0: "x" } }), iri({ 7: L_IRI }), aba(" Análise ", { 1: { 0: "y" } }), atr({})];
    expect(lerLeituras(abas, "iri").abasPuladas).toEqual(["Unifilar", "Análise", "CF1"]);
    expect(lerLeituras([iri({ 7: L_IRI })], "iri").abasPuladas).toEqual([]);
  });

  it("km no formato de rodovia 56+300 vale 56,3", () => {
    const { leituras } = lerLeituras([iri({ 7: { ...L_IRI, 0: "56+300", 1: "56+500" } })], "iri");
    expect([leituras[0].km_ini, leituras[0].km_fim]).toEqual([56.3, 56.5]);
    for (const ruim of ["56+3000", "56+"]) {
      const r = lerLeituras([iri({ 7: { ...L_IRI, 0: ruim, 1: 57 } })], "iri");
      expect(r.leituras).toEqual([]);
      expect(r.problemas).toHaveLength(1);
    }
    const vr = lerLeituras([iri({ 7: { ...L_IRI, 10: "1+200" } })], "iri");
    expect(vr.problemas).toHaveLength(1);
  });

  it("entradas ruins de número", () => {
    const um = (cols: Cols) => lerLeituras([iri({ 7: { ...L_IRI, ...cols } })], "iri");
    expect(um({ 10: "1.234,5" }).problemas).toHaveLength(1);
    expect(um({ 10: " 2,35 " }).leituras[0].valor).toBe(2.35);
    expect(um({ 0: { error: "#N/A" } }).problemas).toHaveLength(1);
    expect(um({ 10: { error: "#N/A" } }).problemas).toHaveLength(1);
  });

  it("data impossível é problema", () => {
    const um = (d: string) => lerLeituras([padrao({ 2: { 0: "BR-999", 1: "BA", 2: "crescente", 4: "1", 5: 1, 6: 2, 7: "IRI", 9: d } })], "padrao");
    expect(um("31/02/2026").problemas).toHaveLength(1);
    expect(um("02/13/2026").problemas).toHaveLength(1);
    expect(um("28/02/2026").leituras[0].medido_em).toBe("2026-02-28");
  });

  it("fwd com sentido inválido ou faixa vazia, cada um um problema", () => {
    expect(lerLeituras([fwd({ 4: { ...L_FWD, 3: "Norte" } })], "fwd").problemas).toHaveLength(1);
    const r = lerLeituras([fwd({ 4: { ...L_FWD, 4: "" } })], "fwd");
    expect(r.leituras).toEqual([]);
    expect(r.problemas).toHaveLength(1);
  });

  it("padrão: pista marginal vale, lateral e UF por extenso são problema", () => {
    const um = (cols: Cols) => lerLeituras([padrao({ 2: { 0: "BR-999", 1: "BA", 2: "crescente", 4: "1", 5: 1, 6: 2, 7: "IRI", 9: "2026-03-10", ...cols } })], "padrao");
    expect(um({ 3: "marginal" }).leituras[0].pista).toBe("marginal");
    expect(um({ 3: "lateral" }).problemas).toHaveLength(1);
    expect(um({ 1: "Bahia" }).problemas).toHaveLength(1);
  });

  it("cabeçalho do ATR sem data: um problema e nenhuma leitura", () => {
    const r = lerLeituras([atr({ 5: { 1: 24.8 }, 9: { 0: 24.8, 1: 25, 6: 3.2 }, 10: { 0: 25, 1: 25.2, 6: 3.1 } })], "atr");
    expect(r.leituras).toEqual([]);
    expect(r.problemas).toHaveLength(1);
    expect(r.problemas[0].linha).toBe(5);
  });
});

describe("reconhecerFormato", () => {
  it("reconhece cada formato pelo cabeçalho, mesmo com abas que não são dados", () => {
    const extra = aba("Unifilar", { 1: { 0: "qualquer coisa" } });
    expect(reconhecerFormato([extra, iri({ 7: L_IRI })])).toBe("iri");
    expect(reconhecerFormato([atr({})])).toBe("atr");
    expect(reconhecerFormato([fwd({})])).toBe("fwd");
    expect(reconhecerFormato([padrao({})])).toBe("padrao");
  });

  it("não reconhece planilha de outro tipo", () => {
    expect(reconhecerFormato([aba("Plan1", { 1: { 0: "Relatório" }, 2: { 0: 1 } })])).toBeNull();
    expect(reconhecerFormato([])).toBeNull();
  });

  it("abas de formatos diferentes no mesmo arquivo não são reconhecidas", () => {
    expect(reconhecerFormato([iri({}), atr({})])).toBeNull();
  });
});
