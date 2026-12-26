import { describe, it, expect, vi, beforeEach } from "vitest";

/** T-281 G: dados do seletor rápido entre obras do mesmo trecho homogêneo (TH). */
const h = vi.hoisted(() => ({ obras: [] as Record<string, unknown>[] }));

vi.mock("@/lib/auth", () => ({
  podeEscrever: async () => true,
  listAccessibleObras: async () => h.obras,
}));
vi.mock("@/lib/tarefa/queries", () => ({ countTarefasAtivasUsuario: async () => 0 }));
vi.mock("@/lib/theme/queries", () => ({ getTenantAccentVars: async () => ({}) }));
vi.mock("@/lib/platform/queries", () => ({
  getPlatformContexto: async () => null,
  listClientesAtivos: async () => [],
  tocarAssuncaoAtual: async () => {},
}));
vi.mock("@/lib/lgpd/aceite", () => ({ usuarioAceitouVigente: async () => true }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from(tabela: string) {
      const b: Record<string, unknown> = {};
      // As faixas são lidas na 1ª onda, direto do `select` (sem filtro de concessão); o resto não é lido por aqui.
      const faixas = async () => ({ data: [], error: null });
      b.select = () => (tabela === "obra_faixa" ? lerFaixas() : b);
      b.eq = () => b;
      b.in = faixas;
      const lerFaixas = async () =>
        tabela === "obra_faixa"
          ? {
              data: [
                { obra_id: "o1", ordem: 1, rodovia: "BR-116/BA", km_inicial: 10, km_final: 12 },
                { obra_id: "o2", ordem: 1, rodovia: "BR-116/BA", km_inicial: 12, km_final: 15 },
                { obra_id: "a1", ordem: 1, rodovia: "BA-001", km_inicial: 0.5, km_final: 0.9 },
                { obra_id: "p1", ordem: 1, rodovia: "BA-001", km_inicial: 8, km_final: 9 },
                { obra_id: "p3", ordem: 1, rodovia: "BA-001", km_inicial: 100, km_final: 110 },
                { obra_id: "p4", ordem: 1, rodovia: "BA-001", km_inicial: 74.6, km_final: 80 },
                { obra_id: "a2", ordem: 1, rodovia: "BA-001", km_inicial: 90, km_final: 91 },
                { obra_id: "a3", ordem: 1, rodovia: "BA-001", km_inicial: 20, km_final: 21 },
              ],
              error: null,
            }
          : { data: [], error: null };
      b.maybeSingle = async () => ({ data: { nome: "N", is_tenant_admin: false, logo_url: null, role: "gestor" } });
      return b;
    },
  }),
}));

import { montarContextoShell } from "../contexto";

const USER = { id: "u1", email: "u@x.com" };
const base = { projeto_id: "p1", projeto_nome: "Concessão", role: "gestor" };
const obra = (id: string, extra: Record<string, unknown> = {}) => ({
  id, nome: `Obra ${id}`, codigo: id.toUpperCase(), ...base,
  trecho_homogeneo_id: "th1", trecho_homogeneo_codigo: "TH20", trecho_homogeneo_lote_id: "l1",
  obra_principal_id: null, tipo_catalogo: "recuperacao", ...extra,
});

beforeEach(() => {
  h.obras = [
    obra("o1"),
    obra("o2"),
    obra("a1", { obra_principal_id: "o1", tipo_catalogo: "acessos", nome: "Acesso Norte" }),
    obra("o3", { trecho_homogeneo_id: "th2", trecho_homogeneo_codigo: "TH21" }),
  ];
});

describe("montarContextoShell — trecho homogêneo (T-281 G)", () => {
  it("obra com TH: irmãs do TH com acessos aninhados, ativa marcada e link para o nível do TH", async () => {
    const { topbar } = await montarContextoShell(USER, "o1");
    expect(topbar.trecho).toBeDefined();
    expect(topbar.trecho!.codigo).toBe("TH20");
    expect(topbar.trecho!.href).toBe("/obras?concessao=p1&lote=l1&th=th1");
    expect(topbar.trecho!.obras.map((o) => [o.id, o.ativa])).toEqual([["o1", true], ["o2", false]]);
    expect(topbar.trecho!.obras[0].km).toBe("BR-116/BA km 10,00–12,00");
    // T-282 N3: o acesso ligado também leva o sinal de localização provisória (aqui sem estado = false).
    expect(topbar.trecho!.obras[0].acessos).toEqual([
      { id: "a1", nome: "Acesso Norte", km: "km 0,50–0,90", ativa: false, provisoria: false },
    ]);
    expect(topbar.trecho!.obras[1].acessos).toEqual([]);
  });

  it("obra ativa é acesso: usa o TH da principal e marca o acesso como ativo", async () => {
    const { topbar } = await montarContextoShell(USER, "a1");
    expect(topbar.trecho!.codigo).toBe("TH20");
    expect(topbar.trecho!.obras[0].ativa).toBe(false);
    expect(topbar.trecho!.obras[0].acessos[0].ativa).toBe(true);
  });

  it("acessos não entram na lista por concessão, exceto o acesso ativo", async () => {
    const a = await montarContextoShell(USER, "o1");
    expect(a.topbar.concessoes[0].obras.map((o) => o.id)).toEqual(["o1", "o2", "o3"]);
    const b = await montarContextoShell(USER, "a1");
    expect(b.topbar.concessoes[0].obras.map((o) => o.id)).toEqual(["o1", "o2", "a1", "o3"]);
    expect(b.topbar.concessoes[0].obras.find((o) => o.id === "a1")?.acesso).toBe(true);
  });

  // T-282 (DECISÃO-133/134): o rótulo "Acesso sem obra principal" morreu. Acesso sem principal e
  // sem trecho continua obra própria (sinal `acessoAvulso`); acesso sem principal e com trecho
  // compõe o pacote do trecho.
  it("acesso sem principal e sem trecho entra como obra própria, com o sinal acessoAvulso", async () => {
    h.obras = [
      obra("o1"),
      obra("orf", { tipo_catalogo: "acessos", nome: "Acesso órfão", trecho_homogeneo_id: null, trecho_homogeneo_codigo: null }),
      obra("o9", { trecho_homogeneo_id: "th2", trecho_homogeneo_codigo: "TH21" }),
    ];
    const { topbar } = await montarContextoShell(USER, "o1");
    expect(topbar.concessoes[0].obras.map((o) => [o.id, o.acessoAvulso ?? false, o.acesso ?? false]))
      .toEqual([["o1", false, false], ["orf", true, false], ["o9", false, false]]);
    expect(topbar.trecho!.obras.map((o) => o.id)).toEqual(["o1"]);
    expect(topbar.trecho!.pacote).toBeUndefined();
  });

  describe("pacote de acessos do trecho", () => {
    const pac = (id: string, extra: Record<string, unknown> = {}) =>
      obra(id, { tipo_catalogo: "acessos", nome: `Acesso ${id}`, localizacao_estado: "provisoria", ...extra });

    it("obra principal: o trecho traz o pacote do trecho, com rótulo, link do nível do pacote e provisória", async () => {
      h.obras = [obra("o1"), pac("p1"), pac("p2", { localizacao_estado: "confirmada" }), pac("pz", { trecho_homogeneo_id: "th2", trecho_homogeneo_codigo: "TH21" })];
      const { topbar } = await montarContextoShell(USER, "o1");
      expect(topbar.trecho!.pacote).toEqual({
        rotulo: "Acessos do TH20",
        href: "/obras?concessao=p1&lote=l1&th=th1&pacote=1",
        acessos: [
          { id: "p1", nome: "Acesso p1", km: "km 8,00–9,00", ativa: false, provisoria: true },
          { id: "p2", nome: "Acesso p2", km: null, ativa: false, provisoria: false },
        ],
      });
    });

    it("acesso do pacote ativo: seção e lote vêm da própria obra ativa; o acesso fica marcado", async () => {
      h.obras = [obra("o1"), pac("p1")];
      const { topbar } = await montarContextoShell(USER, "p1");
      expect(topbar.trecho!.codigo).toBe("TH20");
      expect(topbar.trecho!.href).toBe("/obras?concessao=p1&lote=l1&th=th1");
      expect(topbar.trecho!.obras.map((o) => o.id)).toEqual(["o1"]);
      expect(topbar.trecho!.pacote!.acessos.map((a) => [a.id, a.ativa])).toEqual([["p1", true]]);
    });

    it("trecho cujo único conteúdo é o pacote: ainda há dados do seletor", async () => {
      h.obras = [pac("p1"), pac("p2")];
      const { topbar } = await montarContextoShell(USER, "p2");
      expect(topbar.trecho!.codigo).toBe("TH20");
      expect(topbar.trecho!.obras).toEqual([]);
      expect(topbar.trecho!.pacote!.acessos.map((a) => a.id)).toEqual(["p1", "p2"]);
    });

    it("acesso do pacote fora da lista por concessão, exceto o ativo", async () => {
      h.obras = [obra("o1"), pac("p1")];
      const a = await montarContextoShell(USER, "o1");
      expect(a.topbar.concessoes[0].obras.map((o) => o.id)).toEqual(["o1"]);
      const b = await montarContextoShell(USER, "p1");
      expect(b.topbar.concessoes[0].obras.map((o) => [o.id, o.acesso ?? false])).toEqual([["o1", false], ["p1", true]]);
    });

    it("pacote em ordem de km numérica, não de texto (N1)", async () => {
      h.obras = [obra("o1"), pac("p3"), pac("p4"), pac("p1")];
      const { topbar } = await montarContextoShell(USER, "o1");
      expect(topbar.trecho!.pacote!.acessos.map((a) => a.id)).toEqual(["p1", "p4", "p3"]);
    });

    it("acessos ligados à principal em ordem de km, com a marca de provisória (N1, N3)", async () => {
      h.obras = [
        obra("o1"),
        obra("a2", { obra_principal_id: "o1", tipo_catalogo: "acessos", nome: "Acesso a2", localizacao_estado: "provisoria" }),
        obra("a3", { obra_principal_id: "o1", tipo_catalogo: "acessos", nome: "Acesso a3", localizacao_estado: "confirmada" }),
        obra("a1", { obra_principal_id: "o1", tipo_catalogo: "acessos", nome: "Acesso a1", localizacao_estado: "provisoria" }),
      ];
      const { topbar } = await montarContextoShell(USER, "o1");
      expect(topbar.trecho!.obras[0].acessos.map((a) => [a.id, a.provisoria])).toEqual([["a1", true], ["a3", false], ["a2", true]]);
    });

    it("sem acesso no pacote: sem a chave pacote", async () => {
      expect((await montarContextoShell(USER, "o1")).topbar.trecho!.pacote).toBeUndefined();
    });
  });

  it("TH sem lote: link usa o grupo 'sem'", async () => {
    h.obras = [obra("o1", { trecho_homogeneo_lote_id: null })];
    const { topbar } = await montarContextoShell(USER, "o1");
    expect(topbar.trecho!.href).toBe("/obras?concessao=p1&lote=sem&th=th1");
  });

  it("sem TH (ou migration pendente): trecho ausente", async () => {
    h.obras = [obra("o1", { trecho_homogeneo_id: null, trecho_homogeneo_codigo: null })];
    expect((await montarContextoShell(USER, "o1")).topbar.trecho).toBeUndefined();
    h.obras = [{ id: "o1", nome: "Obra 1", codigo: "O1", ...base }];
    expect((await montarContextoShell(USER, "o1")).topbar.trecho).toBeUndefined();
    expect((await montarContextoShell(USER, null)).topbar.trecho).toBeUndefined();
  });
});
