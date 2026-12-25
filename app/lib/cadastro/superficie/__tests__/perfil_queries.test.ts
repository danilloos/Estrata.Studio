import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => {
  const cadeia: Record<string, ReturnType<typeof vi.fn>> & { resultado: { data: unknown; error: unknown } } = {
    resultado: { data: [], error: null },
  } as never;
  for (const nome of ["select", "eq", "is", "order", "limit"]) cadeia[nome] = vi.fn(() => cadeia);
  (cadeia as unknown as { then: unknown }).then = (ok: (v: unknown) => unknown) => Promise.resolve(cadeia.resultado).then(ok);
  return { rpc: vi.fn(), from: vi.fn(() => cadeia), cadeia };
});
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc, from: m.from }) }));

import { perfilNoEixo, superficiePrimitivaVigente, terrenoDaSuperficie } from "../queries";

const S = "11111111-1111-1111-1111-111111111111";
const E = "22222222-2222-2222-2222-222222222222";
const P = "33333333-3333-3333-3333-333333333333";

beforeEach(() => {
  m.rpc.mockReset();
  m.from.mockClear();
  for (const nome of ["select", "eq", "is", "order", "limit"]) m.cadeia[nome].mockClear();
  m.cadeia.resultado = { data: [], error: null };
});

describe("perfilNoEixo", () => {
  it("chama a função em lote com o passo e o raio e devolve as amostras em camelCase, nulas onde não há medida", async () => {
    m.rpc.mockResolvedValue({
      data: [
        { km: 20, cota_m: 100.5, norte_m: 7000000, leste_m: 500050, dt_levantamento: "2026-01-10" },
        { km: 20.02, cota_m: null, norte_m: 7000020, leste_m: 500050, dt_levantamento: null },
      ],
      error: null,
    });
    const r = await perfilNoEixo({ superficieId: S, eixoId: E, kmIni: 20, kmFim: 20.02 });
    expect(m.rpc).toHaveBeenCalledWith("superficie_perfil_no_eixo", { p_superficie: S, p_eixo: E, p_km_ini: 20, p_km_fim: 20.02, p_passo_m: 20, p_raio_m: 5 });
    expect(r).toEqual({
      ok: true,
      amostras: [
        { km: 20, cota: 100.5, dtLevantamento: "2026-01-10" },
        { km: 20.02, cota: null, dtLevantamento: null },
      ],
    });
  });

  it("valores do banco que chegam como texto (numeric) viram número", async () => {
    m.rpc.mockResolvedValue({ data: [{ km: "20.000", cota_m: "100.5000", norte_m: "1", leste_m: "2", dt_levantamento: null }], error: null });
    const r = await perfilNoEixo({ superficieId: S, eixoId: E, kmIni: 20, kmFim: 20 });
    expect(r).toEqual({ ok: true, amostras: [{ km: 20, cota: 100.5, dtLevantamento: null }] });
  });

  it("recusa parâmetro inválido antes de chamar o banco", async () => {
    expect(await perfilNoEixo({ superficieId: "x", eixoId: E, kmIni: 1, kmFim: 2 })).toEqual({ ok: false, motivo: "parametro_invalido" });
    expect(await perfilNoEixo({ superficieId: S, eixoId: E, kmIni: Number.NaN, kmFim: 2 })).toEqual({ ok: false, motivo: "parametro_invalido" });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["42501", "sem_acesso"],
    ["22023", "parametro_invalido"],
    ["54000", "grande_demais"],
    ["42883", "funcao_inexistente"],
    ["XX000", "outro"],
  ])("erro %s do banco vira o motivo %s (por SQLSTATE)", async (code, motivo) => {
    m.rpc.mockResolvedValue({ data: null, error: { code, message: "qualquer texto" } });
    expect(await perfilNoEixo({ superficieId: S, eixoId: E, kmIni: 1, kmFim: 2 })).toEqual({ ok: false, motivo });
  });
});

describe("superficiePrimitivaVigente", () => {
  it("lê só a superfície publicada, do tipo primitivo, não anulada, da concessão, a mais recente", async () => {
    m.cadeia.resultado = { data: [{ id: S, nome: "Terreno", versao: 2, dt_levantamento: "2026-01-10", publicada_em: "2026-02-01T10:00:00Z" }], error: null };
    const r = await superficiePrimitivaVigente(P);
    expect(m.from).toHaveBeenCalledWith("superficie");
    expect(m.cadeia.eq).toHaveBeenCalledWith("projeto_id", P);
    expect(m.cadeia.eq).toHaveBeenCalledWith("tipo", "primitivo");
    expect(m.cadeia.eq).toHaveBeenCalledWith("estado", "publicada");
    expect(m.cadeia.is).toHaveBeenCalledWith("anulada_em", null);
    expect(m.cadeia.order).toHaveBeenCalledWith("publicada_em", { ascending: false });
    expect(m.cadeia.limit).toHaveBeenCalledWith(1);
    expect(r).toEqual({ ok: true, superficie: { id: S, nome: "Terreno", versao: 2, dtLevantamento: "2026-01-10" } });
  });

  it("sem superfície publicada: ok com superficie nula (o perfil segue com o terreno antigo)", async () => {
    expect(await superficiePrimitivaVigente(P)).toEqual({ ok: true, superficie: null });
  });

  it("erro de leitura é falha, não 'sem superfície'", async () => {
    m.cadeia.resultado = { data: null, error: { code: "XX000", message: "x" } };
    expect(await superficiePrimitivaVigente(P)).toEqual({ ok: false });
  });
});

describe("terrenoDaSuperficie", () => {
  const linha = { id: S, nome: "Terreno", versao: 1, dt_levantamento: null, publicada_em: "2026-02-01T10:00:00Z" };

  it("sem superfície publicada: 'sem_superficie' (terreno antigo, sem aviso), sem chamar a função em lote", async () => {
    expect(await terrenoDaSuperficie(P, E, 20, 20.1)).toEqual({ estado: "sem_superficie" });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("com superfície: devolve as amostras; sem data na superfície e com arquivos de datas diferentes, a data fica nula (nunca a 'mais recente')", async () => {
    m.cadeia.resultado = { data: [linha], error: null };
    m.rpc.mockResolvedValue({
      data: [
        { km: 20, cota_m: 100, norte_m: 1, leste_m: 2, dt_levantamento: "2026-01-10" },
        { km: 20.02, cota_m: 101, norte_m: 1, leste_m: 2, dt_levantamento: "2026-03-05" },
        { km: 20.04, cota_m: null, norte_m: 1, leste_m: 2, dt_levantamento: null },
      ],
      error: null,
    });
    const r = await terrenoDaSuperficie(P, E, 20, 20.04);
    expect(r).toEqual({
      estado: "lida",
      superficie: { nome: "Terreno", dtLevantamento: null },
      amostras: [{ km: 20, cota: 100 }, { km: 20.02, cota: 101 }, { km: 20.04, cota: null }],
    });
  });

  it("sem data na superfície, mas todos os arquivos que deram cota têm a mesma data: usa essa data", async () => {
    m.cadeia.resultado = { data: [linha], error: null };
    m.rpc.mockResolvedValue({
      data: [
        { km: 20, cota_m: 100, norte_m: 1, leste_m: 2, dt_levantamento: "2026-01-10" },
        { km: 20.02, cota_m: 101, norte_m: 1, leste_m: 2, dt_levantamento: "2026-01-10" },
        { km: 20.04, cota_m: null, norte_m: 1, leste_m: 2, dt_levantamento: null },
      ],
      error: null,
    });
    const r = await terrenoDaSuperficie(P, E, 20, 20.04);
    expect(r.estado === "lida" && r.superficie.dtLevantamento).toBe("2026-01-10");
  });

  it("sem data na superfície e algum arquivo que deu cota sem data: a data fica nula", async () => {
    m.cadeia.resultado = { data: [linha], error: null };
    m.rpc.mockResolvedValue({
      data: [
        { km: 20, cota_m: 100, norte_m: 1, leste_m: 2, dt_levantamento: "2026-01-10" },
        { km: 20.02, cota_m: 101, norte_m: 1, leste_m: 2, dt_levantamento: null },
      ],
      error: null,
    });
    const r = await terrenoDaSuperficie(P, E, 20, 20.02);
    expect(r.estado === "lida" && r.superficie.dtLevantamento).toBeNull();
  });

  it("a data da própria superfície vale sobre a dos arquivos", async () => {
    m.cadeia.resultado = { data: [{ ...linha, dt_levantamento: "2025-12-01" }], error: null };
    m.rpc.mockResolvedValue({ data: [{ km: 20, cota_m: 100, norte_m: 1, leste_m: 2, dt_levantamento: "2026-03-05" }], error: null });
    const r = await terrenoDaSuperficie(P, E, 20, 20);
    expect(r.estado === "lida" && r.superficie.dtLevantamento).toBe("2025-12-01");
  });

  it("falha da função em lote (ou da leitura da superfície): 'indisponivel', o perfil abre com o terreno antigo e avisa", async () => {
    m.cadeia.resultado = { data: [linha], error: null };
    m.rpc.mockResolvedValue({ data: null, error: { code: "54000", message: "x" } });
    expect(await terrenoDaSuperficie(P, E, 20, 20.04)).toEqual({ estado: "indisponivel" });
    m.cadeia.resultado = { data: null, error: { code: "XX000", message: "x" } };
    expect(await terrenoDaSuperficie(P, E, 20, 20.04)).toEqual({ estado: "indisponivel" });
  });

  it("pede o intervalo de km pedido (de, ate) ao banco, no passo de 20 m", async () => {
    m.cadeia.resultado = { data: [linha], error: null };
    m.rpc.mockResolvedValue({ data: [], error: null });
    await terrenoDaSuperficie(P, E, 20, 30);
    expect(m.rpc).toHaveBeenCalledWith("superficie_perfil_no_eixo", { p_superficie: S, p_eixo: E, p_km_ini: 20, p_km_fim: 30, p_passo_m: 20, p_raio_m: 5 });
  });
});
