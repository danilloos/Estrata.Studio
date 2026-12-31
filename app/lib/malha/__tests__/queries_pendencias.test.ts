import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

type Resposta = { data: unknown[] | null; error: unknown };
// Resposta por tabela e por projeto; o que não for declarado vem vazio e sem erro.
let respostas: Record<string, Record<string, Resposta>> = {};
// Linhas da tabela `projeto` (lida direto pelo client RLS, ordenada por nome).
let projetos: unknown[] = [];
// Leitura de `projeto` falha (T-192a): a função devolve null, não lista vazia.
let falhaProjetos = false;
// Linhas de `assinatura_pendencias` (0259).
let assinatura: Resposta = { data: [], error: null };
// Tabela cuja leitura lança exceção para o projeto indicado (simula falha inesperada).
let lanca: { tabela: string; projetoId: string } | null = null;
const VAZIO: Resposta = { data: [], error: null };
const FALHA: Resposta = { data: null, error: { message: "boom" } };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async () => assinatura,
    from: (tabela: string) => {
      let projetoId = "";
      const resposta = (): Resposta => {
        if (tabela === "projeto") return falhaProjetos ? FALHA : { data: projetos, error: null };
        if (lanca && lanca.tabela === tabela && lanca.projetoId === projetoId) throw new Error("inesperado");
        return respostas[tabela]?.[projetoId] ?? VAZIO;
      };
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (_col: string, v: string) => {
          projetoId = v;
          return chain;
        },
        is: () => chain,
        // projeto/lotes/obras terminam em .order() (thenable); marcos terminam em .range().
        range: async () => resposta(),
        order: () => Object.assign(chain, { then: (ok: (r: Resposta) => unknown) => ok(resposta()) }),
      };
      return chain;
    },
  }),
}));

import { logger } from "@/lib/logger";
import { pendenciasDeImplantacao } from "../queries";

const marco = { rodovia: "BR-116", km: 10, rodovia_coincidente: null, km_coincidente: null, longitude: -40, latitude: -10 };
const lote = { id: "l1", codigo: "L1", descricao: "", lote_faixa: [{ id: "f1", rodovia: "BR-116", km_inicial: 0, km_final: 20 }] };

const proj = (id: string, nome: string, extra: Record<string, unknown> = {}) => ({
  id,
  nome,
  status: "ativo",
  excluido_em: null,
  ...extra,
});

beforeEach(() => {
  respostas = {};
  projetos = [];
  falhaProjetos = false;
  assinatura = { data: [], error: null };
  lanca = null;
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
});

describe("T-168b pendenciasDeImplantacao — erro não é vazio (§4)", () => {
  it("sem concessões devolve lista vazia", async () => {
    projetos = [];
    expect(await pendenciasDeImplantacao()).toEqual([]);
  });

  it("T-192a: erro na leitura de projeto devolve null, nunca lista vazia", async () => {
    falhaProjetos = true;
    expect(await pendenciasDeImplantacao()).toBeNull();
    expect(logger.warn).toHaveBeenCalledWith(
      { err: { message: "boom" } },
      "[malha.pendenciasDeImplantacao] projetos"
    );
  });

  it("concessão sem marcos (leitura ok) é verificada e acusa sem_malha", async () => {
    projetos = [proj("p1", "Alfa")];
    const [r] = (await pendenciasDeImplantacao())!;
    expect(r).toMatchObject({ id: "p1", nome: "Alfa", verificado: true });
    expect(r.verificado && r.pendencias.map((p) => p.tipo)).toContain("sem_malha");
  });

  it("erro na leitura de marcos NÃO vira sem_malha: verificado=false", async () => {
    projetos = [proj("p1", "Alfa")];
    respostas.malha_marco = { p1: FALHA };
    const [r] = (await pendenciasDeImplantacao())!;
    expect(r).toEqual({ id: "p1", nome: "Alfa", verificado: false });
    expect(logger.warn).toHaveBeenCalledWith({ projetoId: "p1" }, "[malha.pendenciasDeImplantacao] leitura falhou");
  });

  it("erro na leitura de lotes → verificado=false", async () => {
    projetos = [proj("p1", "Alfa")];
    respostas.malha_marco = { p1: { data: [marco], error: null } };
    respostas.lote_concessao = { p1: FALHA };
    expect(await pendenciasDeImplantacao()).toEqual([{ id: "p1", nome: "Alfa", verificado: false }]);
  });

  it("erro na leitura de obras → verificado=false", async () => {
    projetos = [proj("p1", "Alfa")];
    respostas.malha_marco = { p1: { data: [marco], error: null } };
    respostas.lote_concessao = { p1: { data: [lote], error: null } };
    respostas.obra = { p1: FALHA };
    expect(await pendenciasDeImplantacao()).toEqual([{ id: "p1", nome: "Alfa", verificado: false }]);
  });

  it("duas concessões preservam a ordem; falha numa não contamina a outra", async () => {
    projetos = [proj("p1", "Alfa"), proj("p2", "Beta")];
    respostas.malha_marco = { p1: FALHA, p2: { data: [marco], error: null } };
    const r = (await pendenciasDeImplantacao())!;
    expect(r.map((c) => [c.id, c.verificado])).toEqual([
      ["p1", false],
      ["p2", true],
    ]);
  });

  it("0259: obra sem laboratório e laboratório sem responsável entram só na concessão deles", async () => {
    projetos = [proj("p1", "Alfa"), proj("p2", "Beta")];
    assinatura = {
      data: [
        { projeto_id: "p1", obras_sem_laboratorio: 2, laboratorios_sem_responsavel: [{ id: "lab1", nome: "Lab Exemplo" }] },
        { projeto_id: "p2", obras_sem_laboratorio: 0, laboratorios_sem_responsavel: [] },
      ],
      error: null,
    };
    const [a, b] = (await pendenciasDeImplantacao())!;
    expect(a.verificado && a.pendencias.slice(-2)).toEqual([
      { tipo: "obra_sem_laboratorio", etapa: null, quantidade: 2 },
      { tipo: "laboratorio_sem_responsavel", etapa: null, laboratorios: [{ id: "lab1", nome: "Lab Exemplo" }] },
    ]);
    expect(b.verificado && b.pendencias.map((p) => p.tipo)).toEqual(["sem_malha"]);
  });

  it("0259: falha na leitura da assinatura não vira 'configuração completa'", async () => {
    projetos = [proj("p1", "Alfa")];
    assinatura = FALHA;
    expect(await pendenciasDeImplantacao()).toEqual([{ id: "p1", nome: "Alfa", verificado: false }]);
  });

  it("concessão encerrada não aparece", async () => {
    projetos = [proj("p1", "Alfa", { status: "encerrado" }), proj("p2", "Beta")];
    const r = (await pendenciasDeImplantacao())!;
    expect(r.map((c) => c.id)).toEqual(["p2"]);
  });

  it("concessão excluída (excluido_em) não aparece", async () => {
    projetos = [proj("p1", "Alfa", { excluido_em: "2026-10-01T00:00:00Z" }), proj("p2", "Beta")];
    const r = (await pendenciasDeImplantacao())!;
    expect(r.map((c) => c.id)).toEqual(["p2"]);
  });

  it("exceção lançada numa leitura isola a concessão: verificado=false, a outra segue", async () => {
    projetos = [proj("p1", "Alfa"), proj("p2", "Beta")];
    respostas.malha_marco = { p2: { data: [marco], error: null } };
    lanca = { tabela: "lote_concessao", projetoId: "p1" };
    const r = (await pendenciasDeImplantacao())!;
    expect(r.map((c) => [c.id, c.verificado])).toEqual([
      ["p1", false],
      ["p2", true],
    ]);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ projetoId: "p1", err: expect.any(Error) }),
      "[malha.pendenciasDeImplantacao] exceção"
    );
  });
});
