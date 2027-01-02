import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const resp = () => h.respostas[tabela] ?? { data: [], error: null };
      for (const op of ["eq", "in", "is"]) {
        c[op] = (col: string, val: unknown) => {
          h.filtros.push({ tabela, op, col, val });
          return c;
        };
      }
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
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

import {
  anularChegada,
  cancelarEntrega,
  abrirConta,
  confirmarChegada,
  corrigirChegada,
  criarPedido,
  definirMinimo,
  encerrarPedido,
  FRASES_DO_BANCO,
  lerContas,
  lerOpcoesPedido,
  lerPedidosEmAberto,
  marcarACaminho,
  recusa,
  usinaDoAlvo,
} from "../queries";

const ID = "00000000-0000-4000-8000-000000000001";
const ID2 = "00000000-0000-4000-8000-000000000002";

beforeEach(() => {
  vi.clearAllMocks();
  h.respostas = {};
  h.filtros.length = 0;
  h.rpc.mockImplementation(async (f: string) => ({ data: f === "ligante_contas" ? [] : "x1", error: null }));
});

describe("recusa: frase por SQLSTATE", () => {
  it("a frase escrita pelo banco passa quando é uma das conhecidas", () => {
    expect(recusa({ code: "42501", message: "Só o gestor ou o administrador encerra o pedido." })).toEqual({ ok: false, error: "Só o gestor ou o administrador encerra o pedido." });
    expect(recusa({ code: "23514", message: "Este pedido está encerrado. Fale com o gestor." }).error).toBe("Este pedido está encerrado. Fale com o gestor.");
    expect(recusa({ code: "23505", message: "Esta nota já foi recebida nesta usina." }).error).toBe("Esta nota já foi recebida nesta usina.");
    expect(recusa({ code: "23503", message: "O tanque precisa ser ativo, da mesma usina e do mesmo ligante da conta." }).error).toBe("O tanque precisa ser ativo, da mesma usina e do mesmo ligante da conta.");
    expect(recusa({ code: "P0002", message: "Pedido não encontrado." }).error).toBe("Pedido não encontrado.");
  });

  it("texto desconhecido nunca vai à tela: vale a frase da classe", () => {
    const interno = "new row for relation \"ligante_pedido\" violates check constraint";
    expect(recusa({ code: "23514", message: interno }).error).toBe("Os dados são inválidos. Confira e tente de novo.");
    expect(recusa({ code: "23505", message: interno }).error).toBe("Este registro já existe. Atualize a página.");
    expect(recusa({ code: "23503", message: interno }).error).toBe("Um dado escolhido não vale para esta conta. Confira e tente de novo.");
    expect(recusa({ code: "42501", message: interno }).error).toBe("Seu papel nesta usina não permite esta ação.");
    expect(recusa({ code: "P0002", message: interno }).error).toBe("Registro não encontrado. Atualize a página.");
  });

  it("frase conhecida com outro código também cai na frase da classe", () => {
    expect(recusa({ code: "XX000", message: "Pedido não encontrado." }).error).toBe("Não foi possível registrar. Atualize a página e confira antes de tentar de novo.");
  });

  it("função que o banco ainda não tem, sessão e erro sem código", () => {
    const sem = "A conta de ligante ainda não está disponível neste banco. Peça a atualização do banco.";
    expect(recusa({ code: "42883", message: "function does not exist" }).error).toBe(sem);
    expect(recusa({ code: "PGRST202", message: "x" }).error).toBe(sem);
    expect(recusa({ code: "28000", message: "x" }).error).toBe("Entre de novo no sistema para continuar.");
    expect(recusa({ message: "fetch failed" }).error).toBe("Não foi possível registrar. Atualize a página e confira antes de tentar de novo.");
  });

  it("as frases da 0275 (fornecedor não homologado, série da nota ligada) passam como estão", () => {
    const h275 = "Este fornecedor não está homologado para ligante. Só o administrador da empresa homologa fornecedor.";
    const s275 = "A série digitada não é a da nota ligada a esta entrega.";
    expect(recusa({ code: "23514", message: h275 }).error).toBe(h275);
    expect(recusa({ code: "23514", message: s275 }).error).toBe(s275);
    expect(FRASES_DO_BANCO).toContain(h275);
    expect(FRASES_DO_BANCO).toContain(s275);
  });

  it("paridade: toda frase que as funções da 0249, da 0250 e da 0251 escrevem está na lista do app, e nada além (com a 0253, a 0255 e a 0275)", () => {
    const ler = (nome: string) => fs.readFileSync(path.resolve(__dirname, "../../../../db/migrations", nome), "utf8");
    const pedido = ler("0249_ligante_pedido_recebimento.sql");
    const saldo = ler("0250_ligante_saldo_extrato.sql");
    const decisao = ler("0251_ligante_medicao_decisao.sql");
    // Da 0250 fica de fora a trava da receita: a frase dela é do módulo da dosagem.
    const funcoes =
      pedido.slice(pedido.indexOf("create function public.fn_ligante_recebimento_grava")) +
      saldo.slice(saldo.indexOf("create function public.ligante_medir"), saldo.indexOf("create function public.dosagem_teor_travado")) +
      decisao +
      ler("0253_ligante_correcao_temperatura.sql") +
      ler("0255_ligante_serie_e_conta_sem_pedido.sql") +
      // Da 0275 ficam de fora as funções da nota (frases delas são do módulo da nota): só o pedido e a chegada.
      ler("0275_nota_fiscal_pedido_homologado.sql").slice(ler("0275_nota_fiscal_pedido_homologado.sql").indexOf("-- 6. Pedido só a fornecedor homologado"));
    const doBanco = new Set([...funcoes.matchAll(/raise exception '((?:[^']|'')*)'\s+using errcode = '(\w+)'/g)].map((m) => m[1].replace(/''/g, "'")));
    expect(doBanco.size).toBeGreaterThan(40);
    expect([...doBanco].filter((f) => !FRASES_DO_BANCO.includes(f))).toEqual([]);
    expect(FRASES_DO_BANCO.filter((f) => !doBanco.has(f))).toEqual([]);
  });
});

describe("gravar: cada ação chama a função do banco com os argumentos certos", () => {
  it("novo pedido", async () => {
    const r = await criarPedido({ usinaId: ID, liganteId: ID2, obraId: ID, fornecedorId: ID2, toneladas: 120, previstoPara: "2026-12-20", observacao: null });
    expect(r).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("ligante_pedido_criar", { p_usina: ID, p_ligante: ID2, p_obra: ID, p_fornecedor: ID2, p_t: 120, p_previsto: "2026-12-20", p_obs: null });
  });

  it("marcar a caminho, encerrar, cancelar e mínimo", async () => {
    await marcarACaminho({ pedidoId: ID, toneladas: 30 });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_entrega_despachar", { p_pedido: ID, p_t: 30 });
    await encerrarPedido({ pedidoId: ID, motivo: "fornecedor cancelou" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_pedido_encerrar", { p_pedido: ID, p_motivo: "fornecedor cancelou" });
    await cancelarEntrega({ entregaId: ID, motivo: "caminhão quebrou" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_entrega_cancelar", { p_entrega: ID, p_motivo: "caminhão quebrou" });
    await definirMinimo({ contaId: ID, toneladas: null });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_conta_minimo", { p_conta: ID, p_t: null });
  });

  it("confirmar chegada: da entrega a caminho ou direto do pedido aberto", async () => {
    const v = { id: ID, peso: 29.6, notaNumero: "131", notaSerie: "1", tanqueId: ID2, chegouEm: "2026-12-16T09:20:00-03:00", densidade20: 1010.5 };
    await confirmarChegada({ ...v, alvo: "entrega" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_receber", { p_entrega: ID, p_peso: 29.6, p_nota_numero: "131", p_nota_id: null, p_tanque: ID2, p_chegou_em: "2026-12-16T09:20:00-03:00", p_densidade: 1010.5, p_serie: "1" });
    await confirmarChegada({ ...v, alvo: "pedido", tanqueId: null, densidade20: null });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_receber_do_pedido", { p_pedido: ID, p_peso: 29.6, p_nota_numero: "131", p_nota_id: null, p_tanque: null, p_chegou_em: "2026-12-16T09:20:00-03:00", p_densidade: null, p_serie: "1" });
  });

  it("corrigir grava o registro inteiro com o motivo; anular manda só o motivo", async () => {
    await corrigirChegada({ entregaId: ID, peso: 29.8, notaNumero: "131", notaSerie: "2", tanqueId: null, chegouEm: "2026-12-16T09:20:00-03:00", densidade20: 1010, motivo: "peso errado" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_recebimento_corrigir", {
      p_entrega: ID, p_peso: 29.8, p_nota_numero: "131", p_nota_id: null, p_tanque: null, p_chegou_em: "2026-12-16T09:20:00-03:00", p_anular: false, p_motivo: "peso errado", p_densidade: 1010, p_serie: "2",
    });
    await anularChegada({ entregaId: ID, motivo: "nota por engano" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_recebimento_corrigir", {
      p_entrega: ID, p_peso: null, p_nota_numero: null, p_nota_id: null, p_tanque: null, p_chegou_em: null, p_anular: true, p_motivo: "nota por engano",
    });
  });

  it("abrir conta sem pedido devolve a conta criada; recusa vira frase", async () => {
    expect(await abrirConta({ usinaId: ID, liganteId: ID2 })).toEqual({ ok: true, id: "x1" });
    expect(h.rpc).toHaveBeenLastCalledWith("ligante_conta_abrir", { p_usina: ID, p_ligante: ID2 });
    const frase = "Só o gestor ou o administrador abre a conta de ligante desta usina.";
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: frase } });
    expect(await abrirConta({ usinaId: ID, liganteId: ID2 })).toEqual({ ok: false, error: frase });
  });

  it("recusa do banco vira frase; banco sem a função diz que ainda não está disponível", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23505", message: "A chegada desta entrega já foi confirmada. Para mudar, o gestor corrige com o motivo." } });
    expect(await marcarACaminho({ pedidoId: ID, toneladas: 30 })).toEqual({ ok: false, error: "A chegada desta entrega já foi confirmada. Para mudar, o gestor corrige com o motivo." });
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
    expect((await marcarACaminho({ pedidoId: ID, toneladas: 30 })).ok).toBe(false);
  });
});

describe("usinaDoAlvo", () => {
  it("acha a usina pelo pedido, pela entrega ou pela conta; sem achar, nulo", async () => {
    h.respostas.ligante_pedido = { data: [{ conta: { usina_id: "u1" } }], error: null };
    h.respostas.ligante_entrega = { data: [{ conta: { usina_id: "u2" } }], error: null };
    h.respostas.ligante_conta = { data: [{ usina_id: "u3" }], error: null };
    expect(await usinaDoAlvo({ pedidoId: ID })).toBe("u1");
    expect(await usinaDoAlvo({ entregaId: ID })).toBe("u2");
    expect(await usinaDoAlvo({ contaId: ID })).toBe("u3");
    h.respostas.ligante_conta = { data: [], error: null };
    expect(await usinaDoAlvo({ contaId: ID })).toBeNull();
    h.respostas.ligante_conta = { data: null, error: { code: "XX000", message: "x" } };
    expect(await usinaDoAlvo({ contaId: ID })).toBeNull();
  });
});

describe("lerOpcoesPedido", () => {
  it("usinas ativas com as obras que elas atendem, ligantes e fornecedores ativos", async () => {
    h.respostas.usina = { data: [{ id: "u1", nome: "Usina Exemplo", usina_obra: [{ obra: { id: "o1", nome: "Obra Norte" } }, { obra: null }] }], error: null };
    h.respostas.ligante = { data: [{ id: "l1", nome: "CAP 50/70" }], error: null };
    h.respostas.fornecedor = { data: [{ id: "f1", nome: "Fornecedor Exemplo" }], error: null };
    expect(await lerOpcoesPedido()).toEqual({
      ok: true,
      usinas: [{ id: "u1", nome: "Usina Exemplo", obras: [{ id: "o1", nome: "Obra Norte" }] }],
      ligantes: [{ id: "l1", nome: "CAP 50/70" }],
      fornecedores: [{ id: "f1", nome: "Fornecedor Exemplo" }],
    });
  });

  it("erro de leitura não vira lista vazia", async () => {
    h.respostas.usina = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await lerOpcoesPedido()).toEqual({ ok: false, error: "Não foi possível carregar as opções do pedido. Atualize a página." });
  });

  it("opções do pedido só trazem fornecedor ativo e homologado", async () => {
    await lerOpcoesPedido();
    expect(h.filtros).toContainEqual({ tabela: "fornecedor", op: "eq", col: "ativo", val: true });
    expect(h.filtros).toContainEqual({ tabela: "fornecedor", op: "eq", col: "homologado_ligante", val: true });
  });
});

describe("lerPedidosEmAberto", () => {
  const forn = (extra: Record<string, unknown> = {}) => ({ nome: "Fornecedor Exemplo", ativo: true, homologado_ligante: true, ...extra });
  const conta = { usina_id: "u1", ligante_id: "l1", usina: { nome: "Usina Exemplo" }, ligante: { nome: "CAP 50/70" } };
  const entrega = (id: string, extra: Record<string, unknown> = {}) => ({
    id, prevista_t: "30.000", criado_em: "2026-12-10T10:00:00Z", cancelada_em: null, nota_fiscal_id: null, recebimentos: [], ...extra,
  });
  const recebida = (id: string, peso: string) => entrega(id, { prevista_t: peso, recebimentos: [{ numero: 1, peso_t: peso, anulado: false, nota_numero: "9", nota_serie: "1", tanque_id: null, chegou_em: "2026-12-12T12:00:00Z", densidade_20_kgm3: null }] });
  const pedido = (numero: number, extra: Record<string, unknown> = {}) => ({
    id: `p${numero}`, numero, obra_id: "o1", fornecedor_id: "f1", quantidade_t: "120.000", encerrado_em: null, fornecedor: forn(), conta, entregas: [], ...extra,
  });

  it("devolve o pedido em aberto com o que falta, ordenado por número", async () => {
    h.respostas.ligante_pedido = { data: [pedido(20), pedido(12, { entregas: [recebida("e1", "30.000"), entrega("e2", { prevista_t: "40.000" })] })], error: null };
    const r = await lerPedidosEmAberto("o1");
    expect(r.ok && r.pedidos.map((p) => p.numero)).toEqual([12, 20]);
    if (!r.ok) return;
    expect(r.pedidos[0]).toEqual({
      id: "p12", numero: 12, obraId: "o1", fornecedorId: "f1", fornecedorNome: "Fornecedor Exemplo", usinaId: "u1", usinaNome: "Usina Exemplo",
      liganteId: "l1", liganteNome: "CAP 50/70", quantidadeT: 120, recebidoT: 30, aCaminhoT: 40, faltaT: 50, situacao: "a_caminho", aCaminhoSemNota: true,
    });
    expect(h.filtros).toContainEqual({ tabela: "ligante_pedido", op: "eq", col: "obra_id", val: "o1" });
  });

  it("deixa de fora encerrado, recebido por completo, de outra obra e de fornecedor não homologado, inativo ou sem cadastro", async () => {
    h.respostas.ligante_pedido = {
      data: [
        pedido(1),
        pedido(2, { encerrado_em: "2026-12-05T10:00:00Z" }),
        pedido(3, { entregas: [recebida("e1", "120.000")] }),
        pedido(4, { obra_id: "o2" }),
        pedido(5, { fornecedor: forn({ homologado_ligante: false }) }),
        pedido(6, { fornecedor: forn({ ativo: false }) }),
        pedido(7, { fornecedor: null }),
        pedido(8, { entregas: [recebida("e2", "119.999")] }),
      ],
      error: null,
    };
    const r = await lerPedidosEmAberto("o1");
    expect(r.ok && r.pedidos.map((p) => p.numero)).toEqual([1, 8]);
  });

  it("filtra pelos fornecedores pedidos (o CNPJ pode casar com mais de um)", async () => {
    h.respostas.ligante_pedido = { data: [pedido(1), pedido(2, { fornecedor_id: "f2" })], error: null };
    const r = await lerPedidosEmAberto("o1", ["f2", "f3"]);
    expect(r.ok && r.pedidos.map((p) => p.numero)).toEqual([2]);
    expect(h.filtros).toContainEqual({ tabela: "ligante_pedido", op: "in", col: "fornecedor_id", val: ["f2", "f3"] });
    // lista vazia de fornecedores: nenhum pedido, sem ir ao banco
    h.filtros.length = 0;
    expect(await lerPedidosEmAberto("o1", [])).toEqual({ ok: true, pedidos: [] });
    expect(h.filtros).toEqual([]);
  });

  it("marca aCaminhoSemNota só quando há caminhão a caminho sem nota", async () => {
    h.respostas.ligante_pedido = {
      data: [
        pedido(1, { entregas: [entrega("a", { nota_fiscal_id: "n1" })] }),
        pedido(2, { entregas: [entrega("b", { nota_fiscal_id: "n2" }), entrega("c")] }),
        pedido(3, { entregas: [entrega("d", { cancelada_em: "2026-12-11T10:00:00Z" })] }),
        pedido(4),
      ],
      error: null,
    };
    const r = await lerPedidosEmAberto("o1");
    expect(r.ok && r.pedidos.map((p) => [p.numero, p.aCaminhoSemNota])).toEqual([[1, false], [2, true], [3, false], [4, false]]);
  });

  it("falha de leitura devolve erro, não lista vazia", async () => {
    h.respostas.ligante_pedido = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await lerPedidosEmAberto("o1")).toEqual({ ok: false, error: "Não foi possível carregar os pedidos em aberto. Atualize a página." });
  });
});

describe("lerContas: entrega com nota", () => {
  it("comNota vem de nota_fiscal_id da entrega", async () => {
    h.respostas.ligante_conta = { data: [{ id: "c1", usina_id: "u1", ligante_id: "l1", minimo_t: null, usina: { nome: "U" }, ligante: { nome: "CAP", codigo: null, categoria: "cap_convencional" } }], error: null };
    h.respostas.ligante_pedido = {
      data: [{
        id: "p1", numero: 1, conta_id: "c1", obra_id: "o1", quantidade_t: "50", previsto_para: null, observacao: null, criado_em: "2026-12-02T10:00:00Z", encerrado_em: null, encerrado_motivo: null,
        obra: { nome: "O" }, fornecedor: { nome: "F" },
        entregas: [
          { id: "e1", prevista_t: "10", criado_em: "2026-12-10T10:00:00Z", cancelada_em: null, nota_fiscal_id: "n1", recebimentos: [] },
          { id: "e2", prevista_t: "10", criado_em: "2026-12-10T11:00:00Z", cancelada_em: null, nota_fiscal_id: null, recebimentos: [] },
        ],
      }],
      error: null,
    };
    const r = await lerContas();
    expect(r.ok && r.contas[0].pedidos[0].entregas.map((e) => [e.id, e.comNota])).toEqual([["e1", true], ["e2", false]]);
  });
});

describe("lerContas", () => {
  const conta = { id: "c1", usina_id: "u1", ligante_id: "l1", minimo_t: "40.000", usina: { nome: "Usina Exemplo" }, ligante: { nome: "CAP 50/70", codigo: "CAP-50/70", categoria: "cap_convencional" } };
  const entrega = (id: string, previsto: string, extra: Record<string, unknown> = {}) => ({
    id, prevista_t: previsto, criado_em: "2026-12-10T10:00:00Z", cancelada_em: null, cancelada_motivo: null, recebimentos: [], ...extra,
  });
  const recebimento = (numero: number, peso: string, extra: Record<string, unknown> = {}) => ({
    numero, peso_t: peso, anulado: false, nota_numero: "101", nota_serie: null, tanque_id: "t1", chegou_em: "2026-12-12T12:00:00Z", motivo_correcao: null, densidade_20_kgm3: null, ...extra,
  });

  it("monta a conta com pedidos, entregas, situação derivada e a soma a caminho; vale o último registro de chegada", async () => {
    h.respostas.ligante_conta = { data: [conta], error: null };
    h.respostas.tanque_ligante = { data: [{ id: "t1", codigo: "T1", usina_id: "u1", ligante_id: "l1" }], error: null };
    h.respostas.ligante_pedido = {
      data: [
        {
          id: "p1", numero: 12, conta_id: "c1", obra_id: "o1", quantidade_t: "120.000", previsto_para: "2026-12-20", observacao: null,
          criado_em: "2026-12-02T10:00:00Z", encerrado_em: null, encerrado_motivo: null, obra: { nome: "Obra Norte" }, fornecedor: { nome: "Fornecedor Exemplo" },
          entregas: [
            entrega("e1", "30.500", { recebimentos: [recebimento(1, "30.500")] }),
            entrega("e2", "29.800", { recebimentos: [recebimento(5, "0.000", { anulado: true }), recebimento(2, "29.800", { nota_numero: "118" }), recebimento(7, "29.600", { nota_numero: "118", nota_serie: "2", motivo_correcao: "peso", densidade_20_kgm3: "1010.5" })] }),
            entrega("e3", "30.000"),
            entrega("e4", "10.000", { cancelada_em: "2026-12-11T10:00:00Z", cancelada_motivo: "x" }),
          ],
        },
      ],
      error: null,
    };
    const r = await lerContas();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [c] = r.contas;
    expect(c).toMatchObject({ id: "c1", usinaId: "u1", usinaNome: "Usina Exemplo", liganteNome: "CAP 50/70", digitaToneladas: false, minimoT: 40, aCaminhoT: 30 });
    expect(c.tanques).toEqual([{ id: "t1", codigo: "T1" }]);
    const [p] = c.pedidos;
    expect(p).toMatchObject({ id: "p1", numero: 12, obraNome: "Obra Norte", fornecedorNome: "Fornecedor Exemplo", quantidadeT: 120, situacao: "a_caminho", recebidoT: 60.1, aCaminhoT: 30, faltaT: 29.9 });
    expect(p.entregas.map((e) => [e.id, e.situacao])).toEqual([["e1", "recebida"], ["e2", "recebida"], ["e3", "a_caminho"], ["e4", "cancelada"]]);
    expect(p.entregas[1].recebimento).toMatchObject({ numero: 7, notaSerie: "2", pesoT: 29.6, densidade20: 1010.5 });
  });

  it("uma conta só: filtra por ela nas duas leituras", async () => {
    h.respostas.ligante_conta = { data: [conta], error: null };
    await lerContas("c1");
    expect(h.filtros).toContainEqual({ tabela: "ligante_conta", op: "eq", col: "id", val: "c1" });
    expect(h.filtros).toContainEqual({ tabela: "ligante_pedido", op: "eq", col: "conta_id", val: "c1" });
  });

  it("conta sem pedido nem mínimo", async () => {
    h.respostas.ligante_conta = { data: [{ ...conta, minimo_t: null }], error: null };
    const r = await lerContas();
    expect(r.ok && r.contas[0]).toMatchObject({ minimoT: null, aCaminhoT: 0, pedidos: [] });
  });

  it("banco sem as tabelas: indisponível, sem quebrar", async () => {
    for (const code of ["42P01", "PGRST205"]) {
      h.respostas.ligante_conta = { data: null, error: { code, message: "relation does not exist" } };
      expect(await lerContas()).toEqual({ ok: false, indisponivel: true, error: "A conta de ligante ainda não está disponível neste banco. Peça a atualização do banco." });
    }
  });

  it("outro erro de leitura não vira falso vazio", async () => {
    h.respostas.ligante_conta = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await lerContas()).toEqual({ ok: false, indisponivel: false, error: "Não foi possível carregar as contas de ligante. Atualize a página." });
  });
});
