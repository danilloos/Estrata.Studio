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
  getFpDoLote: vi.fn(),
  getLoteById: vi.fn(),
  numeroDaNotaDaUsina: vi.fn(),
  props: null as Record<string, unknown> | null,
}));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeEscrever: async () => false,
  podeGerirNc: async () => false,
  podeVerRelatorios: h.podeVerRelatorios,
  podeFiscalizarUsina: h.podeFiscalizarUsina,
}));
vi.mock("@/lib/lote/detalhe/queries", () => ({
  getLoteById: (...a: unknown[]) => h.getLoteById(...a),
  getFpDoLote: (...a: unknown[]) => h.getFpDoLote(...a),
  numeroDaNotaDaUsina: (...a: unknown[]) => h.numeroDaNotaDaUsina(...a),
  listAplicacoesByLote: async () => [],
}));
vi.mock("@/lib/lote/escopo", () => ({ massaDosLotes: async () => ({ "lote-1": { aplicada: 30, devolvida: 5 } }) }));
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
  it("0263: a massa aplicada e a devolvida do lote na obra chegam à tela", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    h.calcularMediasLote.mockResolvedValue({ medias: null, leituraFalhou: false });
    await abrir();
    expect(h.props?.massa).toEqual({ aplicada: 30, devolvida: 5 });
  });

  beforeEach(() => {
    h.props = null;
    // 0180: o lote vem sem o fator; o fator vem de getFpDoLote (tabela própria, só para quem vê relatórios).
    h.getLoteById.mockReset().mockResolvedValue({
      id: "lote-1",
      ticket: "T-1",
      teor_ligante_aferido: null,
      temperatura_mistura: null,
      fp_calculado: null,
      fp_status: null,
      fp_parametro_limitante: null,
      fp_calculado_em: null,
    });
    h.getFpDoLote.mockReset().mockResolvedValue({
      fp_calculado: 0.944,
      fp_status: "aprovado",
      fp_parametro_limitante: "grau_compactacao",
      fp_calculado_em: "2026-12-01T10:00:00Z",
    });
    h.podeVerRelatorios.mockReset();
    h.numeroDaNotaDaUsina.mockReset().mockResolvedValue("NF-9");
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

  // Segunda rodada: o redirecionamento do apontador saiu da página e foi para o layout de `/lotes`
  // (`lotes/__tests__/layout.test.tsx`), uma guarda só para a lista e o detalhe. Aqui fica a defesa: mesmo que a
  // página rode para quem não é fiscal nem vê relatórios (o layout e a página renderizam em paralelo), nada de
  // fator, média ou situação do laboratório é lido ou entregue.
  it("sem relatórios e sem ser fiscal da usina: nenhuma leitura de relatório (fator, média, situação)", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.podeFiscalizarUsina.mockResolvedValue(false);
    await abrir();
    expect(h.getFpDoLote).not.toHaveBeenCalled();
    expect(h.situacaoLaboratorioLote).not.toHaveBeenCalled();
    expect(h.calcularMediasLote).not.toHaveBeenCalled();
    expect(h.props?.situacaoLaboratorio).toBeUndefined();
    expect(h.props?.mediasLote).toEqual([]);
  });

  it("fiscal da usina: o número da nota vem da visão sem preço, e a tela não oferece o link", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.getLoteById.mockResolvedValue({ id: "lote-1", ticket: "T-1", teor_ligante_aferido: null, temperatura_mistura: null, nfe_id: "nf-1", nfe_numero: null });
    await abrir();
    expect(h.numeroDaNotaDaUsina).toHaveBeenCalledWith("nf-1");
    expect((h.props?.lote as Record<string, unknown>).nfe_numero).toBe("NF-9");
    expect(h.props?.semAcessoNota).toBe(true);
  });

  it("quem vê relatórios: a visão sem preço nem é consultada", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    h.getLoteById.mockResolvedValue({ id: "lote-1", ticket: "T-1", teor_ligante_aferido: null, temperatura_mistura: null, nfe_id: "nf-1", nfe_numero: "NF-1" });
    await abrir();
    expect(h.numeroDaNotaDaUsina).not.toHaveBeenCalled();
    expect(h.props?.semAcessoNota).toBe(false);
  });

  it("quem vê relatórios abre o detalhe sem perguntar se é fiscal (gestor, operador, leitor, administrador)", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    h.podeFiscalizarUsina.mockResolvedValue(false);
    await abrir();
    expect(h.podeFiscalizarUsina).not.toHaveBeenCalled();
    expect(h.getLoteById).toHaveBeenCalled();
  });

  it("sem relatórios: o fator de pagamento não é nem consultado nem entregue ao componente (campos fp_* vazios)", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await abrir();
    expect(h.getFpDoLote).not.toHaveBeenCalled();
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
    expect(h.getFpDoLote).toHaveBeenCalledWith("lote-1");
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
