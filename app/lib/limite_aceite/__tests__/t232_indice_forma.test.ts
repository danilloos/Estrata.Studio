import { describe, it, expect } from "vitest";
import {
  CAMPO_DIRECAO,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_TIPO_LABEL,
  LIMITE_TIPO_NORMA,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
} from "../schema";
import { limsDaFicha } from "../ficha_lims";

/** T-232 FE12: índice de forma com paquímetro (DNIT 425/2020-ME); limite ≤ 2,0 da DNIT 031/2024-ES. */
describe("T-232 — limite do índice de forma (indice_forma)", () => {
  it("é o 30º tipo, com rótulo e norma (DNIT 425 e 031)", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("indice_forma");
    expect(LIMITE_TIPOS).toHaveLength(30);
    expect(LIMITE_TIPO_LABEL.indice_forma).toMatch(/FE12.*forma/i);
    expect(LIMITE_TIPO_NORMA.indice_forma).toMatch(/DNIT 425\/2020-ME/);
    expect(LIMITE_TIPO_NORMA.indice_forma).toMatch(/DNIT 031\/2024-ES/);
  });

  it("default da norma: I ≤ 2,0; direção máximo", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.indice_forma).toEqual({ forma_max: 2 });
    expect(CAMPO_DIRECAO.indice_forma).toEqual({ forma_max: "max" });
  });

  it("schema aceita 2,0 e recusa zero, negativo e valor absurdo", () => {
    const s = LIMITE_VALORES_SCHEMA_BY_TIPO.indice_forma;
    expect(s.safeParse({ forma_max: 2 }).success).toBe(true);
    expect(s.safeParse({ forma_max: 1.5 }).success).toBe(true);
    expect(s.safeParse({ forma_max: 0 }).success).toBe(false);
    expect(s.safeParse({ forma_max: -1 }).success).toBe(false);
    expect(s.safeParse({ forma_max: 11 }).success).toBe(false);
  });

  it("parâmetro da FE12, em laboratório, lim_forma_max", () => {
    const p = LIMITE_PARAMETROS.find((x) => x.tipo === "indice_forma" && x.campo === "forma_max");
    expect(p?.lim).toBe("lim_forma_max");
    expect(p?.fe_code).toBe("FE12");
    expect(p?.ambito).toBe("laboratorio");
    expect(limsDaFicha("FE12")).toEqual(["lim_forma_max"]);
  });
});
