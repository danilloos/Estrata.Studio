import { describe, it, expect } from "vitest";
import { FE38_TEXTURA } from "./FE38_textura";
import { calcularLinhasLog, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { Campo } from "./_types";
import {
  CAMPO_DIRECAO,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
} from "@/lib/limite_aceite/schema";
import { limsDaFicha } from "@/lib/limite_aceite/ficha_lims";
import { OVERRIDES_EXEMPLO } from "@/lib/limite_aceite/__tests__/_corporativo_exemplo";

/** T-252, política do cliente, asfalto 20: macrotextura (mancha de areia, HS) e microtextura (pêndulo, VDR). */
const campo = FE38_TEXTURA.resultado_bruto.find((c) => c.tipo === "table_log_rows") as Campo;
const colunas = campo.logRowsConfig!.colunas;
const limsExemplo ={ lim_tex_hs_min_mm: 0.6, lim_tex_hs_max_mm: 1.2, lim_tex_hs_abs_min_mm: 0.4, lim_tex_vrd_min: 47 };
const ctx = { volume_areia_mm3: 25000 };
const mancha = (d: number) => ({ ponto: "km 10", d1: d, d2: d, d3: d, d4: d });

describe("FE38 — textura do pavimento (T-252, asfalto 20)", () => {
  it("registrada no catálogo, família misturas_asfalticas, só linhas de registro", () => {
    expect(FICHA_CATALOG.FE38).toBe(FE38_TEXTURA);
    expect(getSpec("FE38")).toBe(FE38_TEXTURA);
    expect(FE38_TEXTURA.fe_code).toBe("FE38");
    expect(FE38_TEXTURA.familia).toBe("misturas_asfalticas");
    expect(FE38_TEXTURA.formulas).toEqual([]);
  });

  it("HS = 4V / (π D²), com D a média dos 4 diâmetros: D 200 mm, V 25 000 mm³ → 0,796 mm", () => {
    const [r] = calcularLinhasLog(colunas, ctx, [{ ...mancha(200), d2: 190, d3: 210 }], limsExemplo);
    expect(r.d_medio).toBe(200);
    expect(r.hs_mm as number).toBeCloseTo((4 * 25000) / (Math.PI * 200 * 200), 6);
  });

  it("faixa 0,6 a 1,2 mm: 0,80 passa; 1,41 e 0,51 reprovam; 0,60 passa no limite", () => {
    const st = (d: number) => calcularLinhasLog(colunas, ctx, [mancha(d)], limsExemplo)[0].hs_status;
    expect(st(200)).toBe(1); // 0,796
    expect(st(150)).toBe(0); // 1,415 > 1,2
    expect(st(250)).toBe(0); // 0,509 < 0,6
    expect(st(230)).toBe(1); // 0,602 → 0,60
  });

  it("piso absoluto 0,4 mm: 0,51 passa; 0,35 reprova", () => {
    const abs = (d: number) => calcularLinhasLog(colunas, ctx, [mancha(d)], limsExemplo)[0].hs_abs_status;
    expect(abs(250)).toBe(1); // 0,509
    expect(abs(300)).toBe(0); // 0,354
  });

  it("VDR = média das 5 leituras do pêndulo; ≥ 47 passa, abaixo reprova", () => {
    const vrd = (l: number[]) => {
      const [r] = calcularLinhasLog(colunas, ctx, [{ ponto: "km 10", p1: l[0], p2: l[1], p3: l[2], p4: l[3], p5: l[4] }], limsExemplo);
      return r;
    };
    expect(vrd([50, 52, 48, 51, 49]).vrd_medio).toBe(50);
    expect(vrd([50, 52, 48, 51, 49]).vrd_status).toBe(1);
    expect(vrd([47, 47, 47, 47, 47]).vrd_status).toBe(1);
    expect(vrd([46, 46, 46, 46, 46]).vrd_status).toBe(0);
  });

  it("linha só com mancha ou só com pêndulo: o outro bloco fica nulo, nunca reprovado", () => {
    const [m] = calcularLinhasLog(colunas, ctx, [mancha(200)], limsExemplo);
    expect(m.vrd_medio).toBeNull();
    expect(m.vrd_status).toBeNull();
    const [p] = calcularLinhasLog(colunas, ctx, [{ p1: 50, p2: 50, p3: 50, p4: 50, p5: 50 }], limsExemplo);
    expect(p.hs_mm).toBeNull();
    expect(p.hs_status).toBeNull();
    expect(p.hs_abs_status).toBeNull();
  });

  it("diâmetro zero: HS nulo (não infinito)", () => {
    const [r] = calcularLinhasLog(colunas, ctx, [mancha(0)], limsExemplo);
    expect(r.hs_mm).toBeNull();
  });

  it("sem o volume da ficha, HS e status ficam nulos", () => {
    const [r] = calcularLinhasLog(colunas, {}, [mancha(200)], limsExemplo);
    expect(r.hs_mm).toBeNull();
    expect(r.hs_status).toBeNull();
  });
});

describe("T-252 — limites de textura (textura_pista)", () => {
  it("tipo novo; defaults: só o VDR ≥ 47 vem da norma, HS fica sem limite (definido em projeto)", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("textura_pista");
    expect(LIMITE_NORMATIVO_DEFAULTS.textura_pista).toEqual({
      hs_min_mm: 0,
      hs_max_mm: 100,
      hs_abs_min_mm: 0,
      vrd_min: 47,
    });
    expect(CAMPO_DIRECAO.textura_pista).toEqual({
      hs_min_mm: "min",
      hs_max_mm: "max",
      hs_abs_min_mm: "min",
      vrd_min: "min",
    });
  });

  it("schema aceita 0,6–1,2 e recusa mínimo acima do máximo", () => {
    const s = LIMITE_VALORES_SCHEMA_BY_TIPO.textura_pista;
    expect(s.safeParse({ hs_min_mm: 0.6, hs_max_mm: 1.2, hs_abs_min_mm: 0.4, vrd_min: 47 }).success).toBe(true);
    expect(s.safeParse({ hs_min_mm: 1.3, hs_max_mm: 1.2, hs_abs_min_mm: 0.4, vrd_min: 47 }).success).toBe(false);
    expect(s.safeParse({ hs_min_mm: 0.6, hs_max_mm: 1.2, hs_abs_min_mm: 0.4, vrd_min: 120 }).success).toBe(false);
  });

  it("lim_tex_* só da FE38, em campo", () => {
    expect([...limsDaFicha("FE38")].sort()).toEqual(
      ["lim_tex_hs_abs_min_mm", "lim_tex_hs_max_mm", "lim_tex_hs_min_mm", "lim_tex_vrd_min"]
    );
    const ps = LIMITE_PARAMETROS.filter((p) => p.tipo === "textura_pista");
    expect(ps).toHaveLength(4);
    expect(ps.every((p) => p.fe_code === "FE38" && p.ambito === "campo")).toBe(true);
  });

  it("corporativo de exemplo: HS 0,6 a 1,2 e piso 0,4 (o VDR 47 já é o da norma)", () => {
    const o = OVERRIDES_EXEMPLO.find((x) => x.tipo === "textura_pista");
    expect(o?.item).toBe("EX-20");
    expect(o?.valores).toEqual({ hs_min_mm: 0.6, hs_max_mm: 1.2, hs_abs_min_mm: 0.4 });
  });
});
