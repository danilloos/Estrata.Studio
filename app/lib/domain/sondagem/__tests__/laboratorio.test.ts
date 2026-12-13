import { describe, it, expect } from "vitest";
import { ensaiosDaAmostra, indiceDcp } from "../laboratorio";

// T-195 — aba LAB vira ensaios comuns ligados à camada (SPECS §Sondagens §3.7, §11).

describe("ensaiosDaAmostra", () => {
  it("só emite os grupos que têm o valor principal", () => {
    expect(ensaiosDaAmostra({ amostra_codigo: "A", isc_pct: 96 }).map((e) => e.tipo)).toEqual(["compactacao_isc_cbr"]);
    expect(ensaiosDaAmostra({ amostra_codigo: "A" })).toEqual([]);
  });

  it("linha completa → granulometria, limites, compactação/ISC e densidade in situ", () => {
    const e = ensaiosDaAmostra({
      amostra_codigo: "A", p_2pol: 100, p_n10: 66, p_n200: 15, ll_pct: "NL", ip_pct: "NP", ig: 0, hrb: "A-2-4",
      energia: "modificada", dens_max_g_cm3: 2.24, umid_otima_pct: 4.8, isc_pct: 96, expansao_pct: 0,
      dens_in_situ_g_cm3: 2.222, umid_in_situ_pct: 4.1, gc_pct: 99.2,
    });
    expect(e.map((x) => x.tipo)).toEqual(["granulometria", "limites_atterberg", "compactacao_isc_cbr", "densidade_in_situ"]);
    expect(e.every((x) => x.familia === "solos_agregados" && x.etapa === "laboratorio")).toBe(true);
    const [gran, lim, isc, dens] = e;
    expect(gran.resultado).toEqual({ valor: 15, unidade: "% passante #200", metadata: { peneiras: { "2\"": 100, "#10": 66, "#200": 15 } } });
    expect(lim.resultado).toEqual({ valor: "NP", unidade: "% (IP)", metadata: { ll_pct: "NL", ig: 0, hrb: "A-2-4" } });
    expect(isc.resultado).toEqual({
      valor: 96, unidade: "%",
      metadata: { energia: "modificada", dens_max_g_cm3: 2.24, umid_otima_pct: 4.8, expansao_pct: 0 },
    });
    expect(dens.resultado).toEqual({ valor: 99.2, unidade: "% (GC)", metadata: { dens_in_situ_g_cm3: 2.222, umid_in_situ_pct: 4.1 } });
  });

  it("densidade in situ sem GC → valor é a densidade", () => {
    const [d] = ensaiosDaAmostra({ amostra_codigo: "A", dens_in_situ_g_cm3: 2.1 });
    expect(d.resultado).toMatchObject({ valor: 2.1, unidade: "g/cm³" });
  });

  it("só LL (IP vazio) ainda gera limites, com valor do LL", () => {
    const [l] = ensaiosDaAmostra({ amostra_codigo: "A", ll_pct: 28.1 });
    expect(l).toMatchObject({ tipo: "limites_atterberg", resultado: { valor: 28.1, unidade: "% (LL)" } });
  });
});

describe("indiceDcp", () => {
  it("DN (mm/golpe) por intervalo entre leituras consecutivas", () => {
    expect(indiceDcp([{ prof_mm: 0, golpes: 1 }, { prof_mm: 50, golpes: 5 }, { prof_mm: 80, golpes: 10 }])).toEqual([
      { de_mm: 0, ate_mm: 50, golpes: 5, dn_mm_golpe: 10 },
      { de_mm: 50, ate_mm: 80, golpes: 10, dn_mm_golpe: 3 },
    ]);
  });
  it("ordena por profundidade e ignora a leitura zero como intervalo", () => {
    expect(indiceDcp([{ prof_mm: 30, golpes: 3 }, { prof_mm: 0, golpes: 1 }])).toEqual([
      { de_mm: 0, ate_mm: 30, golpes: 3, dn_mm_golpe: 10 },
    ]);
  });
});
