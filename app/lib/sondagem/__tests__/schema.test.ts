import { describe, it, expect } from "vitest";
import {
  SONDAGEM_FORM_SCHEMA,
  SPT_FORM_SCHEMA,
  CAMADA_FORM_SCHEMA,
  NA_FORM_SCHEMA,
  MANOBRA_FORM_SCHEMA,
} from "../schema";

const base = { codigo: "SP-001", tipo: "spt", prof_final_m: "10,45" };
const POS = { modo: "km", rodovia: "BR-116/BA", km: "1" };
describe("SONDAGEM_FORM_SCHEMA", () => {
  // P-15: 0 é recusado, então o texto não pode dizer "entre 0 e …".
  it("profundidade 0 recusada com texto que não contradiz a regra", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      ...base,
      prof_final_m: "0",
      prof_programada_m: "0",
      posicao: { modo: "km", rodovia: "BR-116/BA", km: "1" },
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const msgs = r.error.issues.map((i) => i.message);
      expect(msgs).toContain("Profundidade final deve ser maior que 0 e até 1000 m");
      expect(msgs).toContain("Valor deve ser maior que 0 e até 1000");
      expect(msgs.some((m) => /entre 0 e/.test(m))).toBe(false);
    }
  });
  it("aceita posição por km com vírgula decimal", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { modo: "km", rodovia: "BR-116/BA", km: "56+300" } });
    expect(r.success && r.data.posicao).toEqual({ modo: "km", rodovia: "BR-116/BA", km: 56.3 });
    expect(r.success && r.data.prof_final_m).toBe(10.45);
  });
  it("UTM exige fuso e datum", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { modo: "utm", utm_e: "485284,0024", utm_n: "9078994,3907" } });
    expect(r.success).toBe(false);
  });
  it("UTM completa com vírgula decimal", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      ...base,
      posicao: { modo: "utm", utm_e: "485284,0024", utm_n: "9078994,3907", utm_fuso: "24", datum: "sirgas2000" },
    });
    expect(r.success && r.data.posicao).toMatchObject({ utm_e: 485284.0024, utm_n: 9078994.3907, utm_fuso: 24 });
  });
  it("cota informada exige origem", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({ ...base, cota_boca_m: "212", posicao: { modo: "km", rodovia: "BR-116/BA", km: "1" } });
    expect(r.success).toBe(false);
  });
  it("data_fim anterior a data_inicio é erro de campo", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      ...base,
      data_inicio: "2026-05-10",
      data_fim: "2026-05-01",
      posicao: { modo: "km", rodovia: "BR-116/BA", km: "1" },
    });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["data_fim"]);
  });
  it("afastamento > 0 sem lado LD/LE é erro de campo em posicao.lado", () => {
    const km = { modo: "km", rodovia: "BR-116/BA", km: "1" };
    for (const lado of [undefined, "", "eixo", "canteiro"]) {
      const r = SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { ...km, lado, afastamento_m: "10" } });
      expect(r.success).toBe(false);
      expect(!r.success && r.error.issues[0]).toMatchObject({
        path: ["posicao", "lado"],
        message: "Informe o lado (LD ou LE) para aplicar o afastamento.",
      });
    }
    expect(SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { ...km, lado: "LD", afastamento_m: "10" } }).success).toBe(true);
    expect(SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { ...km, lado: "eixo", afastamento_m: "0" } }).success).toBe(true);
    expect(SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { ...km, afastamento_m: "" } }).success).toBe(true);
  });
  it("km com coordenada sem rodovia é erro de campo", () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({ ...base, posicao: { modo: "latlng", lat: "-12,5", lng: "-41,2", km: "3" } });
    expect(r.success).toBe(false);
  });
});

describe("filhas", () => {
  it("SPT: penetração além de 15 cm é inválida", () => {
    expect(SPT_FORM_SCHEMA.safeParse({ prof_m: "1", golpes_1: "3", golpes_2: "4", golpes_3: "5", pen_3_cm: "20" }).success).toBe(false);
  });
  it("SPT: penetração ausente assume 15 cm", () => {
    const r = SPT_FORM_SCHEMA.safeParse({ prof_m: "1,5", golpes_1: "3", golpes_2: "4", golpes_3: "5" });
    expect(r.success && [r.data.pen_1_cm, r.data.pen_2_cm, r.data.pen_3_cm]).toEqual([15, 15, 15]);
  });
  it("camada: ate deve superar de", () => {
    expect(CAMADA_FORM_SCHEMA.safeParse({ prof_de_m: "1", prof_ate_m: "1", descricao: "Areia" }).success).toBe(false);
    expect(CAMADA_FORM_SCHEMA.safeParse({ prof_de_m: "0", prof_ate_m: "1,5", descricao: "Areia" }).success).toBe(true);
  });
  it("NA: não encontrado exclui profundidade", () => {
    expect(NA_FORM_SCHEMA.safeParse({ tipo: "inicial", nao_encontrado: true, prof_na_m: "2" }).success).toBe(false);
    expect(NA_FORM_SCHEMA.safeParse({ tipo: "inicial", nao_encontrado: true }).success).toBe(true);
    expect(NA_FORM_SCHEMA.safeParse({ tipo: "24h" }).success).toBe(false);
  });
  it("testemunho aceita código vazio (o banco gera); os outros tipos continuam exigindo", () => {
    const t = SONDAGEM_FORM_SCHEMA.safeParse({ tipo: "testemunho", codigo: "", prof_final_m: "0,3", posicao: POS });
    expect(t.success).toBe(true);
    if (t.success) expect(t.data.codigo).toBeUndefined();
    const s = SONDAGEM_FORM_SCHEMA.safeParse({ tipo: "spt", codigo: "  ", prof_final_m: "3", posicao: POS });
    expect(s.success).toBe(false);
    if (!s.success) expect(s.error.issues.map((i) => i.path.join("."))).toContain("codigo");
  });
  it("testemunho com código reservado mantém o código", () => {
    const t = SONDAGEM_FORM_SCHEMA.safeParse({ tipo: "testemunho", codigo: " CP-0007 ", prof_final_m: "0,3", posicao: POS });
    expect(t.success && t.data.codigo).toBe("CP-0007");
  });
  it("camada aceita o id da camada já salva (para corrigir a profundidade mantendo a letra)", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const r = CAMADA_FORM_SCHEMA.safeParse({ id, prof_de_m: "0", prof_ate_m: "0,1", descricao: "CBUQ" });
    expect(r.success && r.data.id).toBe(id);
    expect(CAMADA_FORM_SCHEMA.safeParse({ id: "x", prof_de_m: "0", prof_ate_m: "0,1", descricao: "CBUQ" }).success).toBe(false);
    const sem = CAMADA_FORM_SCHEMA.safeParse({ id: "", prof_de_m: "0", prof_ate_m: "0,1", descricao: "CBUQ" });
    expect(sem.success && sem.data.id).toBeUndefined();
  });
  it("manobra: RQD não excede recuperação", () => {
    expect(MANOBRA_FORM_SCHEMA.safeParse({ prof_de_m: "1", prof_ate_m: "2", recuperacao_pct: "50", rqd_pct: "60" }).success).toBe(false);
  });
});
