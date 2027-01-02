// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";

// Banco de mentira em memória: cada tabela é uma lista de linhas; `eq`, `is` e `in` filtram de verdade.
const h = vi.hoisted(() => ({
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  erros: {} as Record<string, { code?: string; message: string }>,
  inseridos: [] as { tabela: string; row: Record<string, unknown> }[],
  filtros: [] as { c: string; op: string; v: string }[],
  ordens: [] as unknown[][],
  seq: 0,
  rpc: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  // Lista de CNPJ aceitos (`null` = a leitura falhou) e pedidos em aberto da obra: módulos de outras tarefas, aqui de mentira.
  aceitos: vi.fn(),
  abertos: [] as Record<string, unknown>[],
  lerPedidos: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/cnpj_aceito/queries", () => ({ listarCnpjAceitos: () => h.aceitos() }));
vi.mock("@/lib/ligante_conta/queries", () => ({ lerPedidosEmAberto: (...a: unknown[]) => h.lerPedidos(...a) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: (nome: string, args: unknown) => (nome === "current_tenant_id" ? { data: null } : h.rpc(nome, args)),
    from: (nome: string) => tabela(nome),
    storage: { from: () => ({ upload: h.upload, remove: h.remove }) },
  }),
}));

function tabela(nome: string) {
  const filtros: ((r: Record<string, unknown>) => boolean)[] = [];
  let insercao: Record<string, unknown> | null = null;
  const resolver = (modo: "lista" | "uma") => {
    const erro = h.erros[nome];
    if (erro) return { data: null, error: erro };
    if (insercao) {
      const row = { id: `novo-${++h.seq}`, ...insercao };
      (h.tabelas[nome] ??= []).push(row);
      h.inseridos.push({ tabela: nome, row });
      return { data: modo === "lista" ? [row] : row, error: null };
    }
    const rows = (h.tabelas[nome] ?? []).filter((r) => filtros.every((f) => f(r)));
    return { data: modo === "lista" ? rows : (rows[0] ?? null), error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (c: string, v: unknown) => (filtros.push((r) => r[c] === v), b),
    is: (c: string, v: unknown) => (filtros.push((r) => (r[c] ?? null) === v), b),
    // Só o operador `match` (expressão regular do PostgREST) é imitado.
    filter: (c: string, op: string, v: string) => (
      h.filtros.push({ c, op, v }),
      filtros.push((r) => op === "match" && new RegExp(v).test(String(r[c] ?? ""))),
      b
    ),
    in: (c: string, vs: unknown[]) => (filtros.push((r) => vs.includes(r[c])), b),
    limit: () => b,
    order: (...a: unknown[]) => (h.ordens.push(a), b),
    insert: (row: Record<string, unknown>) => ((insercao = row), b),
    maybeSingle: async () => resolver("uma"),
    single: async () => resolver("uma"),
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(resolver("lista")).then(res, rej),
  };
  return b;
}

import { montarChave, nfeXml, CNPJ_EMITENTE, CNPJ_DESTINATARIO } from "@/lib/domain/nfe/__tests__/exemplo";
import { pdfSoImagem } from "./pdf_exemplo";
import { analisarArquivoNfe, gravarArquivoNfe } from "../importar";
import {
  MSG_CONFIRMAR_DESTINATARIO,
  MSG_DESTINATARIO_SEM_CNPJ,
  MSG_JA_LANCADA_POR_ARQUIVO,
  MSG_LISTA_CNPJ_VAZIA,
  msgDestinatarioFora,
  msgEmitenteSemCadastro,
  msgFornecedorNaoHomologado,
  msgSemPedidoEmAberto,
} from "@/lib/nfe/schema";

const OBRA = "obra-1";
const OUTRA_OBRA = "obra-2";
const LIG = "00000000-0000-0000-0000-0000000000a1";
const USINA = "00000000-0000-0000-0000-0000000000a2";
const TANQUE = "00000000-0000-0000-0000-0000000000a3";
const FORN = "00000000-0000-0000-0000-0000000000a4";
const LOCAL = "00000000-0000-0000-0000-0000000000a5";
const PED = "00000000-0000-0000-0000-0000000000d1";
const PED2 = "00000000-0000-0000-0000-0000000000d2";
const N1 = "00000000-0000-0000-0000-0000000000b1";
const N2 = "00000000-0000-0000-0000-0000000000b2";
const CHAVE = montarChave();
const NOME_EMITENTE = "Distribuidora Exemplo de Ligantes Ltda";
const NOME_DESTINATARIO = "Concessionaria Exemplo";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const xml = (o: Parameters<typeof nfeXml>[0] = {}) => Buffer.from(nfeXml(o), "utf-8");

/** Pedido em aberto, como `lerPedidosEmAberto` devolve. */
function pedido(o: Record<string, unknown> = {}) {
  return {
    id: PED,
    numero: 7,
    obraId: OBRA,
    fornecedorId: FORN,
    fornecedorNome: "Distribuidora Exemplo",
    usinaId: USINA,
    usinaNome: "Usina Alfa",
    liganteId: LIG,
    liganteNome: "CAP 50/70",
    quantidadeT: 100,
    recebidoT: 0,
    aCaminhoT: 0,
    faltaT: 100,
    situacao: "pedido",
    aCaminhoSemNota: false,
    ...o,
  };
}

const aceito = (o: Record<string, unknown> = {}) => ({ id: "c1", cnpj: CNPJ_DESTINATARIO, razao_social: NOME_DESTINATARIO, criado_em: "2026-12-01T00:00:00Z", ...o });

/** Nota já gravada, como volta do banco. */
function gravada(p: Record<string, unknown> = {}) {
  return {
    id: N1,
    obra_id: OBRA,
    numero: "1234",
    data_nf: "2026-12-15",
    quantidade_t: 30.5,
    status: "rascunho",
    chave_acesso: CHAVE,
    serie: "1",
    emitente_cnpj: CNPJ_EMITENTE,
    ...p,
  };
}

const fornecedor = (o: Record<string, unknown> = {}) => ({ id: FORN, nome: "Distribuidora Exemplo", cnpj: CNPJ_EMITENTE, ativo: true, homologado_ligante: true, ...o });

function base() {
  h.tabelas = {
    app_user: [{ id: "u1", tenant_id: "t1" }],
    ligante: [{ id: LIG }],
    usina: [{ id: USINA }],
    usina_obra: [{ usina_id: USINA, obra_id: OBRA }],
    tanque_ligante: [{ id: TANQUE, obra_id: OBRA }],
    local_entrega: [{ id: LOCAL, obra_id: OBRA }],
    fornecedor: [fornecedor()],
    nota_fiscal: [],
    anexo: [],
  };
  h.abertos = [pedido()];
}

beforeEach(() => {
  vi.clearAllMocks();
  h.erros = {};
  h.inseridos = [];
  h.filtros = [];
  h.ordens = [];
  h.seq = 0;
  base();
  h.rpc.mockResolvedValue({ data: "nota-nova", error: null });
  h.upload.mockResolvedValue({ data: { path: "x" }, error: null });
  h.remove.mockResolvedValue({ data: [], error: null });
  h.aceitos.mockResolvedValue([aceito()]);
  // Imita o filtro do módulo real: sem lista de fornecedores, todos os pedidos; com lista, só os deles (lista vazia, nenhum).
  h.lerPedidos.mockImplementation(async (_obra: string, ids?: readonly string[]) => ({
    ok: true,
    pedidos: h.abertos.filter((p) => !ids || ids.includes(p.fornecedorId as string)),
  }));
});

describe("analisarArquivoNfe", () => {
  it("arquivo recusado pela leitura volta a frase da leitura", async () => {
    const r = await analisarArquivoNfe(OBRA, Buffer.from("isto nao e nota"), "lixo.txt");
    expect(r).toEqual({ ok: false, error: expect.stringContaining("PDF nem XML") });
  });

  it("nota nova: sem repetida, com fornecedor homologado, pedido em aberto, destinatário aceito e o hash do arquivo", async () => {
    const bytes = xml();
    const r = await analisarArquivoNfe(OBRA, bytes, "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.hash).toBe(sha(bytes));
    expect(r.tipo).toBe("xml");
    expect(r.soImagem).toBe(false);
    expect(r.nota.cabecalho.chave_acesso).toBe(CHAVE);
    expect(r.repetida).toBeNull();
    expect(r.fornecedor).toEqual({ id: FORN, nome: "Distribuidora Exemplo", homologado: true });
    expect(r.pedidos.map((p) => p.id)).toEqual([PED]);
    expect(r.destinatario).toMatchObject({ situacao: "aceito", cnpj: CNPJ_DESTINATARIO, nomeNaLista: NOME_DESTINATARIO });
    expect(r.bloqueio).toBeNull();
    expect(r.avisos).toEqual([]);
    expect(r.arquivo).toBe("nota.xml");
  });

  it("repetida por chave de acesso (no cliente, mesmo em outra obra), com as diferenças", async () => {
    h.tabelas.nota_fiscal = [gravada({ obra_id: OUTRA_OBRA, serie: "2" })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({
      id: N1,
      criterio: "chave",
      naObraAtiva: false,
      diferencas: [{ campo: "serie", arquivo: "1", gravado: "2" }],
    });
  });

  it("repetida: segue para completar, só confere o destinatário e não lê pedidos", async () => {
    h.tabelas.nota_fiscal = [gravada()];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N1 });
    expect(r.destinatario).toMatchObject({ situacao: "aceito" });
    expect(r.pedidos).toEqual([]);
    expect(r.bloqueio).toBeNull();
    expect(h.lerPedidos).not.toHaveBeenCalled();
  });

  it("repetida com destinatário fora da lista: a linha traz a frase que impede completar", async () => {
    h.tabelas.nota_fiscal = [gravada()];
    h.aceitos.mockResolvedValue([aceito({ cnpj: "99999999000199" })]);
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N1 });
    expect(r.bloqueio).toBe(msgDestinatarioFora("11.444.777/0001-61"));
  });

  it("repetida por número e CNPJ na obra (a nota gravada não tem chave)", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N1, criterio: "numero_cnpj", naObraAtiva: true });
  });

  it("a repetida leva a origem da nota gravada (arquivo ou digitada)", async () => {
    h.tabelas.nota_fiscal = [gravada({ origem: "xml" })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N1, origem: "xml" });
    h.tabelas.nota_fiscal = [gravada({ origem: "manual" })];
    const m = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!m.ok) throw new Error(m.error);
    expect(m.repetida).toMatchObject({ id: N1, origem: "manual" });
  });

  it("repetida por número com CNPJ vazio (nota digitada à mão)", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, emitente_cnpj: null, serie: null })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N1, criterio: "numero_sem_cnpj", diferencas: [] });
  });

  it("A1: nota digitada com zeros à esquerda ('001234') é a mesma nota do arquivo (1234), por CNPJ e sem CNPJ", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, numero: "001234" })];
    const com = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!com.ok) throw new Error(com.error);
    expect(com.repetida).toMatchObject({ id: N1, criterio: "numero_cnpj" });

    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, numero: "000001234", emitente_cnpj: null })];
    const sem = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!sem.ok) throw new Error(sem.error);
    expect(sem.repetida).toMatchObject({ id: N1, criterio: "numero_sem_cnpj" });
  });

  it("A1: a expressão leva só dígitos e não casa número diferente (12340, 01235, 234)", async () => {
    h.tabelas.nota_fiscal = [
      gravada({ id: "x1", chave_acesso: null, numero: "12340" }),
      gravada({ id: "x2", chave_acesso: null, numero: "01235" }),
      gravada({ id: "x3", chave_acesso: null, numero: "234" }),
    ];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toBeNull();
    expect(h.filtros).toContainEqual({ c: "numero", op: "match", v: "^0*1234$" });
    for (const f of h.filtros) expect(f.v).toMatch(/^\^0\*\d+\$$/);
  });

  it("A1: mais de uma nota casa: fica a mais antiga (ordem por criado_em crescente) e não quebra", async () => {
    h.tabelas.nota_fiscal = [
      gravada({ id: N1, chave_acesso: null, numero: "1234" }),
      gravada({ id: N2, chave_acesso: null, numero: "01234" }),
    ];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N1 });
    expect(h.ordens).toContainEqual(["criado_em", { ascending: true }]);
  });

  it("M1: nota digitada sem CNPJ de OUTRO fornecedor não é a repetida (e criar segue)", async () => {
    h.tabelas.fornecedor = [fornecedor({ id: "f-outro", nome: "Outro Fornecedor", cnpj: "99.999.999/0001-99" }), fornecedor()];
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, emitente_cnpj: null, fornecedor_id: "f-outro" })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toBeNull();
    const g = await gravar();
    expect(g).toMatchObject({ ok: true, acao: "criar" });
  });

  it("M1: fornecedor sem CNPJ cadastrado, com o mesmo CNPJ (com máscara) ou sem fornecedor segue repetida", async () => {
    for (const forn of [
      fornecedor({ nome: "Sem CNPJ", cnpj: null }),
      fornecedor({ nome: "Mesmo", cnpj: "11.222.333/0001-81" }),
    ]) {
      h.tabelas.fornecedor = [forn];
      h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, emitente_cnpj: null, fornecedor_id: FORN })];
      const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
      if (!r.ok) throw new Error(r.error);
      expect(r.repetida).toMatchObject({ id: N1, criterio: "numero_sem_cnpj" });
    }
  });

  it("M1: com duas digitadas, a primeira de outro fornecedor, vale a outra", async () => {
    h.tabelas.fornecedor = [fornecedor({ nome: "Outro", cnpj: "99999999000199" })];
    h.tabelas.nota_fiscal = [
      gravada({ id: N1, chave_acesso: null, emitente_cnpj: null, fornecedor_id: FORN }),
      gravada({ id: N2, chave_acesso: null, emitente_cnpj: null, fornecedor_id: null }),
    ];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toMatchObject({ id: N2 });
  });

  it("mesmo número em outra obra e sem chave igual não é repetida", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, obra_id: OUTRA_OBRA }), gravada({ id: "n2", chave_acesso: null, emitente_cnpj: "99999999000199" })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.repetida).toBeNull();
  });

  it("fornecedor achado pelo CNPJ, mesmo cadastrado com máscara", async () => {
    h.tabelas.fornecedor = [
      fornecedor({ id: "f0", nome: "Outra", cnpj: "99999999000199" }),
      fornecedor({ nome: "Distribuidora", cnpj: "11.222.333/0001-81" }),
    ];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.fornecedor).toEqual({ id: FORN, nome: "Distribuidora", homologado: true });
  });

  it("emitente sem cadastro bloqueia a linha e não cria fornecedor", async () => {
    h.tabelas.fornecedor = [fornecedor({ id: "f0", nome: "Outra", cnpj: "99999999000199" })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.fornecedor).toBeNull();
    expect(r.pedidos).toEqual([]);
    expect(r.bloqueio).toBe(msgEmitenteSemCadastro("11.222.333/0001-81"));
    expect(h.inseridos.filter((i) => i.tabela === "fornecedor")).toHaveLength(0);
  });

  it("fornecedor sem CNPJ no cadastro não é achado pelo nome do emitente", async () => {
    h.tabelas.fornecedor = [fornecedor({ nome: "  distribuidora exemplo de ligantes LTDA", cnpj: null })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.fornecedor).toBeNull();
    expect(r.bloqueio).toBe(msgEmitenteSemCadastro("11.222.333/0001-81"));
  });

  it("fornecedor não homologado bloqueia e não lê pedidos dele", async () => {
    h.tabelas.fornecedor = [fornecedor({ homologado_ligante: false })];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.fornecedor).toEqual({ id: FORN, nome: "Distribuidora Exemplo", homologado: false });
    expect(r.pedidos).toEqual([]);
    expect(r.bloqueio).toBe(msgFornecedorNaoHomologado("Distribuidora Exemplo"));
    expect(h.lerPedidos).toHaveBeenCalledWith(OBRA, []);
  });

  it("dois fornecedores com o mesmo CNPJ: só o homologado entra na busca de pedidos", async () => {
    h.tabelas.fornecedor = [fornecedor({ id: "f-nao", homologado_ligante: false }), fornecedor()];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.fornecedor).toMatchObject({ id: FORN, homologado: true });
    expect(h.lerPedidos).toHaveBeenCalledWith(OBRA, [FORN]);
  });

  it("sem pedido em aberto bloqueia com o nome do fornecedor", async () => {
    h.abertos = [];
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.pedidos).toEqual([]);
    expect(r.bloqueio).toBe(msgSemPedidoEmAberto("Distribuidora Exemplo"));
  });

  it("um pedido em aberto vem na linha; vários vêm todos", async () => {
    const um = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!um.ok) throw new Error(um.error);
    expect(um.pedidos).toHaveLength(1);

    h.abertos = [pedido(), pedido({ id: PED2, numero: 8 })];
    const varios = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!varios.ok) throw new Error(varios.error);
    expect(varios.pedidos.map((p) => p.id)).toEqual([PED, PED2]);
    expect(varios.bloqueio).toBeNull();
  });

  it("falha ao ler os pedidos não vira lista vazia: volta a frase da leitura", async () => {
    h.lerPedidos.mockResolvedValue({ ok: false, error: "Não foi possível ler os pedidos." });
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    expect(r).toEqual({ ok: false, error: "Não foi possível ler os pedidos." });
  });

  it("lista de CNPJ vazia bloqueia com a frase da lista vazia", async () => {
    h.aceitos.mockResolvedValue([]);
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.destinatario?.situacao).toBe("lista_vazia");
    expect(r.bloqueio).toBe(MSG_LISTA_CNPJ_VAZIA);
  });

  it("falha ao ler a lista de CNPJ aceitos não vira lista vazia: nada foi alterado", async () => {
    h.aceitos.mockResolvedValue(null);
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    expect(r).toEqual({ ok: false, error: expect.stringContaining("Nada foi alterado") });
  });

  it("destinatário fora da lista bloqueia com o CNPJ da nota", async () => {
    h.aceitos.mockResolvedValue([aceito({ cnpj: "99999999000199" })]);
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.destinatario?.situacao).toBe("fora_da_lista");
    expect(r.bloqueio).toBe(msgDestinatarioFora("11.444.777/0001-61"));
  });

  it("nota sem CNPJ de destinatário (pessoa física ou sem o grupo) bloqueia", async () => {
    for (const destinatario of ["ausente", "cpf"] as const) {
      const r = await analisarArquivoNfe(OBRA, xml({ destinatario }), "nota.xml");
      if (!r.ok) throw new Error(r.error);
      expect(r.destinatario?.situacao).toBe("sem_cnpj");
      expect(r.bloqueio).toBe(MSG_DESTINATARIO_SEM_CNPJ);
    }
  });

  it("razão social diferente não bloqueia: a linha traz os dois textos para a pessoa confirmar", async () => {
    h.aceitos.mockResolvedValue([aceito({ razao_social: "Outra Razao Social Ltda" })]);
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.destinatario).toMatchObject({ situacao: "nome_diferente", nomeNaNota: NOME_DESTINATARIO, nomeNaLista: "Outra Razao Social Ltda" });
    expect(r.bloqueio).toBeNull();
  });

  it("a ordem do bloqueio: destinatário antes do emitente, emitente antes do fornecedor", async () => {
    h.aceitos.mockResolvedValue([]);
    h.tabelas.fornecedor = [];
    const destino = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    if (!destino.ok) throw new Error(destino.error);
    expect(destino.bloqueio).toBe(MSG_LISTA_CNPJ_VAZIA);

    h.aceitos.mockResolvedValue([aceito()]);
    const semCnpj = await analisarArquivoNfe(OBRA, xml({ emitenteSemCnpj: true }), "nota.xml");
    if (!semCnpj.ok) throw new Error(semCnpj.error);
    expect(semCnpj.bloqueio).toBe("Não deu para ler o CNPJ do emitente. Lance a nota à mão.");
  });

  it("homologação e nota sem protocolo não recusam: cada caso leva um aviso", async () => {
    const r = await analisarArquivoNfe(OBRA, xml({ tpAmb: "2", cStat: false }), "nota.xml");
    if (!r.ok) throw new Error(r.error);
    expect(r.avisos).toHaveLength(2);
    expect(r.avisos.join(" ")).toMatch(/homologação/i);
    expect(r.avisos.join(" ")).toMatch(/autoriza/i);
  });

  it("PDF só de imagem: nota vazia, sem conferir destinatário nem bloquear, nenhuma busca de repetida ou de pedido", async () => {
    const r = await analisarArquivoNfe(OBRA, await pdfSoImagem(), "scan.pdf");
    if (!r.ok) throw new Error(r.error);
    expect(r.soImagem).toBe(true);
    expect(r.repetida).toBeNull();
    expect(r.destinatario).toBeNull();
    expect(r.bloqueio).toBeNull();
    expect(r.fornecedor).toBeNull();
    expect(r.pedidos).toEqual([]);
    expect(h.aceitos).not.toHaveBeenCalled();
    expect(h.lerPedidos).not.toHaveBeenCalled();
    expect(r.camposNaoLidos).toContain("chave_acesso");
    expect(r.avisos.join(" ")).toMatch(/preencha/i);
  });

  it("erro ao consultar o banco não vira nota nova", async () => {
    h.erros.nota_fiscal = { code: "XX000", message: "falha" };
    const r = await analisarArquivoNfe(OBRA, xml(), "nota.xml");
    expect(r).toEqual({ ok: false, error: expect.stringContaining("Nada foi alterado") });
  });
});

function valores(p: Record<string, unknown> = {}) {
  return { acao: "criar" as const, hash: sha(xml()), pedido_id: PED, quantidade_t: 30.5, ...p };
}

async function gravar(p: Record<string, unknown> = {}, bytes: Buffer = xml(), nome = "nota.xml") {
  return gravarArquivoNfe({ obraId: OBRA, userId: "u1", bytes, nome, valores: valores({ hash: sha(bytes), ...p }) as never });
}

const corpoDoRpc = () => (h.rpc.mock.calls[0][1] as { p: { acao: string; obra_id?: string; pedido_id?: string; nota_id?: string; nota: Record<string, unknown>; itens: unknown[] } }).p;

describe("gravarArquivoNfe", () => {
  it("grava a nota nova: sobe o original, chama a função do banco com o pedido e registra o anexo", async () => {
    const r = await gravar({ tanque_id: TANQUE });
    expect(r).toMatchObject({ ok: true, notaId: "nota-nova", acao: "criar" });

    const [caminho, , opcoes] = h.upload.mock.calls[0];
    expect(caminho).toMatch(/^t1\/obra-1\/[0-9a-f-]{36}\/nota\.xml$/);
    expect(opcoes).toMatchObject({ contentType: "application/xml", upsert: false });

    expect(h.rpc.mock.calls[0][0]).toBe("nota_fiscal_gravar_com_pedido");
    const p = corpoDoRpc();
    expect(p).toMatchObject({ acao: "criar", obra_id: OBRA, pedido_id: PED });
    expect(p.nota).toMatchObject({
      numero: "1234",
      data_nf: "2026-12-15",
      quantidade_t: 30.5,
      tanque_id: TANQUE,
      chave_acesso: CHAVE,
      origem: "xml",
      arquivo_sha256: sha(xml()),
      destinatario_cnpj: CNPJ_DESTINATARIO,
      destinatario_nome: NOME_DESTINATARIO,
    });
    // Usina, ligante e fornecedor da nota vêm do pedido, no banco.
    for (const c of ["ligante_id", "usina_id", "fornecedor_id"]) expect(p.nota).not.toHaveProperty(c);
    expect(p.nota).not.toHaveProperty("autorizada");
    expect(p.nota).not.toHaveProperty("homologacao");
    expect(p.nota).not.toHaveProperty("data_chegada");
    expect(p.itens).toHaveLength(1);
    expect(h.lerPedidos).toHaveBeenCalledWith(OBRA, [FORN]);

    const anexo = h.inseridos.find((i) => i.tabela === "anexo")!.row;
    expect(anexo).toMatchObject({ entidade_tipo: "nota_fiscal", entidade_id: "nota-nova", storage_key: caminho, mime: "application/xml", obra_id: OBRA, tenant_id: "t1" });
  });

  it("arquivo reenviado diferente do conferido é recusado, sem subir nem gravar nada", async () => {
    const r = await gravarArquivoNfe({ obraId: OBRA, userId: "u1", bytes: xml(), nome: "nota.xml", valores: valores({ hash: "0".repeat(64) }) as never });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("mudou") });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("criar sem pedido é recusado antes de subir o arquivo", async () => {
    const r = await gravar({ pedido_id: undefined });
    expect(r).toEqual({ ok: false, error: "Escolha o pedido de ligante desta nota." });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("pedido fora da lista do emitente é recusado antes de subir o arquivo", async () => {
    h.abertos = [pedido({ id: PED2, fornecedorId: "outro-fornecedor" })];
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: "Escolha um pedido em aberto deste fornecedor." });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("pedido de fornecedor não homologado é recusado: a lista só considera os homologados do emitente", async () => {
    h.tabelas.fornecedor = [fornecedor({ homologado_ligante: false })];
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: "Escolha um pedido em aberto deste fornecedor." });
    expect(h.lerPedidos).toHaveBeenCalledWith(OBRA, []);
    expect(h.upload).not.toHaveBeenCalled();
  });

  it("emitente sem cadastro recusa antes de subir o arquivo e nunca cria fornecedor", async () => {
    h.tabelas.fornecedor = [];
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: "Escolha um pedido em aberto deste fornecedor." });
    expect(h.inseridos.filter((i) => i.tabela === "fornecedor")).toHaveLength(0);
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("falha ao ler os pedidos na gravação: nada foi alterado, sem subir o arquivo", async () => {
    h.lerPedidos.mockResolvedValue({ ok: false, error: "Não foi possível ler os pedidos." });
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: "Não foi possível ler os pedidos." });
    expect(h.upload).not.toHaveBeenCalled();
  });

  it("falha do banco remove o arquivo enviado", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await gravar();
    expect(r.ok).toBe(false);
    expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]);
    expect(h.inseridos.filter((i) => i.tabela === "anexo")).toHaveLength(0);
  });

  it("falha do banco ao criar a entrega (pedido encerrado) remove o arquivo enviado e mostra a frase do banco", async () => {
    const frase = "Este pedido está encerrado. Escolha outro pedido ou fale com o gestor.";
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: frase } });
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: frase });
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]);
    expect(h.inseridos.filter((i) => i.tabela === "anexo")).toHaveLength(0);
  });

  it("frase do banco fora de FRASES_NOTA_PEDIDO não chega à tela (e o arquivo sai)", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "Frase nova que o app não conhece." } });
    const r = await gravar();
    if (r.ok) throw new Error("devia recusar");
    expect(r.error).not.toContain("Frase nova");
    expect(h.remove).toHaveBeenCalledTimes(1);
  });

  it("23505 (mesma nota em envio simultâneo) vira a frase de nota já lançada e remove o arquivo", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23505", message: "Nota repetida: a chave de acesso, ou o número com o CNPJ do emitente, já existe." } });
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: expect.stringContaining("já foi lançada") });
    expect(h.remove).toHaveBeenCalledTimes(1);
  });

  it("42501 e P0002 ao completar viram a mesma frase, que não diz se a nota existe", async () => {
    h.tabelas.nota_fiscal = [gravada()];
    const frases: string[] = [];
    for (const code of ["42501", "P0002"]) {
      h.rpc.mockResolvedValue({ data: null, error: { code, message: code === "P0002" ? "Nota não encontrada." : "Sem permissão." } });
      const r = await gravar({ acao: "completar", nota_id: N1 });
      if (r.ok) throw new Error("devia recusar");
      frases.push(r.error);
    }
    expect(frases[0]).toBe(frases[1]);
    expect(frases[0]).not.toMatch(/não existe|não encontrada/i);
  });

  it("completar uma nota que a pessoa não vê volta a mesma frase de recusa, sem chamar o banco", async () => {
    h.tabelas.nota_fiscal = [];
    const recusa = await gravar({ acao: "completar", nota_id: N1 });
    h.tabelas.nota_fiscal = [gravada()];
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Sem permissão." } });
    const negada = await gravar({ acao: "completar", nota_id: N1 });
    if (recusa.ok || negada.ok) throw new Error("devia recusar");
    expect(recusa.error).toBe(negada.error);
  });

  it("completar nota que já veio de arquivo é recusado antes de subir o arquivo", async () => {
    for (const origem of ["xml", "pdf"]) {
      h.tabelas.nota_fiscal = [gravada({ origem })];
      const r = await gravar({ acao: "completar", nota_id: N1 });
      expect(r).toEqual({ ok: false, error: MSG_JA_LANCADA_POR_ARQUIVO });
    }
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("completar só vale para a nota que o arquivo identifica", async () => {
    h.tabelas.nota_fiscal = [gravada(), gravada({ id: N2, numero: "77", chave_acesso: null, emitente_cnpj: null })];
    const r = await gravar({ acao: "completar", nota_id: N2 });
    expect(r.ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("completar grava pela função do banco: sem pedido, com o fornecedor homologado do CNPJ e o destinatário do arquivo", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null })];
    h.rpc.mockResolvedValue({ data: N1, error: null });
    const r = await gravar({ acao: "completar", nota_id: N1, pedido_id: undefined });
    expect(r).toMatchObject({ ok: true, notaId: N1, acao: "completar" });
    expect(h.rpc.mock.calls[0][0]).toBe("nota_fiscal_gravar_com_pedido");
    const p = corpoDoRpc();
    expect(p).toMatchObject({ acao: "completar", nota_id: N1 });
    expect(p).not.toHaveProperty("obra_id");
    expect(p).not.toHaveProperty("pedido_id");
    expect(p.nota).toMatchObject({ fornecedor_id: FORN, destinatario_cnpj: CNPJ_DESTINATARIO });
    expect(h.lerPedidos).not.toHaveBeenCalled();
  });

  it("completar não manda fornecedor se o do CNPJ não é homologado", async () => {
    h.tabelas.fornecedor = [fornecedor({ homologado_ligante: false })];
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null })];
    h.rpc.mockResolvedValue({ data: N1, error: null });
    await gravar({ acao: "completar", nota_id: N1, pedido_id: undefined });
    expect(corpoDoRpc().nota).not.toHaveProperty("fornecedor_id");
  });

  it("completar com razão social diferente não grava sem a confirmação e grava com ela", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null })];
    h.aceitos.mockResolvedValue([aceito({ razao_social: "Outra Razao Social Ltda" })]);
    h.rpc.mockResolvedValue({ data: N1, error: null });
    const sem = await gravar({ acao: "completar", nota_id: N1, pedido_id: undefined });
    expect(sem).toEqual({ ok: false, error: MSG_CONFIRMAR_DESTINATARIO });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();

    const com = await gravar({ acao: "completar", nota_id: N1, pedido_id: undefined, destinatario_confirmado: true });
    expect(com).toMatchObject({ ok: true, notaId: N1, acao: "completar" });
    expect(corpoDoRpc().nota).toMatchObject({ destinatario_cnpj: CNPJ_DESTINATARIO });
  });

  it("completar também confere o destinatário: fora da lista recusa antes de subir o arquivo", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null })];
    h.aceitos.mockResolvedValue([aceito({ cnpj: "99999999000199" })]);
    const r = await gravar({ acao: "completar", nota_id: N1, pedido_id: undefined });
    expect(r).toEqual({ ok: false, error: msgDestinatarioFora("11.444.777/0001-61") });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("criar nota que já existe (digitada à mão, sem CNPJ) é recusado antes de subir o arquivo", async () => {
    h.tabelas.nota_fiscal = [gravada({ chave_acesso: null, emitente_cnpj: null })];
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: expect.stringContaining("já foi lançada") });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["tanque", { tanque_id: "00000000-0000-0000-0000-0000000000ff" }, "tanque"],
    ["local de entrega", { local_entrega_id: "00000000-0000-0000-0000-0000000000ff" }, "local"],
  ])("id de %s que a pessoa não lê é recusado", async (_n, extra, palavra) => {
    const r = await gravar(extra);
    if (r.ok) throw new Error("devia recusar");
    expect(r.error.toLowerCase()).toContain(palavra);
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("ligante, usina e fornecedor enviados no corpo são ignorados: o banco tira do pedido", async () => {
    const r = await gravar({ ligante_id: "x", usina_id: "y", fornecedor_id: "z", tanque_id: TANQUE });
    expect(r.ok).toBe(true);
    for (const c of ["ligante_id", "usina_id", "fornecedor_id"]) expect(corpoDoRpc().nota).not.toHaveProperty(c);
  });

  it("B10: tanque e local de outra obra do mesmo cliente são recusados com a frase de 'não encontrado'", async () => {
    const OUTRO = "00000000-0000-0000-0000-0000000000c1";
    h.tabelas.tanque_ligante.push({ id: OUTRO, obra_id: OUTRA_OBRA });
    h.tabelas.local_entrega.push({ id: OUTRO, obra_id: OUTRA_OBRA });
    for (const [extra, palavra] of [
      [{ tanque_id: OUTRO }, "tanque"],
      [{ local_entrega_id: OUTRO }, "local"],
    ] as const) {
      const r = await gravar(extra);
      if (r.ok) throw new Error("devia recusar");
      expect(r.error.toLowerCase()).toContain(palavra);
      expect(r.error).toContain("não encontrad");
    }
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
    const certo = await gravar({ tanque_id: TANQUE, local_entrega_id: LOCAL });
    expect(certo.ok).toBe(true);
  });

  it("destinatário fora da lista recusa antes de subir o arquivo", async () => {
    h.aceitos.mockResolvedValue([aceito({ cnpj: "99999999000199" })]);
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: msgDestinatarioFora("11.444.777/0001-61") });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("lista de CNPJ aceitos vazia e nota sem CNPJ de destinatário recusam com a frase certa", async () => {
    h.aceitos.mockResolvedValue([]);
    expect(await gravar()).toEqual({ ok: false, error: MSG_LISTA_CNPJ_VAZIA });
    h.aceitos.mockResolvedValue([aceito()]);
    const sem = xml({ destinatario: "ausente" });
    expect(await gravar({}, sem)).toEqual({ ok: false, error: MSG_DESTINATARIO_SEM_CNPJ });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("falha ao ler a lista de CNPJ aceitos recusa sem subir o arquivo", async () => {
    h.aceitos.mockResolvedValue(null);
    const r = await gravar();
    expect(r).toEqual({ ok: false, error: expect.stringContaining("Nada foi alterado") });
    expect(h.upload).not.toHaveBeenCalled();
  });

  it("razão social diferente não grava sem a confirmação e grava com ela", async () => {
    h.aceitos.mockResolvedValue([aceito({ razao_social: "Outra Razao Social Ltda" })]);
    const sem = await gravar();
    expect(sem).toEqual({ ok: false, error: MSG_CONFIRMAR_DESTINATARIO });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();

    const com = await gravar({ destinatario_confirmado: true });
    expect(com).toMatchObject({ ok: true, acao: "criar" });
    expect(corpoDoRpc().nota).toMatchObject({ destinatario_cnpj: CNPJ_DESTINATARIO, destinatario_nome: NOME_DESTINATARIO });
  });

  it("falha ao registrar o anexo depois de gravar: a nota fica, o arquivo sai e a resposta traz aviso", async () => {
    h.erros.anexo = { code: "XX000", message: "falha" };
    const r = await gravar();
    if (!r.ok) throw new Error(r.error);
    expect(r.avisos.join(" ")).toMatch(/original/i);
    expect(h.remove).toHaveBeenCalledTimes(1);
  });

  it("PDF só de imagem: não confere destinatário, aceita os campos digitados, exige número, data e pedido de qualquer fornecedor homologado", async () => {
    const pdf = await pdfSoImagem();
    const sem = await gravar({}, pdf, "scan.pdf");
    expect(sem).toEqual({ ok: false, error: expect.stringContaining("número") });

    const semPedido = await gravar({ numero: "55", data_nf: "2026-12-01", pedido_id: undefined }, pdf, "scan.pdf");
    expect(semPedido).toEqual({ ok: false, error: "Escolha o pedido de ligante desta nota." });

    const comChave = await gravar({ numero: "55", data_nf: "2026-12-01", chave_acesso: CHAVE, emitente_cnpj: CNPJ_EMITENTE, emitente_nome: "Emitente Digitado Ltda" }, pdf, "scan.pdf");
    expect(comChave.ok).toBe(true);
    const p = corpoDoRpc();
    expect(p.nota).toMatchObject({ numero: "55", data_nf: "2026-12-01", chave_acesso: CHAVE, origem: "pdf", quantidade_t: 30.5 });
    expect(p.nota).not.toHaveProperty("destinatario_cnpj");
    expect(p.itens).toEqual([]);
    expect(h.upload.mock.calls[0][2]).toMatchObject({ contentType: "application/pdf" });
    expect(h.aceitos).not.toHaveBeenCalled();
    expect(h.lerPedidos).toHaveBeenCalledWith(OBRA);
  });

  it("PDF só de imagem: pedido que não está entre os em aberto é recusado antes de subir o arquivo", async () => {
    h.abertos = [];
    const r = await gravar({ numero: "55", data_nf: "2026-12-01" }, await pdfSoImagem(), "scan.pdf");
    expect(r).toEqual({ ok: false, error: "Escolha um pedido em aberto deste fornecedor." });
    expect(h.upload).not.toHaveBeenCalled();
  });

  it("chave digitada com dígito verificador errado é recusada", async () => {
    const pdf = await pdfSoImagem();
    const r = await gravar({ numero: "55", data_nf: "2026-12-01", chave_acesso: CHAVE.slice(0, 43) + (CHAVE.endsWith("0") ? "1" : "0") }, pdf, "scan.pdf");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/chave/i) });
  });

  it("criar exige pedido e quantidade", async () => {
    expect((await gravar({ pedido_id: undefined })).ok).toBe(false);
    expect((await gravar({ quantidade_t: undefined })).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
