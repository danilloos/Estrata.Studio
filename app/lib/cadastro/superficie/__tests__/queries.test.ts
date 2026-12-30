import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc }) }));

import { cotaNoPonto, secaoNoKm } from "../queries";

const S = "11111111-1111-1111-1111-111111111111";
const E = "22222222-2222-2222-2222-222222222222";

beforeEach(() => m.rpc.mockReset());

describe("cotaNoPonto", () => {
  it("chama a função com os parâmetros e devolve a medida em camelCase", async () => {
    m.rpc.mockResolvedValue({
      data: [{
        achou: true, cota_m: 100.5, norte_m: 7000025, leste_m: 500025, distancia_m: 1.2345, n_no_lugar: 3, cota_min_m: 100.5, cota_max_m: 101,
        arquivo_id: "a1", datum_vertical: "Altitude de teste", dt_levantamento: "2026-01-10", versao: 1,
      }],
      error: null,
    });
    const r = await cotaNoPonto(S, 7000025.1, 500025.2, 3);
    expect(m.rpc).toHaveBeenCalledWith("superficie_cota_no_ponto", { p_superficie: S, p_norte: 7000025.1, p_leste: 500025.2, p_raio_m: 3 });
    expect(r).toEqual({
      ok: true,
      cota: { achou: true, cotaM: 100.5, norteM: 7000025, lesteM: 500025, distanciaM: 1.2345, nNoLugar: 3, cotaMinM: 100.5, cotaMaxM: 101, arquivoId: "a1", datumVertical: "Altitude de teste", dtLevantamento: "2026-01-10", versao: 1 },
    });
  });

  it("sem raio informado não manda p_raio_m (vale o padrão de 5 m do banco)", async () => {
    m.rpc.mockResolvedValue({ data: [{ achou: false, cota_m: null, norte_m: null, leste_m: null, distancia_m: null, n_no_lugar: null, cota_min_m: null, cota_max_m: null, arquivo_id: null, datum_vertical: "d", dt_levantamento: null, versao: 2 }], error: null });
    const r = await cotaNoPonto(S, 1, 2);
    expect(m.rpc).toHaveBeenCalledWith("superficie_cota_no_ponto", { p_superficie: S, p_norte: 1, p_leste: 2 });
    expect(r).toMatchObject({ ok: true, cota: { achou: false, cotaM: null, nNoLugar: null, versao: 2 } });
  });

  it.each([
    ["42501", "sem_acesso"],
    ["22023", "parametro_invalido"],
    ["42883", "funcao_inexistente"],
    ["XX000", "outro"],
  ])("erro %s do banco vira o motivo %s (por SQLSTATE, não pelo texto)", async (code, motivo) => {
    m.rpc.mockResolvedValue({ data: null, error: { code, message: "texto qualquer" } });
    expect(await cotaNoPonto(S, 1, 2)).toEqual({ ok: false, motivo });
  });

  it("resposta sem linha é falha, não achou = falso", async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    expect(await cotaNoPonto(S, 1, 2)).toEqual({ ok: false, motivo: "outro" });
  });
});

describe("secaoNoKm", () => {
  it("chama a função e devolve os pontos na ordem recebida", async () => {
    m.rpc.mockResolvedValue({
      data: [
        { distancia_eixo_m: -10, afastamento_m: 0.5, cota_m: 100, norte_m: 7000040, leste_m: 500040, arquivo_id: "a1" },
        { distancia_eixo_m: 5, afastamento_m: 0, cota_m: 101, norte_m: 7000040, leste_m: 500055, arquivo_id: "a2" },
      ],
      error: null,
    });
    const r = await secaoNoKm({ superficieId: S, eixoId: E, trechoSnv: "T5", kmSnv: 1.04, esquerdaM: 20, faixaM: 2 });
    expect(m.rpc).toHaveBeenCalledWith("superficie_secao_no_km", { p_superficie: S, p_eixo: E, p_trecho_snv: "T5", p_km_snv: 1.04, p_esquerda_m: 20, p_faixa_m: 2 });
    expect(r).toEqual({
      ok: true,
      pontos: [
        { distanciaEixoM: -10, afastamentoM: 0.5, cotaM: 100, norteM: 7000040, lesteM: 500040, arquivoId: "a1" },
        { distanciaEixoM: 5, afastamentoM: 0, cotaM: 101, norteM: 7000040, lesteM: 500055, arquivoId: "a2" },
      ],
    });
  });

  it("seção vazia é sucesso com lista vazia", async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    expect(await secaoNoKm({ superficieId: S, eixoId: E, trechoSnv: "T5", kmSnv: 1 })).toEqual({ ok: true, pontos: [] });
    expect(m.rpc).toHaveBeenCalledWith("superficie_secao_no_km", { p_superficie: S, p_eixo: E, p_trecho_snv: "T5", p_km_snv: 1 });
  });

  it.each([
    ["42501", "sem_acesso"],
    ["22023", "parametro_invalido"],
    ["54000", "grande_demais"],
    ["23514", "outro"],
  ])("erro %s do banco vira o motivo %s", async (code, motivo) => {
    m.rpc.mockResolvedValue({ data: null, error: { code, message: "texto qualquer" } });
    expect(await secaoNoKm({ superficieId: S, eixoId: E, trechoSnv: "T5", kmSnv: 1 })).toEqual({ ok: false, motivo });
  });
});

describe("argumento inválido: parametro_invalido sem chamar o banco", () => {
  const recusa = { ok: false, motivo: "parametro_invalido" };

  it.each([NaN, Infinity, -Infinity])("cotaNoPonto recusa norte, leste ou raio igual a %s", async (x) => {
    expect(await cotaNoPonto(S, x, 2)).toEqual(recusa);
    expect(await cotaNoPonto(S, 1, x)).toEqual(recusa);
    expect(await cotaNoPonto(S, 1, 2, x)).toEqual(recusa);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(["", "abc", "11111111-1111-1111-1111-11111111111", "11111111-1111-1111-1111-1111111111111", "zzzzzzzz-1111-1111-1111-111111111111"])("uuid malformado %j", async (id) => {
    expect(await cotaNoPonto(id, 1, 2)).toEqual(recusa);
    expect(await secaoNoKm({ superficieId: id, eixoId: E, trechoSnv: "T5", kmSnv: 1 })).toEqual(recusa);
    expect(await secaoNoKm({ superficieId: S, eixoId: id, trechoSnv: "T5", kmSnv: 1 })).toEqual(recusa);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([NaN, Infinity, -Infinity])("secaoNoKm recusa km, esquerda, direita ou faixa igual a %s (opcionais só quando informados)", async (x) => {
    const base = { superficieId: S, eixoId: E, trechoSnv: "T5", kmSnv: 1 };
    expect(await secaoNoKm({ ...base, kmSnv: x })).toEqual(recusa);
    expect(await secaoNoKm({ ...base, esquerdaM: x })).toEqual(recusa);
    expect(await secaoNoKm({ ...base, direitaM: x })).toEqual(recusa);
    expect(await secaoNoKm({ ...base, faixaM: x })).toEqual(recusa);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("opcional ausente não é inválido", async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    expect(await secaoNoKm({ superficieId: S, eixoId: E, trechoSnv: "T5", kmSnv: 0 })).toEqual({ ok: true, pontos: [] });
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });
});
