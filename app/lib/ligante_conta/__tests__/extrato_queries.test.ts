import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), tabelas: {} as Record<string, { data: unknown; error: unknown }> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const r = () => h.tabelas[tabela] ?? { data: [], error: null };
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order", "limit"]) c[m] = () => c;
      c.range = async (de: number) => (r().error ? r() : { data: de === 0 ? r().data : [], error: null });
      c.maybeSingle = async () => ({ data: (r().data as unknown[])?.[0] ?? null, error: r().error });
      return c;
    },
  }),
}));

import { anularMedicao, anularSaidaDireta, calcularMedicao, decidirMedicao, lerConsumoObra, lerContas, lerExtrato, medirTanque, obrasDaUsina, registrarSaidaDireta, usinaDoAlvo } from "../queries";

const ID = "00000000-0000-4000-8000-000000000001";
const T1 = "00000000-0000-4000-8000-0000000000a1";
const HORA = "2026-12-10T07:30:00-03:00";

beforeEach(() => {
  vi.clearAllMocks();
  h.tabelas = {};
  h.rpc.mockResolvedValue({ data: "x", error: null });
});

describe("gravar", () => {
  it("medição: um item por tanque; sem tanque, só o total", async () => {
    await medirTanque({ contaId: ID, medidoEm: HORA, tanques: [{ tanqueId: T1, volume: 70.5, temperatura: 150, toneladas: 68.2 }], total: null, observacao: null });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_medir", {
      p_conta: ID, p_medido_em: HORA, p_tanques: [{ tanque_id: T1, volume_m3: 70.5, temperatura_c: 150, t: 68.2 }], p_total: null, p_obs: null,
    });
    await medirTanque({ contaId: ID, medidoEm: HORA, tanques: [{ tanqueId: T1, volume: 40, temperatura: 160, toneladas: null }], total: null, observacao: null });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_medir", { p_conta: ID, p_medido_em: HORA, p_tanques: [{ tanque_id: T1, volume_m3: 40, temperatura_c: 160, t: null }], p_total: null, p_obs: null });
    await medirTanque({ contaId: ID, medidoEm: HORA, tanques: [], total: 12, observacao: "régua" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_medir", { p_conta: ID, p_medido_em: HORA, p_tanques: [], p_total: 12, p_obs: "régua" });
  });

  it("saída direta e a anulação dela", async () => {
    await registrarSaidaDireta({ contaId: ID, obraId: T1, toneladas: 3.5, saiuEm: HORA, observacao: null });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_saida_direta_registrar", { p_conta: ID, p_obra: T1, p_t: 3.5, p_saiu_em: HORA, p_obs: null });
    await anularSaidaDireta({ saidaId: ID, motivo: "engano" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_saida_direta_anular", { p_saida: ID, p_motivo: "engano" });
  });

  it("decisão da diferença e anulação da medição", async () => {
    await decidirMedicao({ medicaoId: ID, decisao: "ajustar", diferencaT: -2.1, motivo: "perda" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_medicao_decidir", { p_medicao: ID, p_decisao: "ajustar", p_diferenca: -2.1, p_motivo: "perda" });
    await anularMedicao({ medicaoId: ID, motivo: "régua" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_medicao_anular", { p_medicao: ID, p_motivo: "régua" });
  });

  it("a frase do banco chega à tela", async () => {
    const frase = "Já existe medição nesta hora ou depois dela. Confira a data e a hora.";
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: frase } });
    expect(await medirTanque({ contaId: ID, medidoEm: HORA, tanques: [], total: 1, observacao: null })).toEqual({ ok: false, error: frase });
  });

  it("a usina da saída direta vem da conta dela", async () => {
    h.tabelas.ligante_saida_direta = { data: [{ conta: { usina_id: "u1" } }], error: null };
    expect(await usinaDoAlvo({ saidaId: ID })).toBe("u1");
    h.tabelas.ligante_medicao = { data: [{ conta: { usina_id: "u2" } }], error: null };
    expect(await usinaDoAlvo({ medicaoId: ID })).toBe("u2");
  });
});

describe("lerContas: saldo", () => {
  const conta = (id: string) => ({ id, usina_id: "u1", ligante_id: "l1", minimo_t: null, usina: { nome: "Usina" }, ligante: { nome: `CAP ${id}`, codigo: null } });
  const saldo = (conta_id: string, extra: Record<string, unknown> = {}) => ({
    conta_id, aberta_em: "2026-12-01T10:00:00Z", saldo_t: "96.200", ultima_medicao_id: "m2", ultima_medicao_em: "2026-12-10T10:30:00Z", ultima_medicao_t: "108.000",
    teorico_na_medicao_t: "110.100", diferenca_t: "-2.100", decisao: "ajustar", decidido_em: "2026-12-10T12:00:00Z", massa_sem_desconto_t: "0", ...extra,
  });

  it("junta o saldo de cada conta; conta sem abertura fica sem saldo", async () => {
    h.tabelas.ligante_conta = { data: [conta("c1"), conta("c2")], error: null };
    h.rpc.mockResolvedValue({
      data: [
        saldo("c1"),
        saldo("c2", { aberta_em: null, saldo_t: null, ultima_medicao_id: null, ultima_medicao_em: null, ultima_medicao_t: null, teorico_na_medicao_t: null, diferenca_t: null, decisao: null, decidido_em: null }),
      ],
      error: null,
    });
    const r = await lerContas();
    expect(h.rpc).toHaveBeenCalledWith("ligante_contas");
    expect(r.ok && r.contas[0].saldo).toEqual({
      abertaEm: "2026-12-01T10:00:00Z",
      saldoT: 96.2,
      ultima: { id: "m2", em: "2026-12-10T10:30:00Z", t: 108, teoricoT: 110.1, diferencaT: -2.1, decisao: "ajustar", decididoEm: "2026-12-10T12:00:00Z" },
      massaSemDescontoT: 0,
    });
    expect(r.ok && r.contas[1].saldo).toBeNull();
  });

  it("banco sem a função do saldo: indisponível; outro erro não vira conta sem saldo", async () => {
    h.tabelas.ligante_conta = { data: [conta("c1")], error: null };
    for (const code of ["42883", "PGRST202"]) {
      h.rpc.mockResolvedValue({ data: null, error: { code, message: "x" } });
      expect(await lerContas()).toMatchObject({ ok: false, indisponivel: true });
    }
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await lerContas()).toMatchObject({ ok: false, indisponivel: false });
  });
});

describe("extrato e consumo", () => {
  const linha = {
    quando: "2026-12-10T10:30:00Z", tipo: "consumo", ref_id: "l1", t: "-41.600", saldo_t: "96.200", obra_id: "o1", obra_nome: "Obra Norte", outra_concessao: false, lote_codigo: "L-07",
    massa_t: "800.000", teor_pct: "5.200", laboratorio: "ok", laboratorio_t: "-42.100", nota_numero: null, pedido_numero: null, tanque_codigo: null, medido_t: null, teorico_t: null,
    decisao: null, detalhe: null, total: "61",
  };

  it("página 2 desloca 50 linhas; números vêm como número; nulo fica nulo", async () => {
    h.rpc.mockResolvedValue({ data: [linha, { ...linha, t: null, laboratorio: "restrito", laboratorio_t: null }], error: null });
    const r = await lerExtrato(ID, { de: "2026-12-01", ate: null, pagina: 2 });
    expect(h.rpc).toHaveBeenCalledWith("ligante_extrato", { p_conta: ID, p_de: "2026-12-01", p_ate: null, p_limite: 50, p_deslocamento: 50 });
    expect(r).toMatchObject({ ok: true, total: 61 });
    if (!r.ok) return;
    expect(r.movimentos[0]).toMatchObject({ tipo: "consumo", refId: "l1", t: -41.6, saldoT: 96.2, massaT: 800, teorPct: 5.2, laboratorioT: -42.1, medidoT: null });
    expect(r.movimentos[1]).toMatchObject({ t: null, laboratorio: "restrito", laboratorioT: null });
  });

  it("sem movimento: total zero; erro de leitura não vira extrato vazio", async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    expect(await lerExtrato(ID, { de: null, ate: null, pagina: 1 })).toEqual({ ok: true, movimentos: [], total: 0 });
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await lerExtrato(ID, { de: null, ate: null, pagina: 1 })).toEqual({ ok: false, error: "Não foi possível carregar o extrato. Atualize a página." });
  });

  it("consumo por obra no período", async () => {
    h.rpc.mockResolvedValue({ data: [{ obra_id: "o1", obra_nome: "Obra Norte", outra_concessao: true, t: "41.600" }], error: null });
    expect(await lerConsumoObra(ID, { de: null, ate: "2026-12-15" })).toEqual({ ok: true, obras: [{ obraId: "o1", obraNome: "Obra Norte", outraConcessao: true, t: 41.6 }] });
    expect(h.rpc).toHaveBeenCalledWith("ligante_consumo_obra", { p_conta: ID, p_de: null, p_ate: "2026-12-15" });
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect((await lerConsumoObra(ID, { de: null, ate: null })).ok).toBe(false);
  });

  it("obras da usina que a sessão vê, em ordem de nome, sem as excluídas", async () => {
    h.tabelas.usina_obra = {
      data: [
        { obra: { id: "o2", nome: "Obra Sul", excluido_em: null } },
        { obra: null },
        { obra: { id: "o3", nome: "Obra Velha", excluido_em: "2026-01-01" } },
        { obra: { id: "o1", nome: "Obra Norte", excluido_em: null } },
      ],
      error: null,
    };
    expect(await obrasDaUsina("u1")).toEqual([{ id: "o1", nome: "Obra Norte" }, { id: "o2", nome: "Obra Sul" }]);
  });

  it("erro ao ler as obras é nulo, não lista vazia: a tela avisa", async () => {
    h.tabelas.usina_obra = { data: null, error: { code: "XX000" } };
    expect(await obrasDaUsina("u1")).toBeNull();
  });
});

describe("calcularMedicao: a prévia vem do banco", () => {
  const v = { contaId: ID, medidoEm: HORA, tanques: [{ tanqueId: T1, volume: 40, temperatura: 160 }] };

  it("devolve a conta de cada tanque, sem as toneladas quando falta a densidade", async () => {
    h.rpc.mockResolvedValue({
      data: [
        { tanque_id: T1, codigo: "T1", volume_m3: 40, temperatura_c: 160, t: 36.97, fator: 0.9151, volume_20_m3: 36.604, densidade_20: 1010, densidade_origem: "certificado", recebimento_id: ID, tabela: "anp", motivo_sem_t: null },
        { tanque_id: "t2", codigo: "T2", volume_m3: 10, temperatura_c: 160, t: null, fator: null, volume_20_m3: null, densidade_20: null, densidade_origem: null, recebimento_id: null, tabela: "anp", motivo_sem_t: "sem_densidade" },
        { tanque_id: "t3", codigo: "T3", volume_m3: 0, temperatura_c: null, t: 0 },
      ],
      error: null,
    });
    expect(await calcularMedicao(v)).toEqual({
      ok: true,
      tanques: [
        { tanqueId: T1, t: 36.97, fator: 0.9151, volume20M3: 36.604, densidade20: 1010, origem: "certificado", tabela: "anp", motivoSemT: null },
        { tanqueId: "t2", t: null, fator: null, volume20M3: null, densidade20: null, origem: null, tabela: "anp", motivoSemT: "sem_densidade" },
        { tanqueId: "t3", t: 0, fator: null, volume20M3: null, densidade20: null, origem: null, tabela: null, motivoSemT: null },
      ],
    });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_medicao_calcular", { p_conta: ID, p_medido_em: HORA, p_tanques: [{ tanque_id: T1, volume_m3: 40, temperatura_c: 160 }] });
  });

  it("erro vira recusa, nunca lista vazia", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "Conta não encontrada." } });
    expect(await calcularMedicao(v)).toEqual({ ok: false, error: "Conta não encontrada." });
  });
});
