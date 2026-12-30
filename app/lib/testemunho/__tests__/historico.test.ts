import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  assinar: vi.fn(),
  /** Linhas de cada tabela; os filtros `eq` e `in` valem de verdade, para o teste pegar leitura sem filtro. */
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  falhas: new Set<string>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn() }));
vi.mock("@/lib/sondagem/anexo", () => ({ BUCKET_SONDAGEM_ANEXOS: "x", validarArquivoAnexo: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    storage: { from: () => ({ createSignedUrls: h.assinar }) },
    from: (tabela: string) => {
      let linhas = [...(h.tabelas[tabela] ?? [])];
      const c: Record<string, unknown> = {};
      const resp = () => (h.falhas.has(tabela) ? { data: null, error: { message: "boom" } } : { data: linhas, error: null });
      c.eq = (col: string, val: unknown) => ((linhas = linhas.filter((l) => l[col] === val)), c);
      c.in = (col: string, vals: unknown[]) => ((linhas = linhas.filter((l) => vals.includes(l[col]))), c);
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      c.range = async (de: number) => (h.falhas.has(tabela) ? resp() : { data: de === 0 ? linhas : [], error: null });
      c.maybeSingle = async () => ({ data: resp().data?.[0] ?? null, error: resp().error });
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
      return c;
    },
  }),
}));

import { lerHistorico } from "../historico";
import { faltasDoTestemunho } from "../laudo";

const dado = { id: "d1", sondagem_id: "s1", extraido_em: "2026-01-01T12:00:00Z", extraido_por: "u1", tapado_em: "2026-01-01T13:00:00Z", tapado_por: "u1", tapamento_material: "Massa fria" };
const remessa = (id: string, extra = {}) => ({
  id, codigo: `G-${id}`, data_envio: "2026-01-02", transportado_por: "João", criado_por: "u1", criado_em: "2026-01-02T12:00:00Z", laboratorio: { nome: "Lab Um", municipio: null, uf: null, endereco: null }, ...extra,
});
const registro = (numero: number, extra = {}) => ({
  id: `r${numero}`, numero, remessa_id: "e1", sondagem_id: "s1", situacao: "quebrada", por_qr: true, observacao: "Partida", foto_key: "k", motivo_correcao: null,
  registrado_por: "u2", registrado_em: `2026-01-0${2 + numero}T12:00:00Z`, visto_por: null, visto_em: null, ...extra,
});
const evento = (numero: number, tipo: string, extra = {}) => ({
  id: `v${numero}`, numero, sondagem_id: "s1", tipo, recebimento_id: null, camada_id: null, sufixo: null, motivo: "porque sim", de_antes: null, ate_antes: null, de_depois: null, ate_depois: null, por: "u1", em: `2026-01-1${numero}T12:00:00Z`, ...extra,
});

beforeEach(() => {
  h.rpc.mockReset();
  h.assinar.mockReset();
  h.falhas.clear();
  h.tabelas = {
    testemunho_dado: [dado, { ...dado, id: "d2", sondagem_id: "outra", tapamento_material: "Alheio" }],
    testemunho_remessa_item: [{ id: "i1", sondagem_id: "s1", remessa_id: "e1" }, { id: "i2", sondagem_id: "s1", remessa_id: "e1" }],
    testemunho_remessa: [remessa("e1"), remessa("e0")],
    testemunho_remessa_retirada: [{ id: "x1", remessa_id: "e0", sondagem_id: "s1", motivo: "Trocar", por_cancelamento: true, retirado_por: "u1", retirado_em: "2026-01-02T11:00:00Z" }],
    testemunho_recebimento: [registro(1), registro(2, { motivo_correcao: "Olhei melhor" })],
    testemunho_evento: [
      evento(1, "ensaiar", { recebimento_id: "r2" }),
      evento(2, "dispensar", { camada_id: "c2", sufixo: "B" }),
      evento(3, "profundidade", { camada_id: "c1", sufixo: "A", motivo: null, de_antes: "0.00", ate_antes: "0.12", de_depois: "0.00", ate_depois: "0.15" }),
    ],
    app_user: [{ id: "u1", nome: "Ana" }, { id: "u2", nome: "Lia" }],
  };
});

describe("lerHistorico", () => {
  it("junta a vida da peça, com nomes, envio atual, registro atual com a decisão e marcas de não ensaiar", async () => {
    const r = await lerHistorico("s1");
    if (!r.ok) throw new Error(r.error);
    expect(r.historico.linha.map((i) => i.titulo)).toEqual([
      "Profundidade da camada A corrigida",
      "Camada B não será ensaiada",
      "Gestor decidiu ensaiar assim mesmo",
      "Laboratório corrigiu o registro: Quebrada",
      "Laboratório conferiu: Quebrada",
      "Enviado ao laboratório no envio G-e1",
      "Enviado ao laboratório no envio G-e0",
      "Envio G-e0 cancelado",
      "Furo fechado",
      "Extraído",
    ]);
    expect(r.historico.linha[0]).toMatchObject({ por: "Ana", detalhes: ["De 0,00 a 0,12 m para 0,00 a 0,15 m. A letra continua a mesma."] });
    expect(r.historico.linha.at(-2)?.detalhes).toEqual(["Material: Massa fria"]);
    expect(r.historico.envio).toMatchObject({ id: "e1", codigo: "G-e1", dataEnvio: "2026-01-02", laboratorio: { nome: "Lab Um" } });
    expect(r.historico.recebimento).toMatchObject({ id: "r2", decisao: { tipo: "ensaiar", motivo: "porque sim", por: "Ana" } });
    expect(r.historico.naoEnsaiar.get("c2")).toMatchObject({ motivo: "porque sim", por: "Ana" });
    expect(h.assinar).not.toHaveBeenCalled();
  });

  it("testemunho sem nada além do cadastro: linha vazia, sem envio", async () => {
    h.tabelas = {};
    expect(await lerHistorico("s1")).toEqual({ ok: true, historico: { linha: [], naoEnsaiar: new Map(), envio: null, recebimento: null, correcoes: [], extracao: null } });
  });

  it("usuário que saiu do sistema aparece como removido, nunca em branco", async () => {
    h.tabelas.app_user = [];
    const r = await lerHistorico("s1");
    expect(r.ok && r.historico.linha.at(-1)?.por).toBe("Usuário removido");
  });

  it.each(["testemunho_dado", "testemunho_reabertura", "testemunho_remessa_item", "testemunho_remessa_retirada", "testemunho_remessa", "testemunho_recebimento", "testemunho_evento"])(
    "leitura de %s que falha é erro, nunca histórico incompleto",
    async (tabela) => {
      h.falhas.add(tabela);
      expect(await lerHistorico("s1")).toEqual({ ok: false, error: expect.stringMatching(/histórico/i) });
    },
  );
});

describe("faltasDoTestemunho", () => {
  const camadas = [{ id: "c1", sufixo: "A" }, { id: "c2", sufixo: "B" }];
  const ensaio = { parecer: "aprovado", resultado_valor: 1 };

  it("usa o envio, o registro com a decisão, os ensaios e as marcas", async () => {
    const r = await lerHistorico("s1");
    if (!r.ok) throw new Error(r.error);
    expect(faltasDoTestemunho(camadas, new Map([["c1", [ensaio]]]), r.historico)).toEqual([]);
    expect(faltasDoTestemunho(camadas, new Map(), r.historico)).toEqual([expect.stringMatching(/^Camada A/)]);
  });

  it("correção do laboratório depois da decisão pede nova decisão", async () => {
    h.tabelas.testemunho_recebimento.push(registro(3, { motivo_correcao: "Outra vez" }));
    const r = await lerHistorico("s1");
    if (!r.ok) throw new Error(r.error);
    expect(faltasDoTestemunho(camadas, new Map([["c1", [ensaio]]]), r.historico)).toEqual([expect.stringMatching(/gestor precisa decidir/i)]);
  });
});
