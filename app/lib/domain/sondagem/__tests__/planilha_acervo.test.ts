import { describe, it, expect } from "vitest";
import { COLUNAS, cabecalhoDaColuna, lerPlanilhaSondagens, type AbaPlanilha, type LinhaBruta } from "../planilha";

// T-195 — lacunas do acervo DNIT (SPECS §Sondagens §11).

function bruta(aba: AbaPlanilha, linha: number, parcial: Record<string, string>): LinhaBruta {
  const valores: Record<string, string> = {};
  for (const c of COLUNAS[aba]) valores[cabecalhoDaColuna(c)] = parcial[c.chave] ?? "";
  return { aba, linha, valores };
}
const loca = (linha: number, p: Record<string, string> = {}) =>
  bruta("LOCA", linha, { codigo: "PP-01", tipo: "PP", prof_final_m: "0,47", rodovia: "BR-116/BA", km: "274,202", ...p });
const geol = (linha: number, de: string, ate: string, p: Record<string, string> = {}) =>
  bruta("GEOL", linha, { furo: "PP-01", prof_de_m: de, prof_ate_m: ate, descricao: "Base cascalho", ...p });
const lab = (linha: number, p: Record<string, string> = {}) =>
  bruta("LAB", linha, { furo: "PP-01", amostra_codigo: "PP-01-BASE", ...p });
const dprb = (linha: number, prof: string, golpes: string, p: Record<string, string> = {}) =>
  bruta("DPRB", linha, { furo: "DCP-01", prof_mm: prof, golpes, ...p });
const furoDcp = (linha = 2) => loca(linha, { codigo: "DCP-01", tipo: "DCP", prof_final_m: "0,8" });

describe("LOCA — rastreabilidade do acervo", () => {
  it("estaca, estaqueamento e km SNV vão para colunas próprias (km SNV sai da observação)", () => {
    const r = lerPlanilhaSondagens([
      loca(2, { estaca: "4420+10,00", estaqueamento: "DNIT Lote 01 — eixo", km_snv: "88,798", observacao: "Poço 1" }),
    ]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].loca).toMatchObject({ estaca: "4420+10,00", estaqueamento: "DNIT Lote 01 — eixo", km_snv: 88.798, observacao: "Poço 1" });
  });

  it("km estimado por correlação = Sim marca o furo", () => {
    const r = lerPlanilhaSondagens([loca(2, { km_estimado: "Sim" })]);
    expect(r.furos[0].loca.km_estimado).toBe(true);
    expect(lerPlanilhaSondagens([loca(2)]).furos[0].loca.km_estimado).toBe(false);
  });

  it("datum inferido com UTM é aceito; sem coordenada é erro", () => {
    const ok = lerPlanilhaSondagens([
      loca(2, { utm_e: "507000", utm_n: "8800000", utm_fuso: "24", datum: "SIRGAS 2000", datum_inferido: "Sim" }),
    ]);
    expect(ok.problemas).toEqual([]);
    expect(ok.furos[0].loca.datum_inferido).toBe(true);
    const ruim = lerPlanilhaSondagens([loca(2, { datum_inferido: "Sim" })]);
    expect(ruim.problemas[0]).toMatchObject({ aba: "LOCA", codigo: "valor_invalido", nivel: "erro" });
    expect(ruim.furos).toEqual([]);
  });

  it("cota do boletim (referência não declarada) é origem aceita", () => {
    const r = lerPlanilhaSondagens([loca(2, { cota_boca_m: "210,5", cota_origem: "cota do boletim" })]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].loca).toMatchObject({ cota_boca_m: 210.5, cota_origem: "boletim" });
  });
});

describe("LOCA — origem do dado (concessão × acervo)", () => {
  it("sem origem = concessão", () => {
    expect(lerPlanilhaSondagens([loca(2)]).furos[0].loca.origem_dado).toBe("concessao");
  });

  it("acervo DNIT com referência e data do documento (sem data de execução)", () => {
    const r = lerPlanilhaSondagens([
      loca(2, { origem_dado: "projetos do DNIT", origem_ref: "DNIT BR-116/BA Lote 02", data_documento: "15/01/2015" }),
    ]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].loca).toMatchObject({ origem_dado: "acervo_dnit", origem_ref: "DNIT BR-116/BA Lote 02", data_documento: "2015-01-15" });
    expect(r.furos[0].loca.data_inicio).toBeUndefined();
  });

  it("acervo sem nenhuma data (execução ou documento) → erro", () => {
    const r = lerPlanilhaSondagens([loca(2, { origem_dado: "acervo DNIT" })]);
    expect(r.problemas[0]).toMatchObject({ aba: "LOCA", codigo: "valor_invalido", nivel: "erro" });
    expect(r.furos).toEqual([]);
  });

  it("acervo com data de execução real basta", () => {
    const r = lerPlanilhaSondagens([loca(2, { origem_dado: "acervo DNIT", data_inicio: "09/04/2015" })]);
    expect(r.problemas).toEqual([]);
  });

  it("origem desconhecida → valor_invalido", () => {
    const r = lerPlanilhaSondagens([loca(2, { origem_dado: "outra coisa" })]);
    expect(r.problemas[0]).toMatchObject({ codigo: "valor_invalido" });
  });
});

describe("DPRB — penetrômetro dinâmico (DCP)", () => {
  it("furo DCP com leituras", () => {
    const r = lerPlanilhaSondagens([furoDcp(), dprb(2, "0", "1"), dprb(3, "42,5", "5")]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].loca.tipo).toBe("dcp");
    expect(r.furos[0].dcp).toEqual([{ prof_mm: 0, golpes: 1 }, { prof_mm: 42.5, golpes: 5 }]);
  });

  it("leitura DCP em furo SPT → aba_incompativel", () => {
    const r = lerPlanilhaSondagens([loca(2, { tipo: "SP" }), dprb(2, "10", "2", { furo: "PP-01" })]);
    expect(r.problemas[0]).toMatchObject({ aba: "DPRB", codigo: "aba_incompativel" });
  });

  it("golpes zero ou fracionário → valor_invalido; profundidade repetida → duplicado", () => {
    const zero = lerPlanilhaSondagens([furoDcp(), dprb(2, "10", "0")]);
    expect(zero.problemas[0]).toMatchObject({ aba: "DPRB", codigo: "valor_invalido" });
    const rep = lerPlanilhaSondagens([furoDcp(), dprb(2, "10", "2"), dprb(3, "10", "3")]);
    expect(rep.problemas[0]).toMatchObject({ aba: "DPRB", linha: 3, codigo: "duplicado" });
    expect(rep.furos).toEqual([]);
  });
});

describe("LAB — laboratório por camada", () => {
  const camadaBase = () => geol(2, "0,09", "0,29", { amostra_codigo: "PP-01-BASE" });

  it("linha casada pela amostra da camada, com valores pt-BR, NP e GC com %", () => {
    const r = lerPlanilhaSondagens([
      loca(2),
      camadaBase(),
      lab(2, {
        p_n200: "15,0", p_n10: "66", ll_pct: "NL", ip_pct: "NP", hrb: "A-2-4", energia: "modificada",
        dens_max_g_cm3: "2,240", umid_otima_pct: "4,8", isc_pct: "96", expansao_pct: "0,00",
        dens_in_situ_g_cm3: "2,222", umid_in_situ_pct: "4,1", gc_pct: "99,2%",
      }),
    ]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].lab).toEqual([
      expect.objectContaining({
        amostra_codigo: "PP-01-BASE", p_n200: 15, p_n10: 66, ll_pct: "NL", ip_pct: "NP", hrb: "A-2-4",
        energia: "modificada", dens_max_g_cm3: 2.24, isc_pct: 96, expansao_pct: 0, gc_pct: 99.2,
      }),
    ]);
  });

  it("amostra que não existe nas camadas do furo → erro e furo excluído", () => {
    const r = lerPlanilhaSondagens([loca(2), camadaBase(), lab(2, { amostra_codigo: "PP-01-SB", isc_pct: "40" })]);
    expect(r.problemas[0]).toMatchObject({ aba: "LAB", linha: 2, codigo: "amostra_inexistente", nivel: "erro" });
    expect(r.furos).toEqual([]);
  });

  it("densidade em kg/m³ na coluna de g/cm³ → erro citando a unidade", () => {
    const r = lerPlanilhaSondagens([loca(2), camadaBase(), lab(2, { dens_max_g_cm3: "2055" })]);
    expect(r.problemas[0]).toMatchObject({ aba: "LAB", codigo: "valor_invalido" });
    expect(r.problemas[0].mensagem).toContain("g/cm³");
  });

  it("linha sem nenhum resultado → erro", () => {
    const r = lerPlanilhaSondagens([loca(2), camadaBase(), lab(2)]);
    expect(r.problemas[0]).toMatchObject({ aba: "LAB", codigo: "obrigatorio_ausente" });
  });

  it("mesma amostra duas vezes na LAB → duplicado", () => {
    const r = lerPlanilhaSondagens([loca(2), camadaBase(), lab(2, { isc_pct: "96" }), lab(3, { isc_pct: "90" })]);
    expect(r.problemas[0]).toMatchObject({ aba: "LAB", linha: 3, codigo: "duplicado" });
  });

  it("LAB de furo fora da LOCA → furo_inexistente", () => {
    const r = lerPlanilhaSondagens([loca(2), lab(2, { furo: "XX-9", isc_pct: "10" })]);
    expect(r.problemas[0]).toMatchObject({ aba: "LAB", codigo: "furo_inexistente" });
    expect(r.linhasSemFuro).toBe(1);
  });
});
