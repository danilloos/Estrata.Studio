/**
 * P-04 (decisão do dono, 2026-12-14): a "média do lote" é calculada das fichas FE20/FE22, que agora só
 * quem vê relatórios lê. Para o fiscal da usina (que usa a tela de Usinagem) o banco devolve zero fichas;
 * em vez de mostrar uma média "sem fichas" enganosa, a página não calcula nem mostra o bloco.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  calcularMediasLote: vi.fn(),
  situacaoLaboratorioLote: vi.fn(),
  podeFiscalizarUsina: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  props: null as Record<string, unknown> | null,
}));

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeEscrever: async () => false,
  podeGerirNc: async () => false,
  podeVerRelatorios: h.podeVerRelatorios,
  podeFiscalizarUsina: h.podeFiscalizarUsina,
}));
vi.mock("@/lib/lote/detalhe/queries", () => ({
  getLoteById: async () => ({
    id: "lote-1",
    ticket: "T-1",
    teor_ligante_aferido: null,
    temperatura_mistura: null,
    fp_calculado: 0.944,
    fp_status: "aprovado",
    fp_parametro_limitante: "grau_compactacao",
    fp_calculado_em: "2026-12-01T10:00:00Z",
  }),
  listAplicacoesByLote: async () => [],
}));
vi.mock("@/lib/lote/detalhe/media", () => ({
  calcularMediasLote: h.calcularMediasLote,
  situacaoLaboratorioLote: h.situacaoLaboratorioLote,
}));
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
    h.podeFiscalizarUsina.mockReset().mockResolvedValue(true);
    h.situacaoLaboratorioLote.mockReset().mockResolvedValue("aguardando");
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

  it("fiscal da usina: recebe só a situação do laboratório (palavra), no lugar da média", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.situacaoLaboratorioLote.mockResolvedValue("reprovado");
    await abrir();
    expect(h.situacaoLaboratorioLote).toHaveBeenCalledWith("obra-1", "lote-1");
    expect(h.props?.situacaoLaboratorio).toBe("reprovado");
    expect(h.props?.mediasLote).toEqual([]);
  });

  it("apontador (sem relatórios e sem ser fiscal da usina): nem a média nem a situação do laboratório", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.podeFiscalizarUsina.mockResolvedValue(false);
    await abrir();
    expect(h.podeFiscalizarUsina).toHaveBeenCalledWith("obra-1");
    expect(h.situacaoLaboratorioLote).not.toHaveBeenCalled();
    expect(h.calcularMediasLote).not.toHaveBeenCalled();
    expect(h.props?.situacaoLaboratorio).toBeUndefined();
    expect(h.props?.mediasLote).toEqual([]);
  });

  it("sem relatórios: o fator de pagamento não chega ao componente (nem os campos fp_* no lote)", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await abrir();
    expect(h.props?.ocultarFp).toBe(true);
    const lote = h.props?.lote as Record<string, unknown>;
    expect(lote.fp_calculado).toBeNull();
    expect(lote.fp_status).toBeNull();
    expect(lote.fp_parametro_limitante).toBeNull();
    expect(lote.fp_calculado_em).toBeNull();
    expect(JSON.stringify(h.props)).not.toMatch(/0\.944|grau_compactacao/);
  });

  it("quem vê relatórios: o fator de pagamento segue como era", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    await abrir();
    expect(h.props?.ocultarFp).toBeFalsy();
    expect((h.props?.lote as Record<string, unknown>).fp_calculado).toBe(0.944);
  });

  it("quem vê relatórios: nada muda, a situação simples nem é pedida", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    await abrir();
    expect(h.situacaoLaboratorioLote).not.toHaveBeenCalled();
    expect(h.props?.situacaoLaboratorio).toBeUndefined();
  });

  it("quem vê relatórios: calcula e mostra teor e espessura", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    await abrir();
    expect(h.calcularMediasLote).toHaveBeenCalledWith("obra-1", "lote-1");
    expect((h.props?.mediasLote as { chave: string }[]).map((b) => b.chave)).toEqual(["teor", "espessura"]);
  });
});
