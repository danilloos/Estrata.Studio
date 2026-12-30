import { describe, it, expect, vi, beforeEach } from "vitest";

const podeAprovarDosagemMock = vi.fn(async () => true);
vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "u-1" }),
  podeAprovarDosagem: () => podeAprovarDosagemMock(),
}));
vi.mock("@/lib/projeto_dosagem/queries", () => ({
  getDosagemById: vi.fn().mockResolvedValue({
    id: "dos-1",
    project_id: "projeto-da-dosagem",
    numero: "DOS-1",
    tipo_ligante: "CAP 50/70",
    faixa: null,
    teor_ligante_alvo: 5,
    teor_rap_alvo: 0,
    temperatura_alvo: null,
    status: "valido",
    curva: {},
    componentes: [],
  }),
}));
vi.mock("@/lib/insumo/queries", () => ({
  listLigantesCatalogo: vi.fn().mockResolvedValue([]),
  listMateriaisPetreos: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/jazida/queries", () => ({ listJazidasForSelect: vi.fn().mockResolvedValue([]) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("../../RecalcularFichasDoTraco", () => ({ RecalcularFichasDoTraco: () => null }));
vi.mock("../../DosagemFormPanel", () => ({ DosagemFormPanel: () => null }));

const statusActionsMock = vi.fn((_props: unknown) => null);
vi.mock("../../DosagemStatusActions", () => ({
  DosagemStatusActions: (props: unknown) => statusActionsMock(props),
}));

import DosagemDetalhePage from "../page";

async function renderiza(componente = "DosagemStatusActions") {
  const el = await DosagemDetalhePage({ params: Promise.resolve({ id: "dos-1" }) });
  // Árvore de elementos: acha o componente pelo nome sem montar o DOM.
  const achar = (n: unknown): { props: Record<string, unknown> } | null => {
    if (!n || typeof n !== "object") return null;
    const node = n as { type?: unknown; props?: { children?: unknown } & Record<string, unknown> };
    if (typeof node.type === "function" && (node.type as { name?: string }).name === componente) {
      return node as { props: Record<string, unknown> };
    }
    const filhos = node.props?.children;
    for (const f of Array.isArray(filhos) ? filhos : [filhos]) {
      const r = achar(f);
      if (r) return r;
    }
    return null;
  };
  return achar(el);
}

describe("DosagemDetalhePage — painel de edição", () => {
  it("abre em modo leitura: o painel de edição só abre quando a pessoa clica em editar", async () => {
    const painel = await renderiza("DosagemFormPanel");
    expect(painel).not.toBeNull();
    expect(painel?.props.defaultOpen).toBeFalsy();
  });
});

describe("DosagemDetalhePage — permissão de aprovar", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama podeAprovarDosagem (admin do cliente, DECISÃO-112) e passa o resultado ao componente", async () => {
    podeAprovarDosagemMock.mockResolvedValue(true);
    const el = await renderiza();
    expect(podeAprovarDosagemMock).toHaveBeenCalledTimes(1);
    expect(el?.props.podeAprovar).toBe(true);
  });

  it("repassa false quando a função nega", async () => {
    podeAprovarDosagemMock.mockResolvedValue(false);
    const el = await renderiza();
    expect(el?.props.podeAprovar).toBe(false);
  });
});
