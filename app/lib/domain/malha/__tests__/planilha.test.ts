import { describe, it, expect } from "vitest";
import {
  COLUNAS_FIXAS,
  calcularDiff,
  montarPlanilha,
  type LinhaPlanilha,
  type MarcoExistente,
  type MarcoPlanilha,
} from "@/lib/domain/malha/planilha";
import { CAMPOS_RECONHECIDOS } from "@/lib/domain/malha/campos";

const marco = (over: Partial<MarcoPlanilha> = {}): MarcoPlanilha => ({
  rodovia: "BR-116/BA",
  uf: "BA",
  km: 422.5,
  rodovia_coincidente: null,
  km_coincidente: null,
  lon: -38.9652694832,
  lat: -12.2229857134,
  atributos: { km_snv: 422.871, acostamento_atual: true, zona: "Rural" },
  extras: { "Situação (SNV)": "Divergente (>100 m ou >150 m)" },
  ...over,
});

describe("T-169 f4 montarPlanilha — export (§7)", () => {
  const { cabecalho, linhas } = montarPlanilha([
    marco(),
    marco({ km: 422.6, extras: { "Malha SNV (leg_multim)": "Duplicada" } }),
  ]);

  it("colunas: fixas, depois TODOS os reconhecidos na ordem do catálogo, depois extras em ordem alfabética", () => {
    expect(cabecalho).toEqual([
      ...COLUNAS_FIXAS,
      ...CAMPOS_RECONHECIDOS.map((c) => c.rotulo),
      "Malha SNV (leg_multim)",
      "Situação (SNV)",
    ]);
  });

  it("km sai como estaca, Sim/Não no vocabulário do KMZ, número como número", () => {
    const col = (nome: string) => linhas[0][cabecalho.indexOf(nome)];
    expect(col("Km")).toBe("422+500");
    expect(col("Latitude")).toBe(-12.2229857134);
    expect(col("Acostamento Atual (TH)")).toBe("Sim");
    expect(col("Km SNV (DNIT)")).toBe(422.871);
    expect(col("Pista Atual")).toBeNull();
    expect(col("Situação (SNV)")).toBe("Divergente (>100 m ou >150 m)");
    expect(col("Malha SNV (leg_multim)")).toBeNull();
  });
});

describe("T-208 colunas Município e Zona de projeto na planilha", () => {
  it("export traz as duas colunas com os valores de atributos", () => {
    const { cabecalho, linhas } = montarPlanilha([
      marco({ atributos: { municipio: "Euclides da Cunha", zona_projeto: "zona 5" } }),
    ]);
    expect(linhas[0][cabecalho.indexOf("Município")]).toBe("Euclides da Cunha");
    expect(linhas[0][cabecalho.indexOf("Zona de projeto")]).toBe("zona 5");
  });

  it("reimport aparado grava em atributos sem erro", () => {
    const r = calcularDiff(
      ["Rodovia", "UF", "Km", "Município", "Zona de projeto"],
      [linha({ Município: " Euclides da Cunha ", "Zona de projeto": "zona 5" })],
      [existente()]
    );
    expect(r.erros).toEqual([]);
    expect(r.alteracoes[0].atributos).toMatchObject({ municipio: "Euclides da Cunha", zona_projeto: "zona 5" });
  });
});

const existente = (over: Partial<MarcoExistente> = {}): MarcoExistente => ({
  id: "m1",
  rodovia: "BR-116/BA",
  km: 422.5,
  atributos: { km_snv: 422.871, acostamento_atual: true, zona: "Rural" },
  extras: { "Situação (SNV)": "Divergente" },
  ...over,
});

const linha = (valores: Record<string, string | number | boolean | null>, n = 2): LinhaPlanilha => ({
  linha: n,
  valores: { Rodovia: "BR-116/BA", UF: "BA", Km: "422+500", ...valores },
});

describe("T-169 f4 calcularDiff — reimportação (§7)", () => {
  it("planilha exportada e devolvida sem edição = diff vazio (roundtrip)", () => {
    const marcos = [marco(), marco({ km: 422.6 })];
    const { cabecalho, linhas } = montarPlanilha(marcos);
    const planilha: LinhaPlanilha[] = linhas.map((l, i) => ({
      linha: i + 2,
      valores: Object.fromEntries(cabecalho.map((h, j) => [h, l[j]])),
    }));
    const r = calcularDiff(cabecalho, planilha, [
      existente({ atributos: marcos[0].atributos, extras: marcos[0].extras }),
      existente({ id: "m2", km: 422.6, atributos: marcos[1].atributos, extras: marcos[1].extras }),
    ]);
    expect(r.alteracoes).toEqual([]);
    expect(r.erros).toEqual([]);
    expect(r.semMudanca).toBe(2);
  });

  it("edita atributo reconhecido com o tipo certo e lista antes → depois", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Zona", "Km SNV (DNIT)"], [
      linha({ Zona: "Urbana", "Km SNV (DNIT)": "423,1" }),
    ], [existente()]);
    expect(r.alteracoes).toHaveLength(1);
    expect(r.alteracoes[0].mudancas).toEqual([
      { campo: "Zona", antes: "Rural", depois: "Urbana" },
      { campo: "Km SNV (DNIT)", antes: 422.871, depois: 423.1 },
    ]);
    expect(r.alteracoes[0].atributos).toEqual({ km_snv: 423.1, acostamento_atual: true, zona: "Urbana" });
  });

  it("célula vazia APAGA o valor (decisão do usuário)", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Zona", "Situação (SNV)"], [
      linha({ Zona: null, "Situação (SNV)": "" }),
    ], [existente()]);
    expect(r.alteracoes[0].mudancas).toEqual([
      { campo: "Zona", antes: "Rural", depois: null },
      { campo: "Situação (SNV)", antes: "Divergente", depois: null },
    ]);
    expect(r.alteracoes[0].atributos).not.toHaveProperty("zona");
    expect(r.alteracoes[0].extras).toEqual({});
  });

  it("coluna ausente da planilha não mexe no campo (só o que veio é aplicado)", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Zona"], [linha({ Zona: "Urbana" })], [existente()]);
    expect(r.alteracoes[0].extras).toEqual({ "Situação (SNV)": "Divergente" });
    expect(r.alteracoes[0].atributos.km_snv).toBe(422.871);
  });

  it("coluna nova vira extra", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Responsável"], [linha({ Responsável: "Equipe A" })], [existente()]);
    expect(r.alteracoes[0].extras).toEqual({ "Situação (SNV)": "Divergente", Responsável: "Equipe A" });
  });

  it("latitude/longitude e endereços são somente leitura: editar não gera mudança", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Latitude", "Rodovia coincidente"], [
      linha({ Latitude: -1, "Rodovia coincidente": "BR-999/BA" }),
    ], [existente()]);
    expect(r.alteracoes).toEqual([]);
    expect(r.semMudanca).toBe(1);
  });

  it("Sim/Não e boolean do Excel valem para campo sim/não", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Acostamento Atual (TH)"], [
      linha({ "Acostamento Atual (TH)": "Não" }),
      linha({ Km: "422+600", "Acostamento Atual (TH)": false }, 3),
    ], [existente(), existente({ id: "m2", km: 422.6 })]);
    expect(r.alteracoes.map((a) => a.atributos.acostamento_atual)).toEqual([false, false]);
  });

  it("km numérico do Excel casa com o marco (422.5 ≡ 422+500)", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Zona"], [linha({ Km: 422.5, Zona: "Urbana" })], [existente()]);
    expect(r.alteracoes).toHaveLength(1);
  });

  it("marco inexistente é erro: reimportação só atualiza, não cria", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Zona"], [linha({ Km: "999+000", Zona: "Urbana" }, 7)], [existente()]);
    expect(r.alteracoes).toEqual([]);
    expect(r.erros).toEqual([{ linha: 7, mensagem: expect.stringMatching(/não existe.*KMZ/) }]);
  });

  it("valor ilegível em campo numérico é erro da linha, e a linha não é aplicada", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Km SNV (DNIT)", "Zona"], [
      linha({ "Km SNV (DNIT)": "quatrocentos", Zona: "Urbana" }),
    ], [existente()]);
    expect(r.alteracoes).toEqual([]);
    expect(r.erros[0].mensagem).toMatch(/Km SNV \(DNIT\)/);
  });

  it("mesmo marco duas vezes na planilha: a segunda é erro", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km", "Zona"], [
      linha({ Zona: "Urbana" }, 2),
      linha({ Zona: "Rural" }, 3),
    ], [existente()]);
    expect(r.alteracoes).toHaveLength(1);
    expect(r.erros).toEqual([{ linha: 3, mensagem: expect.stringMatching(/repetido/) }]);
  });

  it("linha totalmente vazia é ignorada", () => {
    const r = calcularDiff(["Rodovia", "UF", "Km"], [{ linha: 9, valores: { Rodovia: null, UF: "", Km: null } }], []);
    expect(r).toEqual({ alteracoes: [], erros: [], semMudanca: 0 });
  });

  it("planilha sem as colunas Rodovia e Km é recusada inteira", () => {
    const r = calcularDiff(["Zona"], [{ linha: 2, valores: { Zona: "Urbana" } }], [existente()]);
    expect(r.erros).toEqual([{ linha: 1, mensagem: expect.stringMatching(/Rodovia.*Km/) }]);
  });
});
