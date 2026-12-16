import { describe, it, expect } from "vitest";
import { FE36_UMIDADE } from "./FE36_umidade";
import { FE06_EQUIVALENTE_AREIA } from "./FE06_equivalente_areia";
import { calcularLinhasLog, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { Campo } from "./_types";
import {
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
} from "@/lib/limite_aceite/schema";
import { limsDaFicha } from "@/lib/limite_aceite/ficha_lims";
import { OVERRIDES_EXEMPLO } from "@/lib/limite_aceite/__tests__/_corporativo_exemplo";

function logCampo(spec: { resultado_bruto: readonly Campo[] }): Campo {
  const c = spec.resultado_bruto.find((x) => x.tipo === "table_log_rows");
  if (!c) throw new Error("sem table_log_rows");
  return c;
}

describe("FE36 — umidade (T-252, asfalto 04)", () => {
  it("registrada no catálogo, família solos_agregados, só linhas de registro", () => {
    expect(FICHA_CATALOG.FE36).toBe(FE36_UMIDADE);
    expect(getSpec("FE36")).toBe(FE36_UMIDADE);
    expect(FE36_UMIDADE.fe_code).toBe("FE36");
    expect(FE36_UMIDADE.familia).toBe("solos_agregados");
    expect(FE36_UMIDADE.formulas).toEqual([]);
  });

  const colunas = logCampo(FE36_UMIDADE).logRowsConfig!.colunas;
  const lims = { lim_umid_agr_graudo_max_pct: 3, lim_umid_agr_miudo_max_pct: 4 };
  // 100 g de cápsula; solo úmido 200 g, seco 197 g → água 3 g / solo seco 97 g = 3,09 %
  const linha = { capsula: "C1", massa_capsula_g: 100, massa_umida_g: 300, massa_seca_g: 297 };

  it("calcula água, solo seco e umidade (água ÷ solo seco × 100)", () => {
    const [r] = calcularLinhasLog(colunas, { tipo_material: "solo" }, [linha], lims);
    expect(r.agua_g).toBe(3);
    expect(r.solo_seco_g).toBe(197);
    expect(r.umidade_pct as number).toBeCloseTo((3 / 197) * 100, 6);
  });

  it("agregado graúdo: ≤ 3 % passa, acima reprova; miúdo: ≤ 4 %", () => {
    const u = (agua: number) => ({ massa_capsula_g: 100, massa_umida_g: 200 + agua, massa_seca_g: 200 }); // solo seco 100 g → umidade = agua %
    const st = (tipo: string, agua: number) => calcularLinhasLog(colunas, { tipo_material: tipo }, [u(agua)], lims)[0].umidade_status;
    expect(st("agregado_graudo", 3)).toBe(1);
    expect(st("agregado_graudo", 3.5)).toBe(0);
    expect(st("agregado_miudo", 4)).toBe(1);
    expect(st("agregado_miudo", 4.5)).toBe(0);
  });

  it("limite não configurado (ausente, nulo ou o 'sem limite' de 100 %): status nulo, nunca 'dentro do limite'", () => {
    const agua = { massa_capsula_g: 100, massa_umida_g: 300, massa_seca_g: 250 }; // umidade 33,3 %
    const st = (tipo: string, l: Record<string, number | null>) =>
      calcularLinhasLog(colunas, { tipo_material: tipo }, [agua], l)[0].umidade_status;
    const SEM_LIMITE = { lim_umid_agr_graudo_max_pct: 100, lim_umid_agr_miudo_max_pct: 100 };
    expect(st("agregado_graudo", SEM_LIMITE)).toBeNull();
    expect(st("agregado_miudo", SEM_LIMITE)).toBeNull();
    expect(st("agregado_graudo", {})).toBeNull();
    expect(st("agregado_graudo", { lim_umid_agr_graudo_max_pct: null })).toBeNull();
    // limite configurado de um tipo não "empresta" para o outro
    expect(st("agregado_miudo", { lim_umid_agr_graudo_max_pct: 3, lim_umid_agr_miudo_max_pct: 100 })).toBeNull();
  });

  it("marca a linha como 'sem limite' só quando o agregado tem tipo e o limite não está configurado", () => {
    const col = colunas.find((c) => c.name === "umidade_status")!;
    const flag = (tipo: string | undefined, l: Record<string, number | null>) =>
      calcularLinhasLog(colunas, tipo ? { tipo_material: tipo } : {}, [linha], l)[0][`${col.name}__sem_limite`];
    const SEM_LIMITE = { lim_umid_agr_graudo_max_pct: 100, lim_umid_agr_miudo_max_pct: 100 };
    expect(flag("agregado_graudo", SEM_LIMITE)).toBe(true);
    expect(flag("agregado_miudo", {})).toBe(true);
    expect(flag("agregado_graudo", lims)).toBeUndefined();
    expect(flag("solo", SEM_LIMITE)).toBeUndefined();
    expect(flag(undefined, SEM_LIMITE)).toBeUndefined();
  });

  it("solo ou material sem tipo: sem status (nulo), nunca reprovado", () => {
    expect(calcularLinhasLog(colunas, { tipo_material: "solo" }, [linha], lims)[0].umidade_status).toBeNull();
    expect(calcularLinhasLog(colunas, {}, [linha], lims)[0].umidade_status).toBeNull();
  });

  it("solo seco zero ou ausente: umidade nula (não infinito)", () => {
    const [r] = calcularLinhasLog(colunas, { tipo_material: "agregado_graudo" }, [{ massa_capsula_g: 100, massa_umida_g: 100, massa_seca_g: 100 }], lims);
    expect(r.umidade_pct).toBeNull();
    expect(r.umidade_status).toBeNull();
  });

  it("limites: tipo novo, lim_* só da FE36, default da norma sem limite, corporativo 3 e 4 %", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("umidade_agregado");
    expect(LIMITE_NORMATIVO_DEFAULTS.umidade_agregado).toEqual({ graudo_max_pct: 100, miudo_max_pct: 100 });
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.umidade_agregado.safeParse({ graudo_max_pct: 3, miudo_max_pct: 4 }).success).toBe(true);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.umidade_agregado.safeParse({ graudo_max_pct: -1, miudo_max_pct: 4 }).success).toBe(false);
    expect([...limsDaFicha("FE36")].sort()).toEqual(["lim_umid_agr_graudo_max_pct", "lim_umid_agr_miudo_max_pct"]);
    expect(LIMITE_PARAMETROS.filter((p) => p.tipo === "umidade_agregado").every((p) => p.fe_code === "FE36")).toBe(true);
    const o = OVERRIDES_EXEMPLO.find((x) => x.tipo === "umidade_agregado");
    expect(o?.item).toBe("EX-04");
    expect(o?.valores).toEqual({ graudo_max_pct: 3, miudo_max_pct: 4 });
  });
});

describe("FE06 — equivalente de areia (T-252, asfalto 02/04)", () => {
  it("registrada no catálogo, família solos_agregados, só linhas de registro", () => {
    expect(FICHA_CATALOG.FE06).toBe(FE06_EQUIVALENTE_AREIA);
    expect(FE06_EQUIVALENTE_AREIA.fe_code).toBe("FE06");
    expect(FE06_EQUIVALENTE_AREIA.familia).toBe("solos_agregados");
    expect(FE06_EQUIVALENTE_AREIA.formulas).toEqual([]);
  });

  const colunas = logCampo(FE06_EQUIVALENTE_AREIA).logRowsConfig!.colunas;
  const lims = { lim_ea_min_pct: 55 };
  // EA = h2 / h1 × 100 em 3 provetas; a amostra usa a média.
  const amostra = (h: [number, number][]) => ({
    amostra: "A1",
    h1_1: h[0][0], h2_1: h[0][1], h1_2: h[1][0], h2_2: h[1][1], h1_3: h[2][0], h2_3: h[2][1],
  });

  it("EA de cada proveta e média das 3", () => {
    const [r] = calcularLinhasLog(colunas, {}, [amostra([[10, 6], [10, 6.2], [10, 5.8]])], lims);
    expect(r.ea_1 as number).toBeCloseTo(60, 6);
    expect(r.ea_2 as number).toBeCloseTo(62, 6);
    expect(r.ea_3 as number).toBeCloseTo(58, 6);
    expect(r.ea_media as number).toBeCloseTo(60, 6);
  });

  it("média ≥ 55 % passa; abaixo reprova; no limite passa", () => {
    const st = (a: number) => calcularLinhasLog(colunas, {}, [amostra([[10, a], [10, a], [10, a]])], lims)[0].ea_status;
    expect(st(6)).toBe(1);
    expect(st(5.5)).toBe(1);
    expect(st(5)).toBe(0);
  });

  it("proveta sem altura do floculado (h1 = 0) ou sem leitura: média e status nulos", () => {
    const [r] = calcularLinhasLog(colunas, {}, [amostra([[0, 6], [10, 6], [10, 6]])], lims);
    expect(r.ea_media).toBeNull();
    expect(r.ea_status).toBeNull();
    const [s] = calcularLinhasLog(colunas, {}, [{ amostra: "A2", h1_1: 10, h2_1: 6 }], lims);
    expect(s.ea_status).toBeNull();
  });

  it("limites: tipo novo, default da norma 55 %, lim_ea_min_pct só da FE06", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("equivalente_areia");
    expect(LIMITE_NORMATIVO_DEFAULTS.equivalente_areia).toEqual({ ea_min_pct: 55 });
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.equivalente_areia.safeParse({ ea_min_pct: 101 }).success).toBe(false);
    expect(limsDaFicha("FE06")).toEqual(["lim_ea_min_pct"]);
  });
});
