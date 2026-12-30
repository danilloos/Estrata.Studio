import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { EnsaioDetalhe } from "../EnsaioDetalhe";
import type { EnsaioDetalhe as EnsaioDetalheData } from "@/lib/ensaio/schema";

// Mock mínimo do next/link — evita warnings de jsdom e permite assertions de
// href. Mesmo padrão do LoteDetalhe.test.tsx (T-16) e NfeDetalhe.test.tsx (T-12).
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

// ---- Fixtures ----

/**
 * Fixture base — ensaio de teor de ligante (usinagem) aprovado, referenciando
 * um lote. Campos opcionais preenchidos para testar o caminho "happy path".
 *
 * Espelha o pattern `buildLote` do LoteDetalhe.test.tsx: base imutável +
 * overrides no call site.
 */
function buildEnsaio(
  overrides: Partial<EnsaioDetalheData> = {}
): EnsaioDetalheData {
  return {
    id: "ensaio-1",
    data: "2026-07-15",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    ref_tipo: "lote",
    ref_id: "lote-1",
    ref_label: "L-2026-001",
    tipo: "teor_de_ligante",
    norma: "DNIT 041-ME",
    resultado_valor: 5.2,
    resultado_unidade: "%",
    parecer: "aprovado",
    responsavel: "Lab. Junior",
    laboratorio: "Lab Central",
    criado_em: "2026-07-15T10:00:00Z",
    resultado_metadata: null,
    criado_por: null,
    criado_por_nome: null,
    atualizado_em: null,
    ...overrides,
  };
}

describe("EnsaioDetalhe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ------------------------------------------------------------------------
  // Header — tipo do ensaio em h1 + StatusBadge do parecer
  // ------------------------------------------------------------------------

  it("mostra tipo do ensaio em destaque no header (h1)", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio({ tipo: "marshall_estabilidade" })} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "marshall_estabilidade" })
    ).toBeInTheDocument();
  });

  it.each([
    ["aprovado", "aprovado", "Aprovado"],
    ["reprovado", "reprovado", "Reprovado"],
    ["em_curso", "em-execucao", "Em curso"],
    ["repetir", "rascunho", "Repetir"],
  ] as const)(
    "renderiza <StatusBadge status=%s> no header quando parecer preenchido",
    (parecer, expectedStatus, expectedLabel) => {
      render(<EnsaioDetalhe ensaio={buildEnsaio({ parecer })} />);
      const badge = document.querySelector(
        '[data-testid="ensaio-detalhe-header"] [data-status]'
      );
      expect(badge).not.toBeNull();
      expect(badge?.getAttribute("data-status")).toBe(expectedStatus);
      expect(badge?.textContent).toContain(expectedLabel);
    }
  );

  it("trata parecer=null como 'Sem parecer' (StatusBadge neutro rascunho)", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio({ parecer: null })} />);
    const badge = document.querySelector(
      '[data-testid="ensaio-detalhe-header"] [data-status]'
    );
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute("data-status")).toBe("rascunho");
    expect(badge?.textContent).toContain("Sem parecer");
  });

  // ------------------------------------------------------------------------
  // Breadcrumb — ‹ Ensaios
  // ------------------------------------------------------------------------

  it("renderiza breadcrumb ‹ Ensaios com link para /ensaios", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio()} />);
    const link = screen.getByRole("link", { name: /Ensaios/ });
    expect(link).toHaveAttribute("href", "/ensaios");
    expect(link.querySelector("svg")).not.toBeNull(); // seta de voltar (antes o caractere ‹)
  });

  // ------------------------------------------------------------------------
  // Dados do ensaio — campos completos (happy path)
  // ------------------------------------------------------------------------

  it("mostra dados completos quando todos os campos estão preenchidos", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          familia: "misturas_asfalticas",
          etapa: "usinagem",
          tipo: "teor_de_ligante",
          norma: "DNIT 041-ME",
          resultado_valor: 5.2,
          resultado_unidade: "%",
          parecer: "aprovado",
          responsavel: "Lab. Junior",
          laboratorio: "Lab Central",
          data: "2026-07-15",
        })}
      />
    );

    // Labels vindos de lib/ensaio/status.ts. "teor_de_ligante" aparece 2x
    // (h1 + field "Tipo de ensaio") — escopar via testid do field.
    expect(screen.getByText("Misturas Asfálticas")).toBeInTheDocument();
    expect(screen.getByText("Usinagem")).toBeInTheDocument();
    const tipoField = document.querySelector(
      '[data-testid="ensaio-field-tipo"]'
    );
    expect(tipoField?.textContent).toContain("teor_de_ligante");
    expect(screen.getByText("DNIT 041-ME")).toBeInTheDocument();
    // Resultado formatado: number pt-BR + unidade entre parênteses
    expect(screen.getByText("5,2 (%)")).toBeInTheDocument();
    // "Aprovado" aparece no StatusBadge do header E no field "Parecer" —
    // escopar via testid do field.
    const parecerField = document.querySelector(
      '[data-testid="ensaio-field-parecer"]'
    );
    expect(parecerField?.textContent).toContain("Aprovado");
    expect(screen.getByText("Lab. Junior")).toBeInTheDocument();
    expect(screen.getByText("Lab Central")).toBeInTheDocument();
    expect(screen.getByText("15/07/2026")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Dados do ensaio — campos vazios como "—"
  // ------------------------------------------------------------------------

  it("mostra '—' quando responsavel/laboratorio/norma são null", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          norma: null,
          responsavel: null,
          laboratorio: null,
        })}
      />
    );
    for (const testId of [
      "ensaio-field-norma",
      "ensaio-field-responsavel",
      "ensaio-field-laboratorio",
    ]) {
      const f = document.querySelector(`[data-testid="${testId}"]`);
      expect(f, `${testId} deve existir`).not.toBeNull();
      expect(f?.textContent).toContain("—");
    }
  });

  it("trata parecer=null exibindo '—' no campo Parecer (label 'Sem parecer' só aparece no StatusBadge do header)", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio({ parecer: null })} />);
    const field = document.querySelector(
      '[data-testid="ensaio-field-parecer"]'
    );
    expect(field?.textContent).toContain("—");
    // Header badge mostra "Sem parecer"; field mostra "—" — distinção clara.
    expect(field?.textContent).not.toContain("Sem parecer");
  });

  // ------------------------------------------------------------------------
  // Formatação do resultado — number vs string, com/sem unidade
  // ------------------------------------------------------------------------

  it("formata resultado numérico com locale pt-BR (até 4 casas) + unidade entre parênteses", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          resultado_valor: 5.1827,
          resultado_unidade: "%",
        })}
      />
    );
    // toLocaleString pt-BR com maximumFractionDigits: 4 → "5,1827"
    expect(screen.getByText("5,1827 (%)")).toBeInTheDocument();
  });

  it("formata resultado numérico sem unidade (somente valor)", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({ resultado_valor: 1234.5, resultado_unidade: null })}
      />
    );
    expect(screen.getByText("1.234,5")).toBeInTheDocument();
  });

  it("exibe resultado string as-is (categóricos pass/fail, conforme/nao_conforme)", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          resultado_valor: "conforme",
          resultado_unidade: null,
        })}
      />
    );
    expect(screen.getByText("conforme")).toBeInTheDocument();
  });

  it("exibe resultado string com unidade quando ambos preenchidos", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          resultado_valor: "pass",
          resultado_unidade: "ensaio",
        })}
      />
    );
    expect(screen.getByText("pass (ensaio)")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Wiring T-31 — conformidade R11-R44 (CalcPopover + StatusBadge)
  // ------------------------------------------------------------------------

  it("R11-R44: tipo casa com regra numérica aplicável — mostra CalcPopover + badge Conforme", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          tipo: "estabilidade_marshall_polimero", // R16, min 500 Kgf
          familia: "misturas_asfalticas",
          etapa: "laboratorio",
          resultado_valor: 600,
          resultado_unidade: "Kgf",
        })}
      />
    );
    expect(screen.getByText("Conforme")).toBeInTheDocument();
    // CalcPopover renderiza o valor formatado como trigger.
    expect(screen.getByText("600,00 Kgf")).toBeInTheDocument();
  });

  it("R11-R44: valor fora do limite normativo — badge Não conforme", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          tipo: "estabilidade_marshall_polimero", // R16, min 500 Kgf
          familia: "misturas_asfalticas",
          etapa: "laboratorio",
          resultado_valor: 300,
          resultado_unidade: "Kgf",
        })}
      />
    );
    expect(screen.getByText("Não conforme")).toBeInTheDocument();
  });

  it("R11-R44: tipo sem regra no catálogo cai no fallback textual (sem validação automática)", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          tipo: "teor_de_ligante", // não está no catálogo R11-R44
          resultado_valor: 5.2,
          resultado_unidade: "%",
        })}
      />
    );
    expect(screen.getByText("5,2 (%)")).toBeInTheDocument();
    expect(screen.queryByText("Conforme")).not.toBeInTheDocument();
    expect(screen.queryByText("Não conforme")).not.toBeInTheDocument();
  });

  it("R11-R44: regra existe mas (familia, etapa) do ensaio não casa com aplicaA — fallback textual", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          tipo: "estabilidade_marshall_polimero", // R16 exige etapa=laboratorio
          familia: "misturas_asfalticas",
          etapa: "usinagem",
          resultado_valor: 600,
          resultado_unidade: "Kgf",
        })}
      />
    );
    expect(screen.getByText("600 (Kgf)")).toBeInTheDocument();
    expect(screen.queryByText("Conforme")).not.toBeInTheDocument();
  });

  it("R11-R44: regra booleana (R30) não é wired automaticamente — fallback textual", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          tipo: "permite_aplicacao_frio_wma",
          familia: "misturas_asfalticas",
          etapa: "aplicacao",
          resultado_valor: 1,
          resultado_unidade: null,
        })}
      />
    );
    expect(screen.queryByText("Conforme")).not.toBeInTheDocument();
    expect(screen.queryByText("Não conforme")).not.toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Referência — polimórfica por ref_tipo
  // ------------------------------------------------------------------------

  it("ref_tipo=lote com ref_id+ref_label → renderiza link navegável para /lotes/[ref_id]", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          ref_tipo: "lote",
          ref_id: "lote-xyz-42",
          ref_label: "L-2026-042",
        })}
      />
    );
    const link = document.querySelector(
      '[data-testid="ensaio-detalhe-lote-link"]'
    ) as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/lotes/lote-xyz-42");
    expect(link?.textContent).toContain("L-2026-042");
    // Empty state não deve aparecer
    expect(
      document.querySelector('[data-testid="ensaio-detalhe-referencia-empty"]')
    ).toBeNull();
    // Bloco textual também não (lote é navegável, não textual)
    expect(
      document.querySelector(
        '[data-testid="ensaio-detalhe-referencia-textual"]'
      )
    ).toBeNull();
  });

  it.each([
    ["projeto_dosagem", "PD-001", "Projeto de dosagem"],
    ["rodovia_km", "BR-116 km 423+500", "Rodovia / KM"],
    ["ficha", "FE-2026-007", "Ficha de ensaio"],
  ] as const)(
    "ref_tipo=%s (sem rota detalhe hoje) → renderiza bloco textual com label do ref_tipo",
    (refTipo, refLabel, expectedTipoLabel) => {
      render(
        <EnsaioDetalhe
          ensaio={buildEnsaio({
            ref_tipo: refTipo,
            ref_id: "qualquer-id",
            ref_label: refLabel,
          })}
        />
      );
      const block = document.querySelector(
        '[data-testid="ensaio-detalhe-referencia-textual"]'
      );
      expect(block).not.toBeNull();
      expect(block?.getAttribute("data-ref-tipo")).toBe(refTipo);
      expect(block?.textContent).toContain(refLabel);
      expect(block?.textContent).toContain(expectedTipoLabel);
      // Link só existe para lote
      expect(
        document.querySelector('[data-testid="ensaio-detalhe-lote-link"]')
      ).toBeNull();
    }
  );

  it("ref_tipo=lote com ref_id preenchido mas ref_label=null (FK órfã) → cai em textual vazio", () => {
    // Edge case: insert via SQL direto sem preencher ref_label. Não há display
    // humano viável para o link — deve cair no empty state.
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          ref_tipo: "lote",
          ref_id: "lote-1",
          ref_label: null,
        })}
      />
    );
    expect(
      document.querySelector('[data-testid="ensaio-detalhe-lote-link"]')
    ).toBeNull();
    expect(
      document.querySelector('[data-testid="ensaio-detalhe-referencia-empty"]')
    ).not.toBeNull();
    expect(
      screen.getByText("Sem referência amarrada")
    ).toBeInTheDocument();
  });

  it("ref_label=null (qualquer ref_tipo) → mostra empty state 'Sem referência amarrada'", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({ ref_id: null, ref_label: null })}
      />
    );
    const empty = document.querySelector(
      '[data-testid="ensaio-detalhe-referencia-empty"]'
    );
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toContain("Sem referência amarrada");
    expect(
      document.querySelector('[data-testid="ensaio-detalhe-lote-link"]')
    ).toBeNull();
    expect(
      document.querySelector(
        '[data-testid="ensaio-detalhe-referencia-textual"]'
      )
    ).toBeNull();
  });

  // ------------------------------------------------------------------------
  // resultado_metadata (jsonb cru) — exibição condicional
  // ------------------------------------------------------------------------

  it("renderiza bloco 'Memória de cálculo' quando resultado_metadata tem chaves", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          resultado_metadata: {
            massa_cilindro: 1200.5,
            massa_agregado: 1150.3,
            teor_calculado: 4.35,
          },
        })}
      />
    );
    const block = document.querySelector(
      '[data-testid="ensaio-detalhe-resultado-metadata"]'
    );
    expect(block).not.toBeNull();
    expect(block?.textContent).toContain("massa_cilindro");
    expect(block?.textContent).toContain("1150.3");
    expect(block?.textContent).toContain("teor_calculado");
  });

  it("omite bloco 'Memória de cálculo' quando resultado_metadata é null", () => {
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ resultado_metadata: null })} />
    );
    expect(
      document.querySelector(
        '[data-testid="ensaio-detalhe-resultado-metadata"]'
      )
    ).toBeNull();
  });

  it("omite bloco 'Memória de cálculo' quando resultado_metadata é objeto vazio {}", () => {
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ resultado_metadata: {} })} />
    );
    expect(
      document.querySelector(
        '[data-testid="ensaio-detalhe-resultado-metadata"]'
      )
    ).toBeNull();
  });

  // ------------------------------------------------------------------------
  // Auditoria (datas + autor)
  // ------------------------------------------------------------------------

  it("mostra data de cadastro no rodapé", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio()} />);
    const audit = document.querySelector(
      '[data-testid="ensaio-detalhe-auditoria"]'
    );
    expect(audit?.textContent).toMatch(/Cadastrado em/);
    expect(audit?.textContent).toMatch(/15\/07\/2026/);
  });

  it("inclui nome do autor quando criado_por_nome preenchido", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({ criado_por_nome: "João Silva" })}
      />
    );
    const audit = document.querySelector(
      '[data-testid="ensaio-detalhe-auditoria"]'
    );
    expect(audit?.textContent).toContain("João Silva");
  });

  it("omite nome do autor quando criado_por_nome é null", () => {
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ criado_por_nome: null })} />
    );
    const audit = document.querySelector(
      '[data-testid="ensaio-detalhe-auditoria"]'
    );
    // Só deve ter "Cadastrado em DD/MM/AAAA HH:MM" sem " por ..."
    expect(audit?.textContent).toMatch(/Cadastrado em \d{2}\/\d{2}\/\d{4}/);
    expect(audit?.textContent).not.toMatch(/\spor\s/);
  });

  it("mostra 'atualizado em' quando atualizado_em ≠ criado_em", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          criado_em: "2026-07-15T10:00:00Z",
          atualizado_em: "2026-07-16T09:00:00Z",
        })}
      />
    );
    const audit = document.querySelector(
      '[data-testid="ensaio-detalhe-auditoria"]'
    );
    expect(audit?.textContent).toMatch(/atualizado em/);
    expect(audit?.textContent).toMatch(/16\/07\/2026/);
  });

  it("omite 'atualizado em' quando atualizado_em é igual a criado_em", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({
          criado_em: "2026-07-15T10:00:00Z",
          atualizado_em: "2026-07-15T10:00:00Z",
        })}
      />
    );
    const audit = document.querySelector(
      '[data-testid="ensaio-detalhe-auditoria"]'
    );
    expect(audit?.textContent).not.toMatch(/atualizado em/);
  });

  it("omite 'atualizado em' quando atualizado_em é null", () => {
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ atualizado_em: null })} />
    );
    const audit = document.querySelector(
      '[data-testid="ensaio-detalhe-auditoria"]'
    );
    expect(audit?.textContent).not.toMatch(/atualizado em/);
  });

  // ------------------------------------------------------------------------
  // Atributos data-* (contrato de integração com a page/E2E)
  // ------------------------------------------------------------------------

  it("expõe data-ensaio-id e data-ensaio-parecer na raiz", () => {
    render(
      <EnsaioDetalhe
        ensaio={buildEnsaio({ id: "ensaio-xyz", parecer: "reprovado" })}
      />
    );
    const root = document.querySelector('[data-testid="ensaio-detalhe"]');
    expect(root?.getAttribute("data-ensaio-id")).toBe("ensaio-xyz");
    expect(root?.getAttribute("data-ensaio-parecer")).toBe("reprovado");
  });

  it("expõe data-ensaio-parecer='sem-parecer' quando parecer é null", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio({ parecer: null })} />);
    const root = document.querySelector('[data-testid="ensaio-detalhe"]');
    expect(root?.getAttribute("data-ensaio-parecer")).toBe("sem-parecer");
  });

  // ------------------------------------------------------------------------
  // data-testids canônicos — contratos do detalhe
  // ------------------------------------------------------------------------

  it("expõe todos os data-testids canônicos esperados", () => {
    render(<EnsaioDetalhe ensaio={buildEnsaio()} />);
    const expectedTestIds = [
      "ensaio-detalhe",
      "ensaio-detalhe-header",
      "ensaio-detalhe-dados",
      "ensaio-field-familia",
      "ensaio-field-etapa",
      "ensaio-field-tipo",
      "ensaio-field-norma",
      "ensaio-field-resultado",
      "ensaio-field-parecer",
      "ensaio-field-responsavel",
      "ensaio-field-laboratorio",
      "ensaio-field-data",
      "ensaio-detalhe-referencia",
      "ensaio-detalhe-auditoria",
    ];
    for (const testId of expectedTestIds) {
      expect(
        document.querySelector(`[data-testid="${testId}"]`),
        `${testId} deve estar presente`
      ).not.toBeNull();
    }
  });

  // ------------------------------------------------------------------------
  // Data do ensaio — formatada em pt-BR (dd/mm/aaaa)
  // ------------------------------------------------------------------------

  it("formata data (date-only AAAA-MM-DD) como dd/mm/aaaa", () => {
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ data: "2026-03-09" })} />
    );
    expect(screen.getByText("09/03/2026")).toBeInTheDocument();
  });

  it("formata data (datetime AAAA-MM-DDTHH:MM:SS) extraindo apenas a data", () => {
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ data: "2026-03-09T14:30:00Z" })} />
    );
    expect(screen.getByText("09/03/2026")).toBeInTheDocument();
  });

  it("mostra '—' no campo data quando data é null", () => {
    // data é NOT NULL no DB, mas o teste protege contra regressão se o
    // constraint for afrouxado no futuro.
    render(
      <EnsaioDetalhe ensaio={buildEnsaio({ data: null as unknown as string })} />
    );
    const field = document.querySelector('[data-testid="ensaio-field-data"]');
    expect(field?.textContent).toContain("—");
  });
});
