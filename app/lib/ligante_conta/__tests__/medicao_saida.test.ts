import { describe, expect, it } from "vitest";
import { ANULAR_MEDICAO_SCHEMA, ANULAR_SAIDA_SCHEMA, CALCULO_SCHEMA, DECIDIR_MEDICAO_SCHEMA, MEDICAO_SCHEMA, SAIDA_DIRETA_SCHEMA, type MovimentoVista } from "../schema";
import { descricaoMovimento, diaHora, mudouDepoisDoAjuste, textoT, textoTComSinal } from "../status";

const ID = "00000000-0000-4000-8000-000000000001";
const T1 = "00000000-0000-4000-8000-0000000000a1";
const T2 = "00000000-0000-4000-8000-0000000000a2";
const erros = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));

describe("CALCULO_SCHEMA: prévia da medição", () => {
  it("leva só volume e temperatura; tanque vazio não pede temperatura", () => {
    const tanques = [{ tanqueId: T1, volume: "40", temperatura: "160" }, { tanqueId: T2, volume: "0", temperatura: "" }];
    expect(CALCULO_SCHEMA.parse({ contaId: ID, medidoEm: "2026-12-10T07:30", tanques })).toEqual({
      contaId: ID, medidoEm: "2026-12-10T07:30:00-03:00", tanques: [{ tanqueId: T1, volume: 40, temperatura: 160 }, { tanqueId: T2, volume: 0, temperatura: null }],
    });
    expect(CALCULO_SCHEMA.safeParse({ contaId: ID, medidoEm: "2026-12-10T07:30", tanques: [{ ...tanques[0], temperatura: "" }] }).success).toBe(false);
  });
});

describe("MEDICAO_SCHEMA", () => {
  const base = {
    contaId: ID,
    medidoEm: "2026-12-10T07:30",
    tanques: [
      { tanqueId: T1, volume: "70,5", temperatura: "150", toneladas: "68,2" },
      { tanqueId: T2, volume: "0", temperatura: "", toneladas: "0" },
    ],
    total: "",
    observacao: "",
  };

  it("converte os números e aceita tanque vazio sem temperatura", () => {
    expect(MEDICAO_SCHEMA.parse(base)).toEqual({
      contaId: ID,
      medidoEm: "2026-12-10T07:30:00-03:00",
      tanques: [
        { tanqueId: T1, volume: 70.5, temperatura: 150, toneladas: 68.2 },
        { tanqueId: T2, volume: 0, temperatura: null, toneladas: 0 },
      ],
      total: null,
      observacao: null,
    });
  });

  it("tanque com volume pede temperatura; volume e toneladas zeram juntos", () => {
    const com = (t: Partial<(typeof base.tanques)[0]>) => erros(MEDICAO_SCHEMA.safeParse({ ...base, tanques: [{ ...base.tanques[0], ...t }] }));
    expect(com({ temperatura: "" })).toEqual({ "tanques.0.temperatura": "Informe a temperatura do tanque." });
    expect(com({ temperatura: "300" })).toHaveProperty(["tanques.0.temperatura"]);
    expect(com({ temperatura: "abc" })).toHaveProperty(["tanques.0.temperatura"]);
    expect(com({ toneladas: "0" })).toEqual({ "tanques.0.toneladas": "Há volume neste tanque: informe as toneladas." });
    expect(com({ volume: "0" })).toEqual({ "tanques.0.toneladas": "O volume é zero: as toneladas também devem ser zero." });
    expect(com({ volume: "-1" })).toHaveProperty(["tanques.0.volume"]);
    expect(com({ volume: "100000" })).toHaveProperty(["tanques.0.volume"]);
  });

  it("sem toneladas digitadas, quem calcula é o banco", () => {
    const { toneladas: _fora, ...tanque } = base.tanques[0];
    expect(MEDICAO_SCHEMA.parse({ ...base, tanques: [tanque] }).tanques[0].toneladas).toBeNull();
    expect(MEDICAO_SCHEMA.parse({ ...base, tanques: [{ ...tanque, toneladas: "" }] }).tanques[0].toneladas).toBeNull();
  });

  it("usina sem tanque cadastrado: vale só o total, que pode ser zero", () => {
    expect(MEDICAO_SCHEMA.parse({ ...base, tanques: [], total: "0" })).toMatchObject({ tanques: [], total: 0 });
    expect(erros(MEDICAO_SCHEMA.safeParse({ ...base, tanques: [], total: "" }))).toEqual({ total: "Informe o total medido, em toneladas." });
  });

  it("hora em branco ou no futuro é recusada", () => {
    expect(erros(MEDICAO_SCHEMA.safeParse({ ...base, medidoEm: "" }))).toEqual({ medidoEm: "Informe a data e a hora da medição." });
    expect(erros(MEDICAO_SCHEMA.safeParse({ ...base, medidoEm: "2099-01-01T10:00" }))).toHaveProperty("medidoEm");
  });
});

describe("saída direta", () => {
  const base = { contaId: ID, obraId: T1, toneladas: "3,5", saiuEm: "2026-12-10T07:30", observacao: " pintura " };

  it("obra, toneladas e hora são obrigatórias; observação é opcional", () => {
    expect(SAIDA_DIRETA_SCHEMA.parse(base)).toEqual({ contaId: ID, obraId: T1, toneladas: 3.5, saiuEm: "2026-12-10T07:30:00-03:00", observacao: "pintura" });
    expect(erros(SAIDA_DIRETA_SCHEMA.safeParse({ ...base, obraId: "", toneladas: "0", saiuEm: "" }))).toEqual({
      obraId: "Escolha a obra que recebeu.",
      toneladas: "Informe as toneladas que saíram, maior que zero.",
      saiuEm: "Informe a data e a hora da saída.",
    });
  });

  it("anular pede o motivo escrito", () => {
    expect(ANULAR_SAIDA_SCHEMA.parse({ saidaId: ID, motivo: " engano " })).toEqual({ saidaId: ID, motivo: "engano" });
    expect(ANULAR_SAIDA_SCHEMA.safeParse({ saidaId: ID, motivo: "" }).success).toBe(false);
  });
});

describe("decidir a diferença e anular a medição", () => {
  it("decisão e motivo são obrigatórios", () => {
    expect(DECIDIR_MEDICAO_SCHEMA.parse({ medicaoId: ID, decisao: "ajustar", diferencaT: -2.1, motivo: " perda " })).toEqual({ medicaoId: ID, decisao: "ajustar", diferencaT: -2.1, motivo: "perda" });
    expect(erros(DECIDIR_MEDICAO_SCHEMA.safeParse({ medicaoId: ID, decisao: "talvez", diferencaT: -2.1, motivo: " " }))).toEqual({
      decisao: "Escolha ajustar ou manter o saldo.",
      motivo: "Escreva o motivo da decisão.",
    });
    expect(ANULAR_MEDICAO_SCHEMA.parse({ medicaoId: ID, motivo: " régua errada " })).toEqual({ medicaoId: ID, motivo: "régua errada" });
    expect(ANULAR_MEDICAO_SCHEMA.safeParse({ medicaoId: ID, motivo: "" }).success).toBe(false);
  });
});

describe("texto das toneladas", () => {
  it("vírgula decimal e sinal de menos de verdade", () => {
    // O espaço antes da unidade não quebra: "96,2" e "t" ficam na mesma linha da tabela.
    expect(textoT(96.2)).toBe("96,2\u00a0t");
    expect(textoT(-2.1)).toBe("−2,1\u00a0t");
    expect(textoT(-0)).toBe("0\u00a0t");
    expect(textoTComSinal(30)).toBe("+30\u00a0t");
    expect(textoTComSinal(-41.6)).toBe("−41,6\u00a0t");
    expect(textoTComSinal(0)).toBe("0\u00a0t");
  });
});

describe("descricaoMovimento", () => {
  const m = (extra: Partial<MovimentoVista>): MovimentoVista => ({
    quando: "2026-12-10T10:30:00Z", tipo: "consumo", refId: "x", t: 0, saldoT: 0, obraId: null, obraNome: null, outraConcessao: false, loteCodigo: null, massaT: null, teorPct: null,
    laboratorio: null, laboratorioT: null, notaNumero: null, pedidoNumero: null, tanqueCodigo: null, medidoT: null, teoricoT: null, decisao: null, detalhe: null, ...extra,
  });

  it("o ajuste avisa quando os lançamentos de antes dele mudaram", () => {
    const ajuste = { tipo: "medicao", decisao: "ajustar", t: -2.1, medidoT: 108 } as const;
    expect(mudouDepoisDoAjuste(m({ ...ajuste, teoricoT: 109.1 }))).toBe(true);
    expect(mudouDepoisDoAjuste(m({ ...ajuste, teoricoT: 110.1 }))).toBe(false);
    // Arredondar cada parcela a 3 casas pode dar um milésimo de sobra: não é mudança.
    expect(mudouDepoisDoAjuste(m({ ...ajuste, teoricoT: 110.101 }))).toBe(false);
    expect(mudouDepoisDoAjuste(m({ ...ajuste, decisao: "manter", t: 0, teoricoT: 109.1 }))).toBe(false);
    expect(mudouDepoisDoAjuste(m({ ...ajuste, decisao: null, t: 0, teoricoT: 109.1 }))).toBe(false);
  });

  it("dia e hora curtos", () => {
    expect(diaHora("2026-12-16T10:00:00Z")).toBe("16/12, 7h");
    expect(diaHora("2026-12-16T10:05:00Z")).toBe("16/12, 7h05");
  });

  it.each([
    [{ tipo: "abertura" }, "Abertura por medição", null],
    [{ tipo: "chegada", notaNumero: "118", pedidoNumero: 12, tanqueCodigo: "T1" }, "Chegada, nota 118", "Pedido 12, tanque T1"],
    [{ tipo: "chegada", notaNumero: "118", pedidoNumero: 12 }, "Chegada, nota 118", "Pedido 12"],
    [{ tipo: "consumo", loteCodigo: "L-07", massaT: 800, teorPct: 5.2 }, "Lote L-07", "800\u00a0t de massa com 5,2% de ligante"],
    [{ tipo: "saida_direta", detalhe: "pintura de ligação" }, "Saída direta para a pista", "pintura de ligação"],
    [{ tipo: "medicao", decisao: "ajustar", detalhe: "evaporação" }, "Ajuste por medição", "evaporação"],
    [{ tipo: "medicao", decisao: "manter", detalhe: "erro de régua" }, "Medição mantida sem ajuste", "erro de régua"],
    [{ tipo: "medicao", decisao: "manter", medidoT: 108, teoricoT: 110.1, detalhe: "erro de régua" }, "Medição mantida sem ajuste", "Medido 108\u00a0t, teórico 110,1\u00a0t. erro de régua"],
    [{ tipo: "medicao", teoricoT: 110.1 }, "Medição do tanque", "Sem toneladas: faltou a densidade a 20 °C ou a medida ficou fora da tabela."],
    [{ tipo: "medicao", medidoT: 108, teoricoT: 110.1 }, "Medição do tanque", "Medido 108\u00a0t, teórico 110,1\u00a0t"],
  ] as [Partial<MovimentoVista>, string, string | null][])("%o", (extra, titulo, detalhe) => {
    expect(descricaoMovimento(m(extra))).toEqual({ titulo, detalhe });
  });
});
