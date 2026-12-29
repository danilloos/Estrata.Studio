import { describe, it, expect } from "vitest";
import { aplicarGmm, exigeMotivoGmm, ordenarOpcoesGmm, prepararGmm, resolverGmm, situacaoDaOrigem, type GmmOpcao } from "../gmm_ref";

const op = (id: string, o: Partial<GmmOpcao> = {}): GmmOpcao => ({
  id,
  codigo: `COD-${id}`,
  gmm: 2.45,
  validadoEm: "2031-08-01T10:00:00Z",
  tracoId: "T1",
  ...o,
});
const velho = op("v", { gmm: 2.41, validadoEm: "2031-07-01T10:00:00Z" });
const novo = op("n", { gmm: 2.47, validadoEm: "2031-08-10T10:00:00Z" });
const outroTraco = op("o", { gmm: 2.5, tracoId: "T2", validadoEm: "2031-09-01T10:00:00Z" });
const opcoes = [velho, outroTraco, novo];

describe("ordenarOpcoesGmm", () => {
  it("validado mais recente primeiro; sem valor ou fora de 1,5 a 3,0 sai; valor com 3 casas", () => {
    const r = ordenarOpcoesGmm([
      velho,
      op("nulo", { gmm: null as unknown as number }),
      op("alto", { gmm: 3.2 }),
      op("casas", { gmm: 2.45678, validadoEm: "2031-10-01T10:00:00Z" }),
      op("semdata", { validadoEm: null }),
    ]);
    expect(r.map((x) => x.id)).toEqual(["casas", "v", "semdata"]);
    expect(r[0].gmm).toBe(2.457);
  });
});

describe("resolverGmm", () => {
  it("mesmo traço: passa sozinho o validado mais recente", () => {
    expect(resolverGmm(null, "T1", opcoes)).toEqual({ opcao: novo, modo: "automatico", invalida: false });
  });
  it("sem traço, ou traço sem ensaio validado: campo livre", () => {
    expect(resolverGmm(undefined, null, opcoes)).toEqual({ opcao: null, modo: "livre", invalida: false });
    expect(resolverGmm(null, "T9", opcoes)).toEqual({ opcao: null, modo: "livre", invalida: false });
  });
  it("ensaio sem traço nunca passa sozinho para ficha sem traço", () => {
    expect(resolverGmm(null, null, [op("x", { tracoId: null })]).opcao).toBeNull();
  });
  it("escolhido na lista vence o automático, mesmo de outro traço", () => {
    expect(resolverGmm("o", "T1", opcoes)).toEqual({ opcao: outroTraco, modo: "escolhido", invalida: false });
  });
  it("escolhido que não vale mais: sem opção e sinalizado", () => {
    expect(resolverGmm("sumiu", "T1", opcoes)).toEqual({ opcao: null, modo: "escolhido", invalida: true });
  });
  it("digitado à mão: não herda nada", () => {
    expect(resolverGmm("manual", "T1", opcoes)).toEqual({ opcao: null, modo: "digitado", invalida: false });
  });
});

describe("aplicarGmm", () => {
  it("grava o valor no campo de cada ficha e a origem", () => {
    for (const [fe, campo] of [["FE19", "gmm_referencia"], ["FE20", "rice_gmm"], ["FE22", "densidade_maxima_teorica_gmm"], ["FE33", "densidade_maxima_teorica_gmm"]]) {
      expect(aplicarGmm(fe, resolverGmm(null, "T1", opcoes))).toEqual({ bruto: { [campo]: 2.47 }, atributos: { gmm_ref_origem_id: "n" } });
    }
  });
  it("sem opção: não toca no valor (a origem fica para a revalidação); digitado limpa a origem", () => {
    expect(aplicarGmm("FE20", resolverGmm("sumiu", "T1", opcoes))).toEqual({ bruto: {}, atributos: {} });
    expect(aplicarGmm("FE20", resolverGmm("manual", "T1", opcoes))).toEqual({ bruto: {}, atributos: { gmm_ref_origem_id: null } });
  });
  it("ficha que não usa densidade máxima: nada", () => {
    expect(aplicarGmm("FE17", resolverGmm(null, "T1", opcoes))).toEqual({ bruto: {}, atributos: {} });
  });
});

describe("exigeMotivoGmm", () => {
  it("troca de um ensaio que vale: exige", () => {
    expect(exigeMotivoGmm(null, "manual", "T1", opcoes)).toBe(true);
    expect(exigeMotivoGmm(null, "v", "T1", opcoes)).toBe(true);
    expect(exigeMotivoGmm("o", "manual", null, opcoes)).toBe(true);
  });
  it("primeira escolha, volta ao automático, mesma referência ou origem que não vale: não exige", () => {
    expect(exigeMotivoGmm(null, "o", null, opcoes)).toBe(false);
    expect(exigeMotivoGmm("manual", null, "T1", opcoes)).toBe(false);
    expect(exigeMotivoGmm("v", "v", "T1", opcoes)).toBe(false);
    expect(exigeMotivoGmm("sumiu", "manual", "T9", opcoes)).toBe(false);
  });
  it("escolher na lista o mesmo ensaio que já valia no automático não exige", () => {
    expect(exigeMotivoGmm(null, "n", "T1", opcoes)).toBe(false);
  });
});

describe("situacaoDaOrigem (aviso na ficha validada)", () => {
  it("mesma origem e mesmo valor: em dia", () => {
    expect(situacaoDaOrigem("n", 2.47, opcoes)).toBe("em_dia");
  });
  it("valor corrigido, ensaio que deixou de valer, e sem origem", () => {
    expect(situacaoDaOrigem("n", 2.4, opcoes)).toBe("valor_mudou");
    expect(situacaoDaOrigem("sumiu", 2.47, opcoes)).toBe("nao_vale");
    expect(situacaoDaOrigem(null, 2.47, opcoes)).toBe("em_dia");
  });
});

describe("prepararGmm (o que o servidor aceita da tela)", () => {
  const MOTIVO = "O ensaio usado foi feito em outra usina.";
  const salva = (atributos: Record<string, unknown> = {}, valor: unknown = 2.47) => ({ atributos, bruto: { rice_gmm: valor } });
  const prep = (s: ReturnType<typeof salva> | null, atributos: Record<string, unknown>, valor: unknown = 2.47, o: GmmOpcao[] | undefined = opcoes, traco: string | null = "T1") =>
    prepararGmm("FE20", traco, s, { atributos, bruto: { rice_gmm: valor } }, o);

  it("troca do ensaio automático sem motivo de 20 letras: recusa; com motivo: grava o motivo sem espaços nas pontas", () => {
    expect(prep(salva(), { gmm_ref_id: "v" })).toHaveProperty("erro", expect.stringContaining("20"));
    expect(prep(salva(), { gmm_ref_id: "v", gmm_ref_motivo: "   curto            " })).toHaveProperty("erro");
    expect(prep(salva(), { gmm_ref_id: "v", gmm_ref_motivo: ` ${MOTIVO} ` })).toMatchObject({ atributos: { gmm_ref_id: "v", gmm_ref_motivo: MOTIVO } });
  });
  it("ensaio fora da lista da obra: recusa; o que já estava salvo passa", () => {
    expect(prep(salva(), { gmm_ref_id: "de-outra-obra", gmm_ref_motivo: MOTIVO })).toHaveProperty("erro", expect.stringContaining("não encontrado"));
    expect(prep(salva({ gmm_ref_id: "sumiu" }), { gmm_ref_id: "sumiu" })).toMatchObject({ atributos: { gmm_ref_id: "sumiu" } });
  });
  it("a origem vem do banco: a tela não a inventa, e o motivo salvo não muda sem troca", () => {
    const r = prep(salva({ gmm_ref_id: "v", gmm_ref_motivo: MOTIVO, gmm_ref_origem_id: "v" }), {
      gmm_ref_id: "v", gmm_ref_motivo: "outro motivo inventado agora", gmm_ref_origem_id: "forjada", executor: "A",
    });
    expect(r).toEqual({ atributos: { gmm_ref_id: "v", gmm_ref_motivo: MOTIVO, gmm_ref_origem_id: "v", executor: "A" } });
  });
  it("voltar ao automático apaga o motivo", () => {
    expect(prep(salva({ gmm_ref_id: "manual", gmm_ref_motivo: MOTIVO }), { gmm_ref_id: null, gmm_ref_motivo: MOTIVO })).toMatchObject({
      atributos: { gmm_ref_id: null, gmm_ref_motivo: null },
    });
  });
  it("ensaio que deixou de valer: valor igual mantém a origem; valor novo digitado vira valor à mão", () => {
    const s = salva({ gmm_ref_id: "sumiu", gmm_ref_origem_id: "sumiu" });
    expect(prep(s, { gmm_ref_id: "sumiu" })).toMatchObject({ atributos: { gmm_ref_origem_id: "sumiu" } });
    expect(prep(s, { gmm_ref_id: "sumiu" }, 2.4)).toMatchObject({ atributos: { gmm_ref_id: "manual", gmm_ref_origem_id: null } });
  });
  it("automático cujo ensaio saiu: valor novo digitado perde a origem antiga", () => {
    expect(prep(salva({ gmm_ref_origem_id: "x" }), {}, 2.4, opcoes, "T9")).toMatchObject({ atributos: { gmm_ref_origem_id: null } });
  });
  it("lista não lida: não troca de ensaio nem muda valor que veio de ensaio; o resto grava", () => {
    const semLista = (s: ReturnType<typeof salva>, a: Record<string, unknown>, v?: number) =>
      prepararGmm("FE20", "T1", s, { atributos: a, bruto: { rice_gmm: v ?? 2.47 } }, undefined);
    expect(semLista(salva(), { gmm_ref_id: "manual", gmm_ref_motivo: MOTIVO })).toHaveProperty("erro", expect.stringContaining("Tente de novo"));
    expect(semLista(salva({ gmm_ref_origem_id: "n" }), {}, 2.4)).toHaveProperty("erro");
    expect(semLista(salva({ gmm_ref_origem_id: "n" }), {})).toMatchObject({ atributos: { gmm_ref_origem_id: "n" } });
    expect(semLista(salva(), {}, 2.4)).toHaveProperty("atributos");
  });
  it("ficha nova sem corpo salvo e ficha que não usa densidade máxima", () => {
    expect(prep(null, {})).toHaveProperty("atributos");
    expect(prepararGmm("FE17", null, null, { atributos: { a: 1 }, bruto: {} }, undefined)).toEqual({ atributos: { a: 1 } });
  });
});
