import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/sondagem/anexo", () => ({ BUCKET_SONDAGEM_ANEXOS: "x", validarArquivoAnexo: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const resp = () => h.respostas[tabela] ?? { data: [], error: null };
      for (const op of ["eq", "in", "is", "not"]) {
        c[op] = (col: string, val: unknown) => {
          h.filtros.push({ tabela, op, col, val });
          return c;
        };
      }
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      // Uma página com tudo e a seguinte vazia, como o serviço de dados.
      c.range = async (de: number) => (resp().error ? resp() : { data: de === 0 ? resp().data : [], error: null });
      c.maybeSingle = async () => {
        const r = resp();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
      return c;
    },
  }),
}));

import { cancelarEnvio, despacharEnvio, lerEnvio, listarEnvios, projetoDoEnvio, retirarDoEnvio, testemunhosParaEnvio } from "../envio";

beforeEach(() => {
  h.rpc.mockReset();
  h.respostas = {};
  h.filtros = [];
});

const DADOS = {
  laboratorioId: "l1",
  data: "2026-01-20",
  transportadoPor: "João",
  observacao: "",
  pecas: [{ sondagemId: "s1", caixa: 2 }],
};
const erro = (code: string, message = "x") => h.rpc.mockResolvedValue({ data: null, error: { code, message } });

describe("despacharEnvio", () => {
  it("chama a função do banco com a concessão e as peças e devolve o id do envio", async () => {
    h.rpc.mockResolvedValue({ data: "e1", error: null });
    expect(await despacharEnvio("p1", DADOS)).toEqual({ ok: true, id: "e1" });
    expect(h.rpc).toHaveBeenCalledWith("testemunho_remessa_despachar", {
      p_projeto: "p1",
      p_laboratorio: "l1",
      p_data: "2026-01-20",
      p_transportado_por: "João",
      p_observacao: "",
      p_pecas: [{ sondagem_id: "s1", caixa: 2 }],
    });
  });

  it("cada recusa do banco tem a sua frase", async () => {
    for (const [code, frase] of [
      ["42501", /só consulta|não tem permissão/i],
      ["23505", /outro envio/i],
      ["23503", /laboratório/i],
      ["23514", /extraído/i],
      ["42883", /atualização do banco/i],
      ["XX000", /tente de novo/i],
    ] as const) {
      erro(code);
      expect(await despacharEnvio("p1", DADOS)).toEqual({ ok: false, error: expect.stringMatching(frase) });
    }
  });

  it("banco que não devolve o id é erro, nunca sucesso", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect((await despacharEnvio("p1", DADOS)).ok).toBe(false);
  });
});

describe("retirarDoEnvio e cancelarEnvio", () => {
  it("chamam as funções do banco com o motivo", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await retirarDoEnvio("e1", "s1", "quebrou")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenLastCalledWith("testemunho_remessa_retirar", { p_remessa: "e1", p_sondagem: "s1", p_motivo: "quebrou" });
    expect(await cancelarEnvio("e1", "engano")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenLastCalledWith("testemunho_remessa_cancelar", { p_remessa: "e1", p_motivo: "engano" });
  });

  it("último testemunho manda cancelar o envio; envio já cancelado diz isso; papel e não encontrado têm frase", async () => {
    erro("23514", "É o último testemunho do envio: cancele o envio.");
    expect(await retirarDoEnvio("e1", "s1", "m")).toEqual({ ok: false, error: expect.stringMatching(/último testemunho/i) });
    erro("23514", "Este envio já foi cancelado.");
    expect(await cancelarEnvio("e1", "m")).toEqual({ ok: false, error: expect.stringMatching(/já foi cancelado/i) });
    erro("23514", "O laboratório já começou a receber este envio: só sai a peça que não chegou.");
    expect(await retirarDoEnvio("e1", "s1", "m")).toEqual({ ok: false, error: expect.stringMatching(/só sai a peça que não chegou/i) });
    erro("23514", "O laboratório já começou a receber este envio: ele não pode mais ser cancelado.");
    expect(await cancelarEnvio("e1", "m")).toEqual({ ok: false, error: expect.stringMatching(/não pode mais ser cancelado/i) });
    erro("42501");
    expect(await cancelarEnvio("e1", "m")).toEqual({ ok: false, error: expect.stringMatching(/gestor ou o administrador/i) });
    erro("P0002");
    expect(await retirarDoEnvio("e1", "s1", "m")).toEqual({ ok: false, error: expect.stringMatching(/atualize a página/i) });
  });
});

describe("projetoDoEnvio", () => {
  it("lê a concessão pela sessão; sem linha ou com erro devolve null", async () => {
    h.respostas.testemunho_remessa = { data: [{ projeto_id: "p1" }], error: null };
    expect(await projetoDoEnvio("e1")).toBe("p1");
    h.respostas.testemunho_remessa = { data: [], error: null };
    expect(await projetoDoEnvio("e1")).toBeNull();
    h.respostas.testemunho_remessa = { data: null, error: { message: "boom" } };
    expect(await projetoDoEnvio("e1")).toBeNull();
  });
});

const REMESSA = {
  id: "e1",
  projeto_id: "p1",
  codigo: "G-0001",
  data_envio: "2026-01-20",
  transportado_por: "João",
  observacao: null,
  criado_por: "u1",
  criado_em: "2026-01-20T12:00:00Z",
  cancelada_em: null,
  cancelada_por: null,
  cancelamento_motivo: null,
  laboratorio: { nome: "Lab Um", municipio: "Cidade", uf: "BA", endereco: "Rua A" },
};

describe("listarEnvios", () => {
  it("conta testemunhos (não camadas) e caixas de cada envio", async () => {
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.testemunho_remessa_item = {
      data: [
        { remessa_id: "e1", sondagem_id: "s1", caixa: "Caixa 1" },
        { remessa_id: "e1", sondagem_id: "s1", caixa: "Caixa 1" },
        { remessa_id: "e1", sondagem_id: "s2", caixa: "Caixa 2" },
      ],
      error: null,
    };
    const r = await listarEnvios("p1");
    expect(r).toMatchObject({ ok: true, envios: [{ id: "e1", codigo: "G-0001", laboratorio: "Lab Um", testemunhos: 2, caixas: 2, cancelado: false }] });
  });

  it("os mais novos primeiro", async () => {
    h.respostas.testemunho_remessa = { data: [REMESSA, { ...REMESSA, id: "e2", codigo: "G-0002", criado_em: "2026-01-21T12:00:00Z" }], error: null };
    const r = await listarEnvios("p1");
    expect(r.ok && r.envios.map((e) => e.codigo)).toEqual(["G-0002", "G-0001"]);
  });

  it("traz a situação do recebimento, quantos foram conferidos e os avisos sem ciência", async () => {
    const item = (s: string) => ({ remessa_id: "e1", sondagem_id: s, caixa: "Caixa 1" });
    const atual = (s: string, situacao: string, visto_em: string | null = null) => ({ remessa_id: "e1", sondagem_id: s, situacao, visto_em });
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.testemunho_remessa_item = { data: [item("s1"), item("s2"), item("s3")], error: null };
    expect(await listarEnvios("p1")).toMatchObject({ envios: [{ situacao: "despachado", conferidos: 0, avisos: 0 }] });
    h.respostas.vw_testemunho_recebimento_atual = { data: [atual("s1", "integra"), atual("s2", "quebrada", "2026-01-22T12:00:00Z"), atual("s3", "nao_chegou")], error: null };
    expect(await listarEnvios("p1")).toMatchObject({ envios: [{ situacao: "recebido_com_falta", conferidos: 2, avisos: 1 }] });
    h.respostas.vw_testemunho_recebimento_atual = { data: null, error: { message: "boom" } };
    expect((await listarEnvios("p1")).ok).toBe(false);
  });

  it("sem concessão lê tudo o que a sessão enxerga: é a lista do laboratório", async () => {
    await listarEnvios(null);
    expect(h.filtros).toEqual([]);
  });

  it("leitura que falha é erro, nunca lista vazia", async () => {
    h.respostas.testemunho_remessa_item = { data: null, error: { message: "boom" } };
    expect((await listarEnvios("p1")).ok).toBe(false);
  });
});

describe("testemunhosParaEnvio", () => {
  beforeEach(() => {
    h.respostas.sondagem = {
      data: [
        { id: "s1", codigo: "CPA-0001", rodovia: "BR-999/BA", km: "410.050", pav_sentido: "crescente", pav_faixa: "faixa_1" },
        { id: "s2", codigo: "CPA-0002", rodovia: null, km: null, pav_sentido: null, pav_faixa: null },
        { id: "s3", codigo: "CPA-0003", rodovia: null, km: null, pav_sentido: null, pav_faixa: null },
      ],
      error: null,
    };
    h.respostas.testemunho_dado = {
      data: [
        { sondagem_id: "s1", extraido_em: "2026-01-15T12:00:00Z", tapado_em: null },
        { sondagem_id: "s3", extraido_em: "2026-01-15T12:00:00Z", tapado_em: "2026-01-15T13:00:00Z" },
      ],
      error: null,
    };
    h.respostas.sondagem_camada = { data: [{ sondagem_id: "s1", sufixo: "B" }, { sondagem_id: "s1", sufixo: "A" }, { sondagem_id: "s2", sufixo: "A" }], error: null };
  });

  it("tira quem já está em envio; junta camadas, extração e fechamento do furo", async () => {
    h.respostas.testemunho_remessa_item = { data: [{ sondagem_id: "s3" }], error: null };
    const r = await testemunhosParaEnvio("p1");
    expect(r).toEqual({
      ok: true,
      testemunhos: [
        { id: "s1", codigo: "CPA-0001", local: "BR-999/BA, km 410+050, crescente, faixa 1", letras: ["A", "B"], extraidoEm: "2026-01-15T12:00:00Z", furoFechado: false },
        { id: "s2", codigo: "CPA-0002", local: "Local não informado", letras: ["A"], extraidoEm: null, furoFechado: false },
      ],
    });
  });

  it("qualquer leitura que falhe é erro: sem a lista de envios a tela ofereceria testemunho já enviado", async () => {
    h.respostas.testemunho_remessa_item = { data: null, error: { message: "boom" } };
    expect((await testemunhosParaEnvio("p1")).ok).toBe(false);
  });
});

describe("lerEnvio", () => {
  const ITENS = [
    { sondagem_id: "s1", sufixo: "B", caixa: "Caixa 1" },
    { sondagem_id: "s1", sufixo: "A", caixa: "Caixa 1" },
  ];
  // O testemunho s2, já retirado, foi excluído depois: a sessão não o lê, e o histórico traz o próprio código.
  const SOND = [{ id: "s1", codigo: "CPA-0001", rodovia: "BR-999/BA", km: 410.05, pav_sentido: null, pav_faixa: null }];

  it("junta destino, peças, histórico e nomes", async () => {
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.testemunho_remessa_item = { data: ITENS, error: null };
    h.respostas.testemunho_remessa_retirada = {
      data: [{ id: "r1", codigo: "CPA-0002", sufixos: ["A"], caixa: "Caixa 1", motivo: "quebrou", por_cancelamento: false, retirado_por: "u9", retirado_em: "2026-01-21T12:00:00Z" }],
      error: null,
    };
    h.respostas.sondagem = { data: SOND, error: null };
    h.respostas.app_user = { data: [{ id: "u1", nome: "Ana" }], error: null };
    h.respostas.testemunho_recebimento = {
      data: [{ id: "x1", numero: 1, sondagem_id: "s1", situacao: "integra", por_qr: false, observacao: null, foto_key: null, motivo_correcao: null, registrado_por: "u1", registrado_em: "2026-01-22T12:00:00Z", visto_por: null, visto_em: null }],
      error: null,
    };
    const r = await lerEnvio("e1");
    expect(r).toMatchObject({
      ok: true,
      envio: {
        codigo: "G-0001",
        projetoId: "p1",
        laboratorio: { nome: "Lab Um", municipio: "Cidade", uf: "BA", endereco: "Rua A" },
        despachadoPor: "Ana",
        cancelamento: null,
        testemunhos: [{ sondagemId: "s1", codigo: "CPA-0001", letras: ["A", "B"], caixa: "Caixa 1", local: "BR-999/BA, km 410+050", registros: [{ id: "x1", situacao: "integra", porQr: false, por: "Ana" }] }],
        retiradas: [{ id: "r1", codigo: "CPA-0002", motivo: "quebrou", porCancelamento: false, por: "Usuário removido" }],
      },
    });
  });

  it("peça de testemunho que a sessão não lê (laboratório nesta concessão, outro papel em outra): envio nulo, nunca guia sem código", async () => {
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.testemunho_remessa_item = { data: ITENS, error: null };
    expect(await lerEnvio("e1")).toEqual({ ok: true, envio: null });
  });

  it("envio que a sessão não vê é nulo; leitura que falha é erro", async () => {
    h.respostas.testemunho_remessa = { data: [], error: null };
    expect(await lerEnvio("e1")).toEqual({ ok: true, envio: null });
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.testemunho_remessa_item = { data: null, error: { message: "boom" } };
    expect((await lerEnvio("e1")).ok).toBe(false);
  });
});
