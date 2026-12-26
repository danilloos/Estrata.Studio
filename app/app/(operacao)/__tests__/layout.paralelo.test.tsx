import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-219 #17: o layout (operacao) roda em toda tela interna. As leituras que não dependem uma
 * da outra têm de sair juntas (1ª onda), e as que dependem da 1ª saem juntas na 2ª.
 * Cada mock fica pendente até o teste liberar: se uma chamada só começa depois de outra
 * terminar, ela não aparece na onda esperada e o teste falha.
 */
const chamadas: string[] = [];
const liberar = new Map<string, (v: unknown) => void>();

function pendente<T>(nome: string, valor: T): Promise<T> {
  chamadas.push(nome);
  return new Promise<T>((res) => liberar.set(nome, () => res(valor)));
}

const OBRAS = [
  { id: "o1", projeto_id: "p1", projeto_nome: "Concessão", nome: "Obra 1", codigo: "O1", role: "gestor" },
];

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1", email: "u@x.com" }),
  requireActiveObra: async () => "o1",
  ehSoLaboratorio: async () => false,
  podeEscrever: () => pendente("podeEscrever", true),
  listAccessibleObras: () => pendente("listAccessibleObras", OBRAS),
}));
vi.mock("@/lib/tarefa/queries", () => ({ countTarefasAtivasUsuario: () => pendente("countTarefas", 3) }));
vi.mock("@/lib/theme/queries", () => ({ getTenantAccentVars: () => pendente("accentVars", {}) }));
vi.mock("@/lib/platform/queries", () => ({
  getPlatformContexto: () =>
    pendente("platformContexto", {
      isPlatformAdmin: true,
      origem: { id: "a", nome: "VDC" },
      ativo: { id: "c", nome: "116" },
      assumindo: false,
      usuarioNome: "Fulano",
    }),
  listClientesAtivos: () => pendente("listClientes", []),
}));
// T-259: aceite dos Termos já dado (a trava em si tem teste próprio).
vi.mock("@/lib/lgpd/aceite", () => ({ usuarioAceitouVigente: async () => true }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from(tabela: string) {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.in = () => pendente(tabela, { data: [], error: null });
      b.maybeSingle = () => pendente(tabela, { data: tabela === "projeto_membership" ? { role: "gestor" } : { nome: "N" } });
      return b;
    },
  }),
}));
vi.mock("@/components/shell/Shell", () => ({ Shell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/ConnectivityPortal", () => ({ ConnectivityPortal: () => null }));

import OperacaoLayout from "../layout";

const solta = () => new Promise((r) => setTimeout(r, 0));
async function liberarTodas(nomes: string[]) {
  for (const n of nomes) liberar.get(n)?.(undefined);
  await solta();
}

describe("layout (operacao) — leituras em paralelo (T-219 #17)", () => {
  beforeEach(() => {
    chamadas.length = 0;
    liberar.clear();
  });

  it("1ª onda: tudo que não depende de outra leitura sai junto", async () => {
    const execucao = OperacaoLayout({ children: <p>x</p> });
    await solta();
    expect([...chamadas].sort()).toEqual(
      // `accentVars` saiu da lista: a cor de acento vem na leitura do `tenant` (uma ida a menos, mesma onda).
      ["app_user", "countTarefas", "listAccessibleObras", "platformContexto", "podeEscrever", "tenant"].sort()
    );
    await liberarTodas([...liberar.keys()]);
    await liberarTodas([...liberar.keys()]);
    await execucao;
  });

  it("2ª onda: km das faixas, papel na concessão e lista de clientes saem juntos", async () => {
    const execucao = OperacaoLayout({ children: <p>x</p> });
    await solta();
    const onda1 = [...liberar.keys()];
    await liberarTodas(onda1);
    const onda2 = chamadas.filter((c) => !onda1.includes(c));
    expect(onda2.sort()).toEqual(["listClientes", "obra_faixa", "projeto_membership"].sort());
    await liberarTodas([...liberar.keys()]);
    await execucao;
  });
});
