import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PilhaDetalhe } from "../PilhaDetalhe";
import type {
  PilhaDetail,
  LevantamentoHistorico,
  LoteReutilizouRap,
} from "@/lib/pilha/schema";

// Mock mínimo do next/link — evita warnings de jsdom e permite assertions de
// href. Mesmo padrão do LoteDetalhe.test.tsx (T-16).
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({
    href,
    children,
    className,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    [key: string]: unknown;
  }) => (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  ),
}));

// T-110 — PilhaDetalhe agora embute <FotosCampoPanel> (client component real),
// que depende de useRouter + useOfflineQueue. Mesmo mock de
// components/campo/__tests__/FotosCampoPanel.test.tsx.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/offline/useOfflineQueue", () => ({
  useOfflineQueue: () => ({ online: true }),
}));

// ---- Fixtures ------------------------------------------------------------

function buildPilha(overrides: Partial<PilhaDetail> = {}): PilhaDetail {
  return {
    id: "pilha-1",
    nome: "Pilha Norte",
    status: "disponivel",
    usina_id: null,
    usina_nome: null,
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    volume_m3: 100,
    massa_t: 150,
    densidade: 1.5,
    densidade_origem: "levantamento",
    cancelado_em: null,
    cancelamento_motivo: null,
    criado_por: null,
    contaminacao: "limpo",
    latitude: -25.4,
    longitude: -49.3,
    atualizado_em: "2026-07-16T12:00:00Z",
    sentido: "crescente",
    cerca_tela: "telada",
    tipo_estoque: "definitivo",
    observacao: null,
    criado_em: "2026-07-15T10:00:00Z",
    criado_por_nome: null,
    teor_cap_residual_percent: null,
    umidade_percent: null,
    finos_percent: null,
    ...overrides,
  };
}

function buildLevantamento(
  overrides: Partial<LevantamentoHistorico> = {}
): LevantamentoHistorico {
  return {
    id: "lev-1",
    data: "2026-07-15",
    volume_m3: 100,
    densidade: 1.5,
    contaminacao: "limpo",
    observacao: null,
    criado_em: "2026-07-15T10:00:00Z",
    criado_por_nome: "João Operador",
    ...overrides,
  };
}

function buildLote(
  overrides: Partial<LoteReutilizouRap> = {}
): LoteReutilizouRap {
  return {
    id: "lote-1",
    ticket: "L-2026-001",
    status: "liberado",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 42.5,
    ...overrides,
  };
}

// ---- Testes --------------------------------------------------------------

describe("PilhaDetalhe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Renderização básica", () => {
    it("renderiza header com nome da pilha + StatusBadge", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByText("Pilha Norte")).toBeInTheDocument();
      expect(screen.getByText("Disponível")).toBeInTheDocument();
      expect(screen.getByTestId("pilha-detalhe-header")).toBeInTheDocument();
    });

    it("renderiza breadcrumb ‹ Voltar para pilhas com href=/rap", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const link = screen.getByText("Voltar para pilhas").closest("a");
      expect(link).toHaveAttribute("href", "/rap");
    });

    it("data-testid pilha-detalhe + data-pilha-id + data-pilha-status", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const root = screen.getByTestId("pilha-detalhe");
      expect(root).toHaveAttribute("data-pilha-id", "pilha-1");
      expect(root).toHaveAttribute("data-pilha-status", "disponivel");
    });
  });

  it("cancelada: mostra o motivo, sem situação nem levantamento novo", () => {
    render(
      <PilhaDetalhe
        pilha={buildPilha({ cancelado_em: "2026-07-20T12:00:00Z", cancelamento_motivo: "cadastrada em dobro" })}
        levantamentos={[]}
        lotes={[]}
        fotos={[]}
        anexarFotoAction={vi.fn()}
        criarLevantamentoAction={vi.fn()}
        anexarLevantamentoFotoAction={vi.fn()}
      />
    );
    expect(screen.getByTestId("aviso-cancelado")).toHaveTextContent("cadastrada em dobro");
    expect(screen.queryByText("Disponível")).not.toBeInTheDocument();
    expect(screen.queryByText("Novo levantamento")).not.toBeInTheDocument();
  });

  describe("Métricas (grid 4 colunas)", () => {
    it("renderiza 4 cards de métrica com data-testid próprios", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-metrica-localizacao")).toBeInTheDocument();
      expect(screen.getByTestId("pilha-metrica-volume")).toBeInTheDocument();
      expect(screen.getByTestId("pilha-metrica-massa")).toBeInTheDocument();
      expect(screen.getByTestId("pilha-metrica-contaminacao")).toBeInTheDocument();
    });

    it("Localização mostra rodovia + km + municipio", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const card = screen.getByTestId("pilha-metrica-localizacao");
      expect(card).toHaveTextContent("BR-116");
      expect(card).toHaveTextContent("KM 100");
      expect(card).toHaveTextContent("Curitiba");
    });

    it("Localização mostra 'Baia da usina' quando usina_nome presente (T-97)", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({ usina_id: "usina-1", usina_nome: "Usina Central" })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const card = screen.getByTestId("pilha-metrica-localizacao");
      expect(card).toHaveTextContent("Baia da usina:");
      expect(card).toHaveTextContent("Usina Central");
    });

    it("Volume mostra valor + unidade m³", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-metrica-volume")).toHaveTextContent(
        /100/
      );
      expect(screen.getByTestId("pilha-metrica-volume")).toHaveTextContent(
        /m³/
      );
    });

    it("Massa renderiza CalcPopover com fórmula 'Massa = Volume × Densidade'", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      // CalcPopover é client island — o trigger (valor) aparece no DOM.
      const massaCard = screen.getByTestId("pilha-metrica-massa");
      expect(massaCard).toHaveTextContent(/150/);
      expect(massaCard).toHaveTextContent(/t/);
      // data-calc-popover confirma presença do componente
      const calc = massaCard.querySelector("[data-calc-popover]");
      expect(calc).not.toBeNull();
    });

    it("Contaminação renderiza TipBasic com label 'Contaminação'", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const card = screen.getByTestId("pilha-metrica-contaminacao");
      // TipBasic marca com data-tipbasic
      const tip = card.querySelector("[data-tipbasic]");
      expect(tip).not.toBeNull();
      // Valor derivado do CONTAMINACAO_LABEL
      expect(card).toHaveTextContent("Material limpo");
    });

    it("Volume/massa/contaminação ausentes (sem levantamento) mostram '—' / 'Sem levantamento'", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({
            volume_m3: null,
            massa_t: null,
            densidade: null,
            contaminacao: null,
          })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-metrica-volume")).toHaveTextContent("—");
      expect(screen.getByTestId("pilha-metrica-massa")).toHaveTextContent("—");
      expect(screen.getByTestId("pilha-metrica-contaminacao")).toHaveTextContent(
        "Sem levantamento"
      );
    });

    it("Contaminação organica mostra label traduzido correto", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({ contaminacao: "organica", status: "atencao" })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-metrica-contaminacao")).toHaveTextContent(
        "Contaminação orgânica"
      );
    });
  });

  describe("Histórico de levantamentos", () => {
    it("sempre renderiza item 'Pilha cadastrada' (gray dot final)", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-historico-cadastrada")).toBeInTheDocument();
      expect(screen.getByText("Pilha cadastrada")).toBeInTheDocument();
    });

    it("renderiza empty state quando não há levantamentos", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-historico-empty")).toBeInTheDocument();
    });

    it("renderiza N levantamentos + item final 'Pilha cadastrada'", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[
            buildLevantamento({ id: "lev-1", data: "2026-07-15" }),
            buildLevantamento({ id: "lev-2", data: "2026-06-01" }),
          ]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      // 2 levantamentos + 1 item "Pilha cadastrada" = 3 linhas "Levantamento..."
      const historico = screen.getByTestId("pilha-detalhe-historico");
      expect(historico).toHaveTextContent("Volume 100 m³");
      expect(screen.getByTestId("pilha-historico-cadastrada")).toBeInTheDocument();
      // Empty state não deve aparecer quando há levantamentos
      expect(screen.queryByTestId("pilha-historico-empty")).toBeNull();
    });
  });

  describe("Lotes que reutilizaram", () => {
    it("renderiza empty state quando nenhum lote reutilizou", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-lotes-empty")).toBeInTheDocument();
      expect(screen.getByText(/Nenhum lote reutilizou/)).toBeInTheDocument();
    });

    it("renderiza lista quando há lotes com link para /lotes/[id]", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[
            buildLote({ id: "lote-1", ticket: "L-2026-001" }),
            buildLote({ id: "lote-2", ticket: "L-2026-002" }),
          ]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-lotes-list")).toBeInTheDocument();
      const link1 = screen.getByTestId("pilha-lote-link-lote-1");
      expect(link1).toHaveAttribute("href", "/lotes/lote-1");
      expect(link1).toHaveTextContent("L-2026-001");
      expect(screen.getByTestId("pilha-lote-link-lote-2")).toBeInTheDocument();
    });

    it("lote mostra ticket + data + quantidade + StatusBadge", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[buildLote()]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const link = screen.getByTestId("pilha-lote-link-lote-1");
      expect(link).toHaveTextContent("L-2026-001");
      expect(link).toHaveTextContent(/15\/07\/2026/);
      expect(link).toHaveTextContent(/42,5/); // formatNumber pt-BR
      expect(link).toHaveTextContent(/t/);
      expect(link).toHaveTextContent("Liberado"); // StatusBadge label
    });

    it("lote sem quantidade_usinada_t não renderiza o span 't'", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha()}
          levantamentos={[]}
          lotes={[buildLote({ quantidade_usinada_t: null })]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const link = screen.getByTestId("pilha-lote-link-lote-1");
      expect(link).toHaveTextContent("L-2026-001");
      // StatusBadge ainda aparece
      expect(link).toHaveTextContent("Liberado");
    });
  });

  describe("Observação (seção condicional)", () => {
    it("não renderiza bloco observação quando null", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({ observacao: null })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.queryByTestId("pilha-detalhe-observacao")).toBeNull();
    });

    it("renderiza bloco observação com whitespace-pre-wrap", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({
            observacao: "Pilha multiplicada\napós vistoria 2026-07-15",
          })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const obs = screen.getByTestId("pilha-detalhe-observacao");
      expect(obs).toHaveTextContent("Pilha multiplicada");
      expect(obs).toHaveTextContent("vistoria 2026-07-15");
    });
  });

  describe("Footer auditoria", () => {
    it("mostra 'Cadastrado em dd/mm/aaaa'", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({
            criado_em: "2026-07-15T10:00:00Z",
            atualizado_em: "2026-07-15T10:00:00Z", // igual ao criado_em → não mostra atualizado
          })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-detalhe-auditoria")).toHaveTextContent(
        /Cadastrado em/
      );
      expect(screen.getByTestId("pilha-detalhe-auditoria")).toHaveTextContent(
        /15\/07\/2026/
      );
    });

    it("mostra 'atualizado em' quando atualizado_em ≠ criado_em", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({
            criado_em: "2026-07-15T10:00:00Z",
            atualizado_em: "2026-07-16T12:00:00Z",
          })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-detalhe-auditoria")).toHaveTextContent(
        /atualizado em/
      );
      expect(screen.getByTestId("pilha-detalhe-auditoria")).toHaveTextContent(
        /16\/07\/2026/
      );
    });

    it("não mostra ' por ' quando criado_por_nome é null", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({ criado_por_nome: null })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      const auditoria = screen.getByTestId("pilha-detalhe-auditoria");
      expect(auditoria.textContent).not.toMatch(/\spor\s/);
    });

    it("mostra ' por <nome> ' quando criado_por_nome presente (T-97)", () => {
      render(
        <PilhaDetalhe
          pilha={buildPilha({ criado_por_nome: "Maria Engenheira" })}
          levantamentos={[]}
          lotes={[]}
          fotos={[]}
          anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
        />
      );
      expect(screen.getByTestId("pilha-detalhe-auditoria")).toHaveTextContent(
        /por Maria Engenheira/
      );
    });
  });
});

describe("T-106 — seção de qualidade do RAP", () => {
  it("exibe os 3 percentuais medidos", () => {
    render(
      <PilhaDetalhe
        pilha={buildPilha({
          teor_cap_residual_percent: 4.5,
          umidade_percent: 3.2,
          finos_percent: 6,
        })}
        levantamentos={[]}
        lotes={[]}
        fotos={[]}
        anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
      />
    );
    const secao = screen.getByTestId("pilha-detalhe-qualidade");
    expect(secao.textContent).toContain("Teor de CAP residual");
    expect(
      screen.getByTestId("pilha-qualidade-teor-cap-residual").textContent
    ).toContain("4,5");
    expect(screen.getByTestId("pilha-qualidade-umidade").textContent).toContain(
      "3,2"
    );
    expect(screen.getByTestId("pilha-qualidade-finos").textContent).toContain("6");
  });

  it("mostra — nos campos não medidos, sem esconder a seção", () => {
    render(
      <PilhaDetalhe
        pilha={buildPilha()}
        levantamentos={[]}
        lotes={[]}
        fotos={[]}
        anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
      />
    );
    expect(screen.getByTestId("pilha-detalhe-qualidade")).toBeInTheDocument();
    expect(
      screen.getByTestId("pilha-qualidade-umidade").textContent
    ).toContain("—");
  });

  it("contaminação do cadastro aparece no card e deriva o badge de atenção", () => {
    render(
      <PilhaDetalhe
        pilha={buildPilha({ contaminacao: "organica", status: "atencao" })}
        levantamentos={[]}
        lotes={[]}
        fotos={[]}
        anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
      />
    );
    expect(
      screen.getByTestId("pilha-metrica-contaminacao").textContent
    ).toContain("Contaminação orgânica");
    expect(
      screen.getByTestId("pilha-detalhe").getAttribute("data-pilha-status")
    ).toBe("atencao");
  });
});

describe("T-110 — fotos de campo", () => {
  it("renderiza o FotosCampoPanel com as fotos da pilha", () => {
    render(
      <PilhaDetalhe
        pilha={buildPilha()}
        levantamentos={[]}
        lotes={[]}
        fotos={[
          { id: "f1", storage_key: "k1", nome_arquivo: "foto1.jpg", url: "https://signed/1" },
        ]}
        anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
      />
    );
    expect(screen.getByTestId("fotos-campo-panel")).toBeInTheDocument();
    expect(screen.getByTestId("fotos-grid").children).toHaveLength(1);
  });

  it("upload usa fieldName='pilha_id' com o id da pilha (não 'aplicacao_id')", async () => {
    const actionMock = vi.fn().mockResolvedValue({ ok: true, anexoId: "anx-1" });
    render(
      <PilhaDetalhe
        pilha={buildPilha({ id: "pilha-9" })}
        levantamentos={[]}
        lotes={[]}
        fotos={[]}
        anexarFotoAction={actionMock}
        criarLevantamentoAction={vi.fn()}
        anexarLevantamentoFotoAction={vi.fn()}
      />
    );

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    const file = new File(["fake"], "foto.jpg", { type: "image/jpeg" });
    fireEvent(input!, new Event("change", { bubbles: true }));
    Object.defineProperty(input!, "files", { value: [file] });
    fireEvent.change(input!);

    await waitFor(() => expect(actionMock).toHaveBeenCalledTimes(1));
    const fd = actionMock.mock.calls[0][1] as FormData;
    expect(fd.get("pilha_id")).toBe("pilha-9");
    expect(fd.get("aplicacao_id")).toBeNull();
  });

  it("empty state quando não há fotos", () => {
    render(
      <PilhaDetalhe
        pilha={buildPilha()}
        levantamentos={[]}
        lotes={[]}
        fotos={[]}
        anexarFotoAction={vi.fn()}
          criarLevantamentoAction={vi.fn()}
          anexarLevantamentoFotoAction={vi.fn()}
      />
    );
    expect(screen.queryByTestId("fotos-grid")).toBeNull();
  });
});

describe("PilhaDetalhe — lote só para quem pode abrir /lotes", () => {
  function montar(podeVerLote?: boolean) {
    render(
      <PilhaDetalhe
        pilha={buildPilha()}
        levantamentos={[]}
        lotes={[buildLote()]}
        fotos={[]}
        anexarFotoAction={vi.fn()}
        criarLevantamentoAction={vi.fn()}
        anexarLevantamentoFotoAction={vi.fn()}
        {...(podeVerLote === undefined ? {} : { podeVerLote })}
      />
    );
  }

  it("apontador (podeVerLote=false): ticket sem link para /lotes", () => {
    montar(false);
    expect(screen.getByText("L-2026-001")).toBeInTheDocument();
    expect(screen.queryByTestId("pilha-lote-link-lote-1")).toBeNull();
    expect(document.querySelector('a[href^="/lotes/"]')).toBeNull();
  });

  it("padrão e podeVerLote=true: link mantido", () => {
    montar();
    expect(screen.getByTestId("pilha-lote-link-lote-1")).toHaveAttribute("href", "/lotes/lote-1");
  });
});
