/**
 * P-04 (decisão do dono, 2026-12-14): a "média do lote" é calculada das fichas FE20/FE22, que agora só
 * quem vê relatórios lê. Para o fiscal da usina (que usa a tela de Usinagem) o banco devolve zero fichas;
 * em vez de mostrar uma média "sem fichas" enganosa, a página não calcula nem mostra o bloco.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  calcularMediasLote: vi.fn(),
  props: null as Record<string, unknown> | null,
}));

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeEscrever: async () => false,
  podeGerirNc: async () => false,
  podeVerRelatorios: h.podeVerRelatorios,
}));
vi.mock("@/lib/lote/detalhe/queries", () => ({
  getLoteById: async () => ({ id: "lote-1", ticket: "T-1", teor_ligante_aferido: null, temperatura_mistura: null }),
  listAplicacoesByLote: async () => [],
}));
vi.mock("@/lib/lote/detalhe/media", () => ({ calcularMediasLote: h.calcularMediasLote }));
vi.mock("@/lib/limite_aceite/queries", () => ({ getLimiteEfetivo: vi.fn() }));
vi.mock("@/lib/ficha/valores_projeto", () => ({ temperaturaAlvoDoTraco: vi.fn() }));
vi.mock("../LoteDetalhe", () => ({
  LoteDetalhe: (props: Record<string, unknown>) => {
    h.props = props;
    return null;
  },
}));

import LoteDetalhePage from "../page";

async function abrir() {
  const el = await LoteDetalhePage({ params: Promise.resolve({ id: "lote-1" }) });
  (el.type as (p: unknown) => unknown)(el.props);
}

describe("/lotes/[id]: média do lote só para quem vê relatórios", () => {
  beforeEach(() => {
    h.props = null;
    h.podeVerRelatorios.mockReset();
    h.calcularMediasLote.mockReset().mockResolvedValue({
      medias: { teor: { estado: "conforme" }, espessura: { estado: "conforme" } },
      leituraFalhou: false,
    });
  });

  it("fiscal da usina (sem relatórios): não lê as fichas e não mostra o bloco da média", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await abrir();
    expect(h.podeVerRelatorios).toHaveBeenCalledWith("obra-1");
    expect(h.calcularMediasLote).not.toHaveBeenCalled();
    expect(h.props?.mediasLote).toEqual([]);
  });

  it("quem vê relatórios: calcula e mostra teor e espessura", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    await abrir();
    expect(h.calcularMediasLote).toHaveBeenCalledWith("obra-1", "lote-1");
    expect((h.props?.mediasLote as { chave: string }[]).map((b) => b.chave)).toEqual(["teor", "espessura"]);
  });
});
