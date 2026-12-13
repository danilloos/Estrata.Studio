import { describe, it, expect } from "vitest";
import { baseSql, literaisDaRestricao } from "@/lib/__tests__/base_sql";
import { SERIE_031 } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import {
  CURVA_SCHEMA,
  curvaCompleta,
  extractCurva,
  passanteParaRetida,
  curvaParaBrutoFe20,
} from "../curva";

/** T-245, SPECS §Curva-Projeto: curva granulométrica de projeto guardada no traço. */
const curvaOk = { "1": 100, "3_4": 98, "1_2": 90, "3_8": 80, "1_4": 70, "4": 60, "8": 45, "16": 33, "30": 25, "50": 17, "100": 11, "200": 6 };

describe("T-245 — banco × série da DNIT 031", () => {
  const sql = baseSql();

  it("CHECK da peneira = SERIE_031", () => {
    expect([...SERIE_031].sort()).toEqual(literaisDaRestricao("projeto_dosagem_curva_peneira_check").sort());
  });

  it("tabela filha com RLS, unique por peneira e só-leitura após aprovação", () => {
    expect(sql).toContain("CREATE TABLE public.projeto_dosagem_curva (");
    expect(sql).toContain("ALTER TABLE public.projeto_dosagem_curva ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("UNIQUE (dosagem_id, peneira)");
    expect(sql).toContain("fn_dosagem_curva_so_leitura");
    expect(sql).toMatch(/ON public\.projeto_dosagem_curva FOR EACH ROW EXECUTE FUNCTION public\.fn_auditoria/);
  });
});

describe("T-245 — curva (puro)", () => {
  it("passante → retida acumulada (100 − passante), com 1 casa de arredondamento estável", () => {
    expect(passanteParaRetida(98.3)).toBeCloseTo(1.7, 6);
    expect(passanteParaRetida(100)).toBe(0);
    expect(passanteParaRetida(0)).toBe(100);
  });

  it("curva completa = as 12 peneiras presentes", () => {
    expect(curvaCompleta(curvaOk)).toBe(true);
    const { "200": _drop, ...parcial } = curvaOk;
    expect(curvaCompleta(parcial)).toBe(false);
    expect(curvaCompleta({})).toBe(false);
  });

  it("schema: aceita curva completa e curva parcial (rascunho)", () => {
    expect(CURVA_SCHEMA.safeParse(curvaOk).success).toBe(true);
    expect(CURVA_SCHEMA.safeParse({ "3_8": 80, "4": 60 }).success).toBe(true);
    expect(CURVA_SCHEMA.safeParse({}).success).toBe(true);
  });

  it("schema: recusa passante fora de 0–100", () => {
    expect(CURVA_SCHEMA.safeParse({ ...curvaOk, "4": 101 }).success).toBe(false);
    expect(CURVA_SCHEMA.safeParse({ ...curvaOk, "4": -1 }).success).toBe(false);
  });

  it("schema: recusa curva que cresce da peneira maior para a menor", () => {
    expect(CURVA_SCHEMA.safeParse({ ...curvaOk, "4": 75 }).success).toBe(false); // 3/8 = 80, nº4 = 75, 1/4 = 70 ok; nº4 > 1/4
    const r = CURVA_SCHEMA.safeParse({ "3_8": 60, "4": 70 });
    expect(r.success).toBe(false);
  });

  it("schema: recusa peneira fora da série", () => {
    expect(CURVA_SCHEMA.safeParse({ "999": 50 }).success).toBe(false);
  });

  it("extractCurva lê curva[<peneira>] do FormData, ignora vazio e mantém a ordem da série", () => {
    const fd = new FormData();
    fd.set("curva[4]", "60");
    fd.set("curva[3_8]", "80,5");
    fd.set("curva[200]", "");
    fd.set("outro", "x");
    expect(extractCurva(fd)).toEqual({ "3_8": 80.5, "4": 60 });
  });

  it("curvaParaBrutoFe20: só curva completa vira retida acumulada de gr_projeto; parcial devolve null", () => {
    const b = curvaParaBrutoFe20(curvaOk) as { retida_acumulada: Record<string, number> };
    expect(b.retida_acumulada["4"]).toBe(40);
    expect(b.retida_acumulada["200"]).toBe(94);
    expect(Object.keys(b.retida_acumulada)).toHaveLength(12);
    expect(curvaParaBrutoFe20({ "4": 60 })).toBeNull();
    expect(curvaParaBrutoFe20({})).toBeNull();
  });
});
