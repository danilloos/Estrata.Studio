/**
 * Servidor: o bloqueio vale para todo campo digitável (atributo, resultado bruto,
 * coluna de registro, célula de tabela); o aviso não impede gravar; valor antigo
 * ruim que o usuário não mexeu não impede salvar a edição.
 */
import { describe, it, expect } from "vitest";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { validarFaixasFicha } from "../validar_faixas";

const spec = (fe: string) => getSpec(fe)!;
const corpo = (
  atributos: Record<string, unknown> = {},
  resultadoBruto: Record<string, unknown> = {}
) => ({ atributos, resultadoBruto });

const furo = (o: Record<string, unknown>) => ({ furos: [o] });

describe("validarFaixasFicha — bloqueio em todo campo digitável", () => {
  it("atributo: massa de areia no funil (FE04) recusa 1e+23 e -5", () => {
    for (const v of [1e23, -5]) {
      const r = validarFaixasFicha(spec("FE04"), corpo({ massa_areia_funil_g: v }));
      expect(r.erros, String(v)).toHaveLength(1);
      expect(r.erros[0].mensagem).toBe("Valor impossível para massa: aceito de 0 a 100.000 g");
      expect(r.erros[0].rotulo).toContain("Massa de areia no funil");
    }
  });

  it("coluna de tabela de registros: frasco + areia (FE04) recusa 1e+23 e -5", () => {
    for (const v of [1e23, -5]) {
      const r = validarFaixasFicha(spec("FE04"), corpo({}, furo({ frasco_antes_g: v })));
      expect(r.erros, String(v)).toHaveLength(1);
      expect(r.erros[0].posicao).toContain("furos[0].frasco_antes_g");
    }
  });

  it("coluna de registros chegando como texto também é conferida", () => {
    const r = validarFaixasFicha(spec("FE04"), corpo({}, furo({ frasco_antes_g: "1e+23" })));
    expect(r.erros).toHaveLength(1);
  });

  it("célula de tabela de réplicas: determinação A do Rice (FE34) recusa 1e+23 e -5", () => {
    for (const v of [1e23, -5]) {
      const bruto = { determinacoes: { values: { det1: { A: v } } } };
      const r = validarFaixasFicha(spec("FE34"), corpo({}, bruto));
      expect(r.erros, String(v)).toHaveLength(1);
      expect(r.erros[0].posicao).toContain("det1");
    }
  });

  it("célula de peneira (FE20) recusa 100,5 % e -1 %", () => {
    for (const v of [100.5, -1]) {
      const bruto = { gr_tabela: { retida_acumulada: { "1": v } } };
      const r = validarFaixasFicha(spec("FE20"), corpo({}, bruto));
      expect(r.erros, String(v)).toHaveLength(1);
    }
  });

  it("campo de topo: Infinity (corpo JSON 1e999) é recusado", () => {
    const r = validarFaixasFicha(spec("FE22"), corpo({}, { cp_massa_ar: Number.POSITIVE_INFINITY }));
    expect(r.erros).toHaveLength(1);
  });

  it("texto que não é número em campo numérico é recusado", () => {
    const r = validarFaixasFicha(spec("FE04"), corpo({}, furo({ frasco_antes_g: "abc" })));
    expect(r.erros).toHaveLength(1);
  });

  it("valores usuais não geram erro nem aviso; vazio é ignorado", () => {
    const r = validarFaixasFicha(
      spec("FE04"),
      corpo({ massa_areia_funil_g: 1500 }, furo({ frasco_antes_g: 6000, frasco_depois_g: null, solo_umido_g: "" }))
    );
    expect(r).toEqual({ erros: [], avisos: [], herdados: [] });
  });
});

describe("validarFaixasFicha — aviso grava", () => {
  it("CP de 72 mm de altura (FE19) não gera erro, só aviso", () => {
    const r = validarFaixasFicha(spec("FE19"), corpo({}, { altura_cp_1: 72 }));
    expect(r.erros).toEqual([]);
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0].mensagem).toBe("Fora do usual (50 a 70 mm). Confira antes de salvar.");
  });

  it("umidade de 45 % no testemunho (FE22) avisa e grava", () => {
    const r = validarFaixasFicha(spec("FE22"), corpo({}, { umidade_material_pct: 45 }));
    expect(r.erros).toEqual([]);
    expect(r.avisos).toHaveLength(1);
  });
});

describe("validarFaixasFicha — ficha já salva", () => {
  const antigo = corpo({}, furo({ frasco_antes_g: -5, frasco_depois_g: 100 }));

  it("valor ruim que o usuário não alterou não impede salvar outros campos", () => {
    const novo = corpo({ massa_areia_funil_g: 1500 }, furo({ frasco_antes_g: -5, frasco_depois_g: 120 }));
    const r = validarFaixasFicha(spec("FE04"), novo, antigo);
    expect(r.erros).toEqual([]);
    expect(r.herdados).toHaveLength(1);
    expect(r.herdados[0].posicao).toContain("frasco_antes_g");
  });

  it("o mesmo valor ruim, se o usuário o alterou para outro valor ruim, é recusado", () => {
    const novo = corpo({}, furo({ frasco_antes_g: -7, frasco_depois_g: 100 }));
    const r = validarFaixasFicha(spec("FE04"), novo, antigo);
    expect(r.erros).toHaveLength(1);
    expect(r.herdados).toEqual([]);
  });

  it("o campo ruim intocado em atributo, em registro e em célula também passa", () => {
    const a = corpo({ massa_areia_funil_g: 1e23, umidade_otima_ref: -3 }, furo({ umidade_pct: -1 }));
    const r = validarFaixasFicha(spec("FE04"), a, a);
    expect(r.erros).toEqual([]);
    expect(r.herdados).toHaveLength(3);
    const cel = corpo({}, { determinacoes: { values: { det1: { A: -9 } } } });
    const r2 = validarFaixasFicha(spec("FE34"), cel, cel);
    expect(r2.erros).toEqual([]);
    expect(r2.herdados).toHaveLength(1);
  });

  it("sem ficha anterior (ficha nova) tudo é conferido", () => {
    const r = validarFaixasFicha(spec("FE04"), antigo, null);
    expect(r.erros).toHaveLength(1);
  });

  it("valor novo na mesma posição onde antes não havia nada é conferido", () => {
    const r = validarFaixasFicha(spec("FE04"), corpo({}, furo({ frasco_antes_g: -5 })), corpo({}, furo({})));
    expect(r.erros).toHaveLength(1);
  });
});

describe("decisões do dono — segunda rodada", () => {
  it("decisão do dono: teor de cimento nunca passa de 100 % (bloqueia acima)", () => {
    const ok = validarFaixasFicha(spec("FE07"), corpo({ teor_cimento_estabilizado_pct: 100 }));
    expect(ok.erros).toEqual([]);
    const ruim = validarFaixasFicha(spec("FE07"), corpo({ teor_cimento_estabilizado_pct: 100.5 }));
    expect(ruim.erros).toHaveLength(1);
    expect(ruim.erros[0].mensagem).toBe("Valor impossível para porcentagem: aceito de 0 a 100 %");
  });

  it("decisão do dono: umidade bloqueia só negativo; 130 % grava com aviso", () => {
    const alta = validarFaixasFicha(spec("FE04"), corpo({ umidade_otima_ref: 130 }));
    expect(alta.erros).toEqual([]);
    expect(alta.avisos).toHaveLength(1);
    const neg = validarFaixasFicha(spec("FE04"), corpo({ umidade_otima_ref: -1 }));
    expect(neg.erros).toHaveLength(1);
  });

  it("teto de digitação 10x continua valendo fora do corpo de prova: largura de viga (FE08)", () => {
    const viga = (v: number) => ({ tf_tabela: { values: { cp1: { largura_mm: v } } } });
    const r = validarFaixasFicha(spec("FE08"), corpo({}, viga(1000)));
    expect(r.erros).toEqual([]);
    expect(r.avisos).toHaveLength(1);
    expect(validarFaixasFicha(spec("FE08"), corpo({}, viga(4001))).erros).toHaveLength(1);
  });

  it("valor bem acima do usual, mas abaixo do teto do corpo de prova (diâmetro 250 mm), grava com aviso", () => {
    const r = validarFaixasFicha(spec("FE19"), corpo({}, { diametro_cp: 250 }));
    expect(r.erros).toEqual([]);
    expect(r.avisos).toHaveLength(1);
  });
});

describe("terceira rodada — teto próprio do corpo de prova cilíndrico", () => {
  const dia = (v: number) => validarFaixasFicha(spec("FE19"), corpo({}, { diametro_cp: v }));
  const alt = (v: number) => validarFaixasFicha(spec("FE19"), corpo({}, { altura_cp_1: v }));

  it("diâmetro: 1000 mm e 301 mm recusados; 300 mm grava", () => {
    for (const v of [1000, 301]) {
      const r = dia(v);
      expect(r.erros, String(v)).toHaveLength(1);
      expect(r.erros[0].mensagem).toBe("Valor impossível para diâmetro de corpo de prova: aceito de 0 a 300 mm");
    }
    expect(dia(300).erros).toEqual([]);
  });

  it("altura: 401 mm recusado; 400 mm grava", () => {
    expect(alt(401).erros).toHaveLength(1);
    expect(alt(401).erros[0].mensagem).toBe("Valor impossível para altura de corpo de prova: aceito de 0 a 400 mm");
    expect(alt(400).erros).toEqual([]);
  });

  it("diâmetro de 105 mm grava com aviso (usual 98 a 102 mm)", () => {
    const r = dia(105);
    expect(r.erros).toEqual([]);
    expect(r.avisos).toHaveLength(1);
  });

  it("os outros campos de diâmetro e altura de corpo de prova cilíndrico têm o mesmo teto", () => {
    const e = (fe: string, bruto: Record<string, unknown>) => validarFaixasFicha(spec(fe), corpo({}, bruto)).erros.length;
    expect(e("FE02", { exp_altura_cp: 401 })).toBe(1);
    expect(e("FE02", { exp_altura_cp: 400 })).toBe(0);
    const marshall = (v: number) => ({ ms_cp_tabela: { values: { cp1: { espessura_mm: v } } } });
    expect(e("FE20", marshall(401))).toBe(1);
    expect(e("FE20", marshall(400))).toBe(0);
    const conc = (campo: string, v: number) => ({ fc_tabela: { values: { cp1: { [campo]: v } } } });
    expect(e("FE07", conc("diametro_cm", 30.1))).toBe(1);
    expect(e("FE07", conc("diametro_cm", 30))).toBe(0);
    expect(e("FE07", conc("altura_cm", 40.1))).toBe(1);
    expect(e("FE07", conc("altura_cm", 40))).toBe(0);
  });

  it("viga, testemunho e camada não são afetados (seguem 10x)", () => {
    const e = (fe: string, bruto: Record<string, unknown>) => validarFaixasFicha(spec(fe), corpo({}, bruto)).erros.length;
    expect(e("FE08", { tf_tabela: { values: { cp1: { altura_mm: 1000 } } } })).toBe(0);
    expect(e("FE22", { espessura_cp_cm: 450 })).toBe(0);
    expect(e("FE22", { altura_camada: 450 })).toBe(0);
  });

  it("ficha antiga com diâmetro acima do teto, intocado, continua salvando outros campos", () => {
    const antigo = corpo({}, { diametro_cp: 400, altura_cp_1: 60 });
    const novo = corpo({}, { diametro_cp: 400, altura_cp_1: 62 });
    const r = validarFaixasFicha(spec("FE19"), novo, antigo);
    expect(r.erros).toEqual([]);
    expect(r.herdados).toHaveLength(1);
  });
});
