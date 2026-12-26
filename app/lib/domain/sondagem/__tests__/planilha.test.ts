import { describe, it, expect } from "vitest";
import { COLUNAS, cabecalhoDaColuna, chaveKm, codigosParecidos, lerPlanilhaSondagens, type AbaPlanilha, type LinhaBruta } from "../planilha";

/** Linha com TODAS as colunas da aba (como o adaptador do xlsx faz), vazias salvo as informadas. */
function bruta(aba: AbaPlanilha, linha: number, parcial: Record<string, string>): LinhaBruta {
  const valores: Record<string, string> = {};
  for (const c of COLUNAS[aba]) valores[cabecalhoDaColuna(c)] = parcial[c.chave] ?? "";
  return { aba, linha, valores };
}
const loca = (linha: number, p: Record<string, string> = {}) =>
  bruta("LOCA", linha, { codigo: "SP-01", tipo: "SP", prof_final_m: "10,45", rodovia: "BR-116/BA", km: "56+300", ...p });
const geol = (linha: number, de: string, ate: string, p: Record<string, string> = {}) =>
  bruta("GEOL", linha, { furo: "SP-01", prof_de_m: de, prof_ate_m: ate, descricao: "Areia", ...p });
const ispt = (linha: number, prof: string, p: Record<string, string> = {}) =>
  bruta("ISPT", linha, { furo: "SP-01", prof_m: prof, golpes_1: "3", golpes_2: "4", golpes_3: "5", ...p });

describe("lerPlanilhaSondagens", () => {
  it("furo válido com 2 camadas e 2 SPT → 1 furo, 0 problemas", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "5"), geol(3, "5", "10,45"), ispt(2, "1"), ispt(3, "2")]);
    expect(r.problemas).toEqual([]);
    expect(r.furos).toHaveLength(1);
    expect(r.furos[0].camadas).toHaveLength(2);
    expect(r.furos[0].spt).toHaveLength(2);
    expect(r.furos[0].loca.prof_final_m).toBe(10.45);
  });

  it("UTM N sem vírgula decimal → erro na linha certa citando vírgula decimal; furo excluído", () => {
    const r = lerPlanilhaSondagens([
      loca(2),
      loca(3, { codigo: "SP-02", utm_e: "485284,0024", utm_n: "90791327888", utm_fuso: "23", datum: "SIRGAS 2000" }),
    ]);
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-01"]);
    const p = r.problemas.find((x) => x.codigo === "utm_fora_da_faixa")!;
    expect(p).toMatchObject({ aba: "LOCA", linha: 3, nivel: "erro", furo: "SP-02" });
    expect(p.mensagem).toContain("vírgula decimal");
  });

  it("UTM válido com fuso e datum vira posição utm", () => {
    const r = lerPlanilhaSondagens([loca(2, { utm_e: "485284,0024", utm_n: "8291327,5", utm_fuso: "23S", datum: "SIRGAS 2000" })]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].loca.posicao).toMatchObject({ modo: "utm", utm_fuso: 23, datum: "sirgas2000", rodovia: "BR-116/BA" });
  });

  it("UTM sem fuso/datum → fuso_ausente", () => {
    const r = lerPlanilhaSondagens([loca(2, { utm_e: "485284", utm_n: "8291327" })]);
    expect(r.problemas[0]).toMatchObject({ codigo: "fuso_ausente", linha: 2 });
    expect(r.furos).toEqual([]);
  });

  it("filha apontando furo ausente da LOCA → furo_inexistente", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "5", { furo: "XX-99" })]);
    expect(r.problemas).toEqual([expect.objectContaining({ aba: "GEOL", linha: 2, codigo: "furo_inexistente", nivel: "erro" })]);
    expect(r.furos).toHaveLength(1);
  });

  it("camadas sobrepostas → camada_sobreposta e o furo some (inteiro)", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "5"), geol(3, "4", "10"), ispt(2, "1")]);
    expect(r.problemas.map((p) => p.codigo)).toEqual(["camada_sobreposta"]);
    expect(r.problemas[0].linha).toBe(3);
    expect(r.furos).toEqual([]);
  });

  it("erro numa filha exclui o furo inteiro, não só a linha", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "5"), geol(3, "5", "abc")]);
    expect(r.problemas[0]).toMatchObject({ codigo: "numero_ilegivel", aba: "GEOL", linha: 3 });
    expect(r.furos).toEqual([]);
    expect(r.furosNoArquivo).toBe(1);
  });

  it("código repetido em LOCA → duplicado (todas as linhas)", () => {
    const r = lerPlanilhaSondagens([loca(2), loca(3)]);
    expect(r.problemas.map((p) => [p.linha, p.codigo])).toEqual([[2, "duplicado"], [3, "duplicado"]]);
    expect(r.furos).toEqual([]);
  });

  it.each([["56+300"], ["56,3"], ["56.3"]])("km %s → 56,3", (km) => {
    const r = lerPlanilhaSondagens([loca(2, { km })]);
    expect(r.furos[0].loca.posicao).toMatchObject({ modo: "km", km: 56.3 });
  });

  it("km ilegível → km_ilegivel", () => {
    expect(lerPlanilhaSondagens([loca(2, { km: "cinquenta" })]).problemas[0].codigo).toBe("km_ilegivel");
  });

  it("cabeçalho com rótulo editado mas código AGS4 intacto é lido", () => {
    const l = loca(2);
    const valores = Object.fromEntries(
      Object.entries(l.valores).map(([h, v]) => [h === "Furo (LOCA_ID)" ? "Nome do ponto (LOCA_ID)" : h, v])
    );
    const r = lerPlanilhaSondagens([{ ...l, valores }]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].codigo).toBe("SP-01");
  });

  it("coluna obrigatória ausente no cabeçalho → um erro e nada importado", () => {
    const l = loca(2);
    delete l.valores["Furo (LOCA_ID)"];
    const r = lerPlanilhaSondagens([l]);
    expect(r.problemas).toEqual([expect.objectContaining({ codigo: "coluna_ausente", linha: 1 })]);
    expect(r.furos).toEqual([]);
  });

  it("afastamento sem lado LD/LE é erro da linha", () => {
    for (const lado of ["", "eixo"]) {
      const r = lerPlanilhaSondagens([loca(2, { lado, afastamento_m: "10" })]);
      expect(r.furos).toEqual([]);
      expect(r.problemas[0].mensagem).toMatch(/Informe o lado \(LD ou LE\) para aplicar o afastamento/);
    }
    expect(lerPlanilhaSondagens([loca(2, { lado: "LE", afastamento_m: "10" })]).problemas).toEqual([]);
  });

  it("tipo inválido e obrigatório ausente", () => {
    expect(lerPlanilhaSondagens([loca(2, { tipo: "ZZ" })]).problemas[0].codigo).toBe("tipo_invalido");
    expect(lerPlanilhaSondagens([loca(2, { prof_final_m: "" })]).problemas[0].codigo).toBe("obrigatorio_ausente");
  });

  it("testemunho não entra pela planilha: a mensagem diz onde cadastrar e não o lista como tipo aceito", () => {
    for (const tipo of ["testemunho", "Testemunho de pavimento"]) {
      const p = lerPlanilhaSondagens([loca(2, { tipo })]).problemas[0];
      expect(p.codigo).toBe("tipo_invalido");
      expect(p.mensagem).toContain("se cadastra pela tela");
    }
    expect(lerPlanilhaSondagens([loca(2, { tipo: "ZZ" })]).problemas[0].mensagem).not.toContain("testemunho");
  });

  it("aceita tipo por prefixo, nome ou rótulo", () => {
    for (const t of ["PI", "Poço de inspeção", "poco_inspecao"]) {
      expect(lerPlanilhaSondagens([loca(2, { tipo: t })]).furos[0].loca.tipo).toBe("poco_inspecao");
    }
  });

  it("SPT: penetração > 15 ou golpes negativos → spt_penetracao_invalida", () => {
    const a = lerPlanilhaSondagens([loca(2), ispt(2, "1", { pen_1_cm: "20" })]);
    expect(a.problemas[0]).toMatchObject({ codigo: "spt_penetracao_invalida", aba: "ISPT" });
    const b = lerPlanilhaSondagens([loca(2), ispt(2, "1", { golpes_1: "-2" })]);
    expect(b.problemas[0].codigo).toBe("spt_penetracao_invalida");
  });

  it("SPT sem penetração informada assume 15 cm", () => {
    const r = lerPlanilhaSondagens([loca(2), ispt(2, "1")]);
    expect(r.furos[0].spt[0]).toMatchObject({ pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15 });
  });

  it("SPT com profundidade repetida → duplicado", () => {
    const r = lerPlanilhaSondagens([loca(2), ispt(2, "1"), ispt(3, "1")]);
    expect(r.problemas[0]).toMatchObject({ codigo: "duplicado", aba: "ISPT", linha: 3 });
  });

  it("SPT em furo de trado → aba_incompativel", () => {
    const r = lerPlanilhaSondagens([loca(2, { tipo: "TR" }), ispt(2, "1")]);
    expect(r.problemas[0].codigo).toBe("aba_incompativel");
  });

  it("unidade fora do catálogo → aviso; camada entra sem unidade", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "10,45", { unidade: "xisto" })], { unidades: ["aterro", "saprolito"] });
    expect(r.problemas).toEqual([expect.objectContaining({ nivel: "aviso", codigo: "unidade_desconhecida", linha: 2 })]);
    expect(r.furos[0].unidadeCodigos).toEqual([undefined]);
  });

  it("unidade do catálogo é resolvida (tolera caixa e separador)", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "10,45", { unidade: "Rocha Alterada" })], { unidades: ["rocha_alterada"] });
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].unidadeCodigos).toEqual(["rocha_alterada"]);
  });

  it("km sem malha cadastrada (dado recebido por parâmetro) → erro km_sem_malha na linha do furo; furo excluído", () => {
    const linhas = [loca(2), loca(3, { codigo: "SP-02", km: "80+000" })];
    const r = lerPlanilhaSondagens(linhas, { kmsSemMalha: new Set([chaveKm("BR-116/BA", 56.3)]) });
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-02"]);
    expect(r.problemas).toEqual([
      expect.objectContaining({ aba: "LOCA", linha: 2, furo: "SP-01", nivel: "erro", codigo: "km_sem_malha" }),
    ]);
    expect(r.problemas[0].mensagem).toContain("Não há malha cadastrada neste intervalo");
    expect(lerPlanilhaSondagens(linhas).problemas).toEqual([]);
  });

  it("km sem malha não vale para furo posicionado por UTM (o salvar só avisa)", () => {
    const utm = loca(2, { utm_e: "485284,0024", utm_n: "8291327,5", utm_fuso: "23S", datum: "SIRGAS 2000" });
    const r = lerPlanilhaSondagens([utm], { kmsSemMalha: new Set([chaveKm("BR-116/BA", 56.3)]) });
    expect(r.problemas).toEqual([]);
    expect(r.furos).toHaveLength(1);
  });

  it("mais de 5 furos com o mesmo km, coordenadas diferentes → um aviso km_generico com os códigos (não bloqueia)", () => {
    const linhas = Array.from({ length: 6 }, (_, i) =>
      loca(i + 2, { codigo: `SP-${i}`, utm_e: String(485284 + i * 100), utm_n: "8291327", utm_fuso: "23", datum: "SIRGAS 2000" })
    );
    const r = lerPlanilhaSondagens(linhas);
    expect(r.furos).toHaveLength(6);
    expect(r.problemas).toEqual([expect.objectContaining({ nivel: "aviso", codigo: "km_generico" })]);
    expect(r.problemas[0].mensagem).toContain("SP-0, SP-1");
    expect(lerPlanilhaSondagens(linhas.slice(0, 5)).problemas).toEqual([]);
  });

  // P-15: data de execução fora de 1990..hoje+1 ano só avisa (não bloqueia o furo).
  it.each(["01/01/1900", "31/12/2100"])("data de execução %s → aviso data_improvavel, furo entra", (d) => {
    const r = lerPlanilhaSondagens([loca(2, { data_inicio: d })], { hoje: new Date("2026-12-14T12:00:00Z") });
    expect(r.furos).toHaveLength(1);
    expect(r.problemas).toEqual([expect.objectContaining({ nivel: "aviso", codigo: "data_improvavel" })]);
  });

  it("data de execução plausível não gera aviso", () => {
    const r = lerPlanilhaSondagens([loca(2, { data_inicio: "03/02/2026" })], { hoje: new Date("2026-12-14T12:00:00Z") });
    expect(r.problemas).toEqual([]);
  });

  it("km genérico lista só os 10 primeiros códigos e conta o resto; km diferente não agrupa", () => {
    const linhas = Array.from({ length: 13 }, (_, i) => loca(i + 2, { codigo: `F${i}` }));
    const m = lerPlanilhaSondagens(linhas).problemas[0].mensagem;
    expect(m).toContain("F9");
    expect(m).not.toContain("F10");
    expect(m).toContain("e mais 3");
    const mistos = Array.from({ length: 12 }, (_, i) => loca(i + 2, { codigo: `F${i}`, km: String(50 + i) }));
    expect(lerPlanilhaSondagens(mistos).problemas).toEqual([]);
  });

  it("filha com furo ausente na LOCA → contada em linhasSemFuro", () => {
    const r = lerPlanilhaSondagens([loca(2), geol(2, "0", "5", { furo: "XX-9" }), ispt(2, "1", { furo: "XX-9" })]);
    expect(r.linhasSemFuro).toBe(2);
    expect(lerPlanilhaSondagens([loca(2), geol(2, "0", "5")]).linhasSemFuro).toBe(0);
  });

  it("filha com código quase igual ao da LOCA exclui o furo da LOCA, citando o código parecido", () => {
    const r = lerPlanilhaSondagens([loca(2, { codigo: "SP-01" }), geol(2, "0", "5", { furo: "sp1" })]);
    expect(r.furos).toEqual([]);
    const p = r.problemas.find((x) => x.codigo === "codigo_parecido")!;
    expect(p).toMatchObject({ aba: "LOCA", linha: 2, furo: "SP-01", nivel: "erro" });
    expect(p.mensagem).toContain("truncaria");
    expect(p.mensagem).toContain("sp1");
    expect(r.problemas.some((x) => x.codigo === "furo_inexistente")).toBe(true);
  });

  it("código genuinamente diferente não exclui o furo da LOCA", () => {
    const r = lerPlanilhaSondagens([loca(2, { codigo: "SP-01" }), geol(2, "0", "5", { furo: "SP-10" })]);
    expect(r.furos).toHaveLength(1);
    expect(r.problemas.map((x) => x.codigo)).toEqual(["furo_inexistente"]);
  });

  it("SPT com golpes sem penetração ao lado de penetração ≠ 15 → aviso; com todas em 15 ou vazias, não", () => {
    const r = lerPlanilhaSondagens([loca(2), ispt(2, "1", { pen_1_cm: "15", pen_2_cm: "8", pen_3_cm: "" })]);
    expect(r.furos).toHaveLength(1);
    expect(r.problemas).toEqual([expect.objectContaining({ nivel: "aviso", codigo: "spt_incremento_incompleto", linha: 2 })]);
    expect(lerPlanilhaSondagens([loca(2), ispt(2, "1", { pen_1_cm: "15", pen_2_cm: "15" })]).problemas).toEqual([]);
    expect(lerPlanilhaSondagens([loca(2), ispt(2, "1")]).problemas).toEqual([]);
  });
});

describe("aviso de SPT incompleto agregado", () => {
  it("um aviso por furo, com até 5 profundidades e 'e mais N'", () => {
    const linhas = [loca(2), loca(3, { codigo: "SP-02" })];
    for (let i = 0; i < 7; i++) linhas.push(ispt(10 + i, String(i + 1), { pen_1_cm: "15", pen_2_cm: "8", pen_3_cm: "", golpes_3: "5" }));
    linhas.push(ispt(30, "1", { furo: "SP-02", pen_1_cm: "15", pen_2_cm: "8", pen_3_cm: "", golpes_3: "5" }));
    const av = lerPlanilhaSondagens(linhas).problemas.filter((p) => p.codigo === "spt_incremento_incompleto");
    expect(av).toHaveLength(2);
    expect(av[0]).toMatchObject({ furo: "SP-01", linha: 10 });
    expect(av[0].mensagem).toContain("e mais 2");
    expect(av[1].furo).toBe("SP-02");
  });
});

describe("codigosParecidos", () => {
  it.each([
    ["SP-1", "SP-01"],
    ["sp01", "SP-01"],
    ["SP 01", "SP-01"],
    ["SP_001", "SP-01"],
    ["SP.01", "SP-01"],
  ])("%s ~ %s", (a, b) => expect(codigosParecidos(a, b)).toBe(true));
  it.each([
    ["SP-10", "SP-01"],
    ["SP-01A", "SP-01"],
    ["SP-01", "SP-01"],
    ["TR-01", "SP-01"],
    ["P-1-2", "P-12"],
    ["SP-1.2", "SP-12"],
    ["SP-12", "SP-1.2"],
  ])("%s !~ %s", (a, b) => expect(codigosParecidos(a, b)).toBe(false));
});

describe("lerPlanilhaSondagens (cont.)", () => {
  it("linha de exemplo do modelo é recusada", () => {
    expect(lerPlanilhaSondagens([loca(2, { codigo: "EXEMPLO-SP-01" })]).problemas[0].codigo).toBe("linha_exemplo");
  });

  it("NA, rotativa e data dd/mm/aaaa", () => {
    const r = lerPlanilhaSondagens([
      loca(2, { tipo: "RT", data_inicio: "03/02/2026" }),
      bruta("WSTG", 2, { furo: "SP-01", tipo: "inicial", prof_na_m: "2,1" }),
      bruta("CORE", 2, { furo: "SP-01", prof_de_m: "5", prof_ate_m: "8", diametro: "NX", rqd_pct: "40", recuperacao_pct: "80" }),
    ]);
    expect(r.problemas).toEqual([]);
    expect(r.furos[0].loca.data_inicio).toBe("2026-02-03");
    expect(r.furos[0].na).toHaveLength(1);
    expect(r.furos[0].manobras).toHaveLength(1);
  });

  it("cota sem origem → erro com o nome do campo", () => {
    const p = lerPlanilhaSondagens([loca(2, { cota_boca_m: "812,3" })]).problemas[0];
    expect(p.codigo).toBe("valor_invalido");
    expect(p.mensagem).toContain("Origem da cota");
  });

  it("linhas totalmente vazias são ignoradas", () => {
    expect(lerPlanilhaSondagens([loca(2), bruta("GEOL", 2, {})]).problemas).toEqual([]);
  });
});
