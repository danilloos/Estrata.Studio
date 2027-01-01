import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { LoteDetalhe } from "../LoteDetalhe";
import type {
  LoteAplicacaoVinculada,
  LoteDetalhe as LoteDetalheData,
} from "@/lib/lote/schema";

// Mock mínimo do next/link — evita warnings de jsdom e permite assertions de
// href. Mesmo padrão do NfeDetalhe.test.tsx (T-12).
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

// T-16.x — Mock do Server Action updateLoteStatusAction (via LoteStatusActions).
// Sem o mock, jsdom não sabe como invocar a action ("use server" não existe
// no ambiente de teste). Mesmo pattern de NfeFormPanel.test.tsx.
vi.mock("../actions", () => ({
  updateLoteStatusAction: vi.fn(),
}));

// T-17 — Mock de qrcode.react (QRCodeSVG). A library renderiza <svg> real que
// emite warnings em jsdom. Stubamos como <svg data-testid="qr-stub"
// data-value={value} /> para permitir assertions do valor codificado sem
// depender de paths/rects internos (que podem mudar entre versões da lib).
vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({
    value,
    size,
    level,
    "aria-label": ariaLabel,
  }: {
    value: string;
    size?: number;
    level?: string;
    "aria-label"?: string;
  }) => (
    <svg
      data-testid="qr-stub"
      data-value={value}
      data-size={size}
      data-level={level}
      aria-label={ariaLabel}
      role="img"
    />
  ),
}));

// ---- Fixtures ----

function buildLote(overrides: Partial<LoteDetalheData> = {}): LoteDetalheData {
  return {
    id: "lote-1",
    ticket: "L-2026-001",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 42.5,
    status: "rascunho",
    dosagem_id: "pd-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: null,
    teor_rap_aferido: null,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-15T10:00:00Z",
    usina: null,
    temperatura_mistura: null,
    temperatura_ambiente: null,
    umidade_percent: null,
    linha_usinagem: null,
    placa_caminhao: null,
    rodovia: null,
    km: null,
    fp_calculado: null,
    fp_status: null,
    fp_parametro_limitante: null,
    fp_calculado_em: null,
    cenario_contratual: "usinagem_aplicacao",
    atualizado_em: null,
    criado_por: null,
    ...overrides,
  };
}

const APLICACOES: LoteAplicacaoVinculada[] = [
  {
    id: "ap-1",
    ticket: "AP-2026-001",
    status: "concluida",
    data_aplicacao: "2026-07-16",
    quantidade_aplicada_t: 12.3,
    outros_lotes: 0,
  },
];

describe("LoteDetalhe - toneladas por lote (0197)", () => {
  it("mostra as toneladas deste lote e avisa quando a aplicação tem outros lotes", () => {
    const duasAplicacoes: LoteAplicacaoVinculada[] = [
      { ...APLICACOES[0], id: "ap-2", quantidade_aplicada_t: 5, outros_lotes: 1 },
      APLICACOES[0],
    ];
    render(<LoteDetalhe lote={buildLote()} aplicacoes={duasAplicacoes} sugestaoMotor={null} />);
    const linhas = screen.getAllByTestId("lote-detalhe-aplicacao-toneladas").map((e) => e.textContent ?? "");
    expect(linhas[0]).toMatch(/5 t neste lote/);
    expect(linhas[0]).toMatch(/mais 1 lote/);
    expect(linhas[1]).toMatch(/12,3 t neste lote/);
    expect(linhas[1]).not.toMatch(/mais/);
  });
});

describe("LoteDetalhe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ------------------------------------------------------------------------
  // Header + StatusBadge + QR
  // ------------------------------------------------------------------------

  it("mostra ticket do lote em destaque no header", () => {
    render(<LoteDetalhe lote={buildLote({ ticket: "L-XYZ-42" })} aplicacoes={[]} sugestaoMotor={null} />);
    expect(
      screen.getByRole("heading", { level: 1, name: /Lote L-XYZ-42/ })
    ).toBeInTheDocument();
  });

  it("T-250.3: lote novo mostra o selo aberto/fechado separado do status de qualidade e a usina", () => {
    const { rerender } = render(
      <LoteDetalhe lote={buildLote({ ticket: "USI03-20261130-001", codigo: "USI03-20261130-001", ciclo: "aberto", usina: "Usina Central", status: "valido" })} aplicacoes={[]} sugestaoMotor={null} />
    );
    const header = screen.getByTestId("lote-detalhe-header");
    expect(header).toHaveTextContent("Aberto");
    expect(header.querySelector("[data-status]")?.getAttribute("data-status")).toBe("valido");
    expect(screen.getByTestId("lote-field-usina")).toHaveTextContent("Usina Central");
    rerender(
      <LoteDetalhe lote={buildLote({ codigo: "USI03-20261130-001", ciclo: "fechado" })} aplicacoes={[]} sugestaoMotor={null} />
    );
    expect(screen.getByTestId("lote-detalhe-header")).toHaveTextContent("Fechado");
  });

  it("T-250.3c: o cabeçalho mostra o código do lote novo (como a lista), não o ticket", () => {
    render(
      <LoteDetalhe lote={buildLote({ ticket: "TICKET-ANTIGO", codigo: "USI03-20261130-001", ciclo: "aberto" })} aplicacoes={[]} sugestaoMotor={null} />
    );
    expect(screen.getByRole("heading", { level: 1, name: /Lote USI03-20261130-001/ })).toBeInTheDocument();
  });

  it("T-250.3: lote antigo (sem código) não mostra selo aberto/fechado", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    expect(screen.getByTestId("lote-detalhe-header")).not.toHaveTextContent(/Aberto|Fechado/);
  });

  it.each([
    ["rascunho", "Rascunho"],
    ["valido", "Válido"],
    ["bloqueado", "Bloqueado"],
    ["liberado", "Liberado"],
  ] as const)(
    "renderiza <StatusBadge> com status %s no header",
    (status, expectedLabel) => {
      render(<LoteDetalhe lote={buildLote({ status })} aplicacoes={[]} sugestaoMotor={null} />);
      const badge = document.querySelector(
        '[data-testid="lote-detalhe-header"] [data-status]'
      );
      expect(badge).not.toBeNull();
      expect(badge?.getAttribute("data-status")).toBe(status);
      expect(badge?.textContent).toContain(expectedLabel);
    }
  );

  it("renderiza QR real (T-17) apontando para /lotes/{id} com o ticket como caption", () => {
    render(<LoteDetalhe lote={buildLote({ id: "lote-xyz", ticket: "L-QR-99" })} aplicacoes={[]} sugestaoMotor={null} />);
    const figure = document.querySelector('[data-testid="qr-code"]');
    expect(figure).not.toBeNull();
    // data-qr-value exposto pelo wrapper <QrCode>
    expect(figure?.getAttribute("data-qr-value")).toContain("/lotes/lote-xyz");
    // Stub do QRCodeSVG também recebe o value
    const svg = figure?.querySelector('[data-testid="qr-stub"]');
    expect(svg?.getAttribute("data-value")).toContain("/lotes/lote-xyz");
    // Caption (figcaption) contém o ticket
    expect(figure?.textContent).toContain("L-QR-99");
    // aria-label presente no SVG
    expect(svg?.getAttribute("aria-label")).toContain("L-QR-99");
  });

  it("QR do Detalhe NÃO contém mais o texto 'QR em T-17' (placeholder removido)", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    const header = document.querySelector('[data-testid="lote-detalhe-header"]');
    expect(header?.textContent).not.toMatch(/QR em T-17/);
    expect(
      document.querySelector('[data-testid="lote-detalhe-qr-placeholder"]')
    ).toBeNull();
  });

  // ------------------------------------------------------------------------
  // Breadcrumb
  // ------------------------------------------------------------------------

  it("renderiza breadcrumb ‹ Lotes com link para /lotes", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    const link = screen.getByRole("link", { name: /Lotes/ });
    expect(link).toHaveAttribute("href", "/lotes");
    expect(link.querySelector("svg")).not.toBeNull(); // seta de voltar (antes o caractere ‹)
  });

  // ------------------------------------------------------------------------
  // Dados da usinagem — campos completos
  // ------------------------------------------------------------------------

  it("mostra dados completos quando todos os campos estão preenchidos", () => {
    render(
      <LoteDetalhe
        lote={buildLote({
          dosagem_numero: "PD-007",
          tipo_ligante: "CAP 50/70",
          teor_ligante_alvo: 5.2,
          quantidade_usinada_t: 42.5,
          usina: "Usina ABC",
          teor_ligante_aferido: 5.18,
          teor_rap_aferido: 18.3,
          temperatura_mistura: 165,
          temperatura_ambiente: 28,
          umidade_percent: 0.5,
          linha_usinagem: "Linha 2",
          placa_caminhao: "ABC1D23",
          rodovia: "BR-116",
          km: "120+300",
        })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );

    expect(screen.getByText(/PD-007 · CAP 50\/70/)).toBeInTheDocument();
    // O "%" do alvo aparece em 2 lugares (Dosagem e sub "Alvo:") — regex com
    // parênteses garante match único no campo Dosagem.
    expect(screen.getByText(/\(5,2%\)/)).toBeInTheDocument();
    expect(screen.getByText("42,5")).toBeInTheDocument(); // massa
    expect(screen.getByText("Usina ABC")).toBeInTheDocument();
    expect(screen.getByText("5,18%")).toBeInTheDocument(); // teor aferido
    expect(screen.getByText(/18,3%/)).toBeInTheDocument(); // RAP
    expect(screen.getByText(/165 \/ 28/)).toBeInTheDocument(); // temp
    expect(screen.getByText("0,5%")).toBeInTheDocument(); // T-107 umidade
    expect(screen.getByText("Linha 2")).toBeInTheDocument(); // T-107 linha
    expect(screen.getByText("ABC1D23")).toBeInTheDocument();
    expect(screen.getByText("BR-116")).toBeInTheDocument();
    expect(screen.getByText("120+300")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Dados da usinagem — campos vazios como "—"
  // ------------------------------------------------------------------------

  it("mostra '—' quando usina/teores/temperatura/veículo são null (rascunho)", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    for (const testId of [
      "lote-field-usina",
      "lote-field-teor-ligante",
      "lote-field-teor-rap",
      "lote-field-temperatura",
      "lote-field-umidade",
      "lote-field-linha-usinagem",
      "lote-field-placa",
      "lote-field-rodovia",
      "lote-field-km",
    ]) {
      const f = document.querySelector(`[data-testid="${testId}"]`);
      expect(f, `${testId} deve existir`).not.toBeNull();
      expect(f?.textContent).toContain("—");
    }
    // Seção de observação não deve existir quando observacao é null
    expect(
      document.querySelector('[data-testid="lote-detalhe-observacao"]')
    ).toBeNull();
  });

  it("mostra observação em seção separada quando preenchida", () => {
    render(
      <LoteDetalhe
        lote={buildLote({ observacao: "Lote bloqueado — teor fora da tolerância." })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    const section = document.querySelector(
      '[data-testid="lote-detalhe-observacao"]'
    );
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain("Lote bloqueado");
  });

  it("mostra 'Alvo: x,x%' como subtítulo do teor de ligante", () => {
    render(<LoteDetalhe lote={buildLote({ teor_ligante_alvo: 4.5 })} aplicacoes={[]} sugestaoMotor={null} />);
    const field = document.querySelector(
      '[data-testid="lote-field-teor-ligante"]'
    );
    expect(field?.textContent).toContain("Alvo:");
    expect(field?.textContent).toContain("4,5%");
  });

  it("mostra data de usinagem formatada em pt-BR (dd/mm/aaaa)", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    expect(screen.getByText("15/07/2026")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Trilha de rastreabilidade — upstream (NF-e)
  // ------------------------------------------------------------------------

  it("mostra empty state 'Lote sem NF-e vinculada' quando nfe_id é null", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    expect(screen.getByText("Lote sem NF-e vinculada")).toBeInTheDocument();
    expect(
      document.querySelector('[data-testid="lote-detalhe-nfe-link"]')
    ).toBeNull();
  });

  it("renderiza link para NF-e quando nfe_id preenchido", () => {
    render(
      <LoteDetalhe
        lote={buildLote({
          nfe_id: "nf-abc",
          nfe_numero: "NF-2026-042",
        })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    const link = document.querySelector(
      '[data-testid="lote-detalhe-nfe-link"]'
    ) as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/nfe/nf-abc");
    expect(link?.textContent).toContain("NF-2026-042");
    // Empty state não deve aparecer quando há link
    expect(
      document.querySelector('[data-testid="lote-detalhe-nfe-empty"]')
    ).toBeNull();
  });

  it("trata nfe_id preenchido mas nfe_numero null (FK órfã) como empty state", () => {
    // Edge case raro (RLS na NF bloqueou leitura do número) — não deve
    // mostrar link quebrado, deve cair no empty state.
    render(
      <LoteDetalhe
        lote={buildLote({ nfe_id: "nf-abc", nfe_numero: null })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    expect(
      document.querySelector('[data-testid="lote-detalhe-nfe-link"]')
    ).toBeNull();
    expect(screen.getByText("Lote sem NF-e vinculada")).toBeInTheDocument();
  });

  it("quem não abre notas (fiscal da usina) lê o número, sem link", () => {
    render(<LoteDetalhe lote={buildLote({ nfe_id: "nf-abc", nfe_numero: "NF-2026-042" })} aplicacoes={[]} sugestaoMotor={null} semAcessoNota />);
    expect(screen.getByText("NF-e NF-2026-042")).toBeInTheDocument();
    expect(document.querySelector('[data-testid="lote-detalhe-nfe-link"]')).toBeNull();
    expect(document.querySelector('[data-testid="lote-detalhe-nfe-empty"]')).toBeNull();
  });

  it("quem não abre notas nunca lê 'sem NF-e' num lote que tem nota", () => {
    render(<LoteDetalhe lote={buildLote({ nfe_id: "nf-abc", nfe_numero: null })} aplicacoes={[]} sugestaoMotor={null} semAcessoNota />);
    expect(screen.getByText("NF-e vinculada")).toBeInTheDocument();
    expect(screen.queryByText("Lote sem NF-e vinculada")).toBeNull();
  });

  // ------------------------------------------------------------------------
  // Trilha de rastreabilidade — downstream (aplicações)
  // ------------------------------------------------------------------------

  it("mostra empty state 'Nenhuma aplicação registrada' quando aplicacoes=[]", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    expect(screen.getByText("Nenhuma aplicação registrada")).toBeInTheDocument();
    expect(
      document.querySelector('[data-testid="lote-detalhe-aplicacoes-list"]')
    ).toBeNull();
  });

  it("renderiza lista de aplicações quando preenchida", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={APLICACOES} sugestaoMotor={null} />);
    const list = document.querySelector(
      '[data-testid="lote-detalhe-aplicacoes-list"]'
    );
    expect(list).not.toBeNull();
    expect(screen.getByText("AP-2026-001")).toBeInTheDocument();
    const items = document.querySelectorAll("[data-aplicacao-id]");
    expect(items).toHaveLength(1);
    expect(items[0].getAttribute("data-aplicacao-status")).toBe("concluida");
  });

  // ------------------------------------------------------------------------
  // Auditoria (datas)
  // ------------------------------------------------------------------------

  it("mostra data de cadastro no rodapé dos dados", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
    const dadosSection = document.querySelector(
      '[data-testid="lote-detalhe-dados"]'
    );
    expect(dadosSection?.textContent).toMatch(/Cadastrado em/);
    expect(dadosSection?.textContent).toMatch(/15\/07\/2026/);
  });

  it("mostra 'atualizado em' quando atualizado_em ≠ criado_em", () => {
    render(
      <LoteDetalhe
        lote={buildLote({
          criado_em: "2026-07-15T10:00:00Z",
          atualizado_em: "2026-07-16T09:00:00Z",
        })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    const dadosSection = document.querySelector(
      '[data-testid="lote-detalhe-dados"]'
    );
    expect(dadosSection?.textContent).toMatch(/atualizado em/);
    expect(dadosSection?.textContent).toMatch(/16\/07\/2026/);
  });

  it("omite 'atualizado em' quando atualizado_em é igual a criado_em", () => {
    render(
      <LoteDetalhe
        lote={buildLote({
          criado_em: "2026-07-15T10:00:00Z",
          atualizado_em: "2026-07-15T10:00:00Z",
        })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    const dadosSection = document.querySelector(
      '[data-testid="lote-detalhe-dados"]'
    );
    expect(dadosSection?.textContent).not.toMatch(/atualizado em/);
  });

  // ------------------------------------------------------------------------
  // Atributos data-* (contrato de integração com a page)
  // ------------------------------------------------------------------------

  it("expõe data-lote-id e data-lote-status na raiz para integração/E2E", () => {
    render(
      <LoteDetalhe lote={buildLote({ id: "lote-xyz", status: "bloqueado" })} aplicacoes={[]} sugestaoMotor={null} />
    );
    const root = document.querySelector('[data-testid="lote-detalhe"]');
    expect(root?.getAttribute("data-lote-id")).toBe("lote-xyz");
    expect(root?.getAttribute("data-lote-status")).toBe("bloqueado");
  });

  // ------------------------------------------------------------------------
  // T-21 — Reuso RAP (pilha de fresado) — link na trilha de rastreabilidade
  // ------------------------------------------------------------------------

  it("T-21: sem pilha_id → mostra empty state 'Lote sem pilha de RAP vinculada'", () => {
    render(
      <LoteDetalhe
        lote={buildLote({ pilha_id: null, pilha_nome: null })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    expect(
      document.querySelector('[data-testid="lote-detalhe-pilha-empty"]')
    ).not.toBeNull();
  });

  it("T-21: com pilha_id+nome → renderiza link para /rap/[pilha_id]", () => {
    render(
      <LoteDetalhe
        lote={buildLote({
          pilha_id: "33333333-3333-3333-3333-333333333333",
          pilha_nome: "Pilha Norte",
        })}
        aplicacoes={[]}
        sugestaoMotor={null}
      />
    );
    const link = document.querySelector(
      '[data-testid="lote-detalhe-pilha-link"]'
    ) as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(link.getAttribute("href")).toBe(
      "/rap/33333333-3333-3333-3333-333333333333"
    );
    expect(link.textContent).toContain("Pilha Norte");
  });

  // ------------------------------------------------------------------------
  // T-32 — Card Fator de Pagamento (FP)
  // ------------------------------------------------------------------------
  describe("Card Fator de Pagamento (T-32)", () => {
    it("mostra empty state quando fp_calculado é null", () => {
      render(
        <LoteDetalhe lote={buildLote({ fp_calculado: null })} aplicacoes={[]} sugestaoMotor={null} />
      );
      expect(document.querySelector('[data-testid="lote-detalhe-fp-empty"]')).not.toBeNull();
      expect(document.querySelector('[data-testid="lote-detalhe-fp-valor"]')).toBeNull();
    });

    it("mostra valor FP formatado pt-BR quando calculado", () => {
      render(
        <LoteDetalhe
          lote={buildLote({
            fp_calculado: 0.944,
            fp_status: "aprovado_com_restricao",
            fp_parametro_limitante: "grau_compactacao",
          })}
          aplicacoes={[]}
          sugestaoMotor={null}
        />
      );
      const fpValor = document.querySelector('[data-testid="lote-detalhe-fp-valor"]');
      expect(fpValor).not.toBeNull();
      expect(fpValor?.textContent).toContain("0,944");
      expect(fpValor?.textContent).toContain("grau_compactacao");
    });

    it("mostra cenário contratual no header do card", () => {
      render(
        <LoteDetalhe
          lote={buildLote({ cenario_contratual: "so_usinagem" })}
          aplicacoes={[]}
          sugestaoMotor={null}
        />
      );
      const card = document.querySelector('[data-testid="lote-detalhe-fp"]');
      expect(card?.textContent).toContain("Só usinagem");
    });
  });

  // Campo: o fiscal da usina vê só a situação do laboratório, no lugar da média.
  describe("situação do laboratório (sem relatórios)", () => {
    it("com situação: mostra a etiqueta e não mostra o bloco da média", () => {
      render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} situacaoLaboratorio="aguardando" />);
      expect(screen.getByTestId("lote-situacao-laboratorio")).toHaveTextContent("Aguardando laboratório");
      expect(screen.queryByTestId("lote-media")).toBeNull();
    });

    it("sem situação (quem vê relatórios): a etiqueta não aparece", () => {
      render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
      expect(screen.queryByTestId("lote-situacao-laboratorio")).toBeNull();
    });

    it("ocultarFp: o cartão de fator de pagamento não é renderizado", () => {
      render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} ocultarFp />);
      expect(screen.queryByTestId("lote-detalhe-fp")).toBeNull();
    });

    it("sem ocultarFp: o cartão continua aparecendo", () => {
      render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} />);
      expect(screen.getByTestId("lote-detalhe-fp")).toBeInTheDocument();
    });
  });
});

describe("LoteDetalhe: massa produzida, aplicada e devolvida (0263)", () => {
  it("mostra as três em separado", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} massa={{ aplicada: 30, devolvida: 5.5 }} />);
    expect(screen.getByTestId("lote-field-quantidade")).toHaveTextContent(/Produzida \(t\).*42,5/);
    expect(screen.getByTestId("lote-field-aplicada")).toHaveTextContent(/Aplicada \(t\).*30/);
    expect(screen.getByTestId("lote-field-devolvida")).toHaveTextContent(/Devolvida da pista \(t\).*5,5/);
  });

  it("leitura que falhou mostra traço", () => {
    render(<LoteDetalhe lote={buildLote()} aplicacoes={[]} sugestaoMotor={null} massa={null} />);
    expect(screen.getByTestId("lote-field-aplicada")).toHaveTextContent("—");
  });
});
