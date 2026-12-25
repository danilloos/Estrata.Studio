import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NfeDetalhe } from "../NfeDetalhe";
import type {
  NfeDetalhe as NfeDetalheData,
  NfeLoteVinculado,
  NfeAnexo,
} from "@/lib/nfe/schema";

// next/link é mockado automaticamente pelo vitest.setup.ts? Verificado: não é.
// Mas como usamos jsdom + next/link, este mock simples previne warnings.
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

function buildNf(overrides: Partial<NfeDetalheData> = {}): NfeDetalheData {
  return {
    id: "nf-1",
    numero: "NF-001",
    data_nf: "2026-07-14",
    quantidade_t: 19.2,
    status: "rascunho",
    valor_unitario: null,
    data_chegada: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-14T10:00:00Z",
    atualizado_em: null,
    criado_por: null,
    fornecedor_id: null,
    fornecedor_nome: "Petrobras Distribuidora",
    fornecedor_cnpj: "12345678000190",
    ligante_id: "lig-1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "COT.LIG.001",
    local_entrega_id: null,
    local_entrega_nome: "Pátio Central",
    ...overrides,
  };
}

const LOTES: NfeLoteVinculado[] = [
  {
    id: "lote-1",
    ticket: "L-2026-001",
    status: "valido",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 12.5,
  },
  {
    id: "lote-2",
    ticket: "L-2026-002",
    status: "rascunho",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 6.7,
  },
];

const ANEXOS: NfeAnexo[] = [
  {
    id: "anx-1",
    storage_key: "t/p/nf-1/doc.pdf",
    nome_arquivo: "nf_001.pdf",
    mime: "application/pdf",
    tamanho_bytes: 123456,
    criado_em: "2026-07-14T11:00:00Z",
  },
  {
    id: "anx-2",
    storage_key: "t/p/nf-1/xml.pdf",
    nome_arquivo: "nf_001_xml.pdf",
    mime: "application/pdf",
    tamanho_bytes: 5 * 1024 * 1024,
    criado_em: "2026-07-14T12:00:00Z",
  },
];

describe("NfeDetalhe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ------------------------------------------------------------------------
  // Header + StatusBadge
  // ------------------------------------------------------------------------

  it("mostra número da NF-e em destaque no header", () => {
    render(<NfeDetalhe nf={buildNf({ numero: "NF-XYZ-42" })} lotes={[]} anexos={[]} />);
    expect(
      screen.getByRole("heading", { level: 1, name: /NF-e NF-XYZ-42/ })
    ).toBeInTheDocument();
  });

  it.each([
    ["rascunho", "Rascunho"],
    ["valido", "Válido"],
    ["pendente", "Pendente"],
    ["bloqueado", "Bloqueado"],
  ] as const)(
    "renderiza <StatusBadge> com status %s no header",
    (status, expectedLabel) => {
      render(<NfeDetalhe nf={buildNf({ status })} lotes={[]} anexos={[]} />);
      const badge = document.querySelector('[data-testid="nfe-detalhe-header"] [data-status]');
      expect(badge).not.toBeNull();
      expect(badge?.getAttribute("data-status")).toBe(status);
      expect(badge?.textContent).toContain(expectedLabel);
    }
  );

  // ------------------------------------------------------------------------
  // Breadcrumb
  // ------------------------------------------------------------------------

  it("renderiza breadcrumb ‹ Notas fiscais com link para /nfe", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={[]} />);
    const link = screen.getByRole("link", { name: /Notas fiscais/ });
    expect(link).toHaveAttribute("href", "/nfe");
    expect(link.querySelector("svg")).not.toBeNull(); // seta de voltar (antes o caractere ‹)
  });

  // ------------------------------------------------------------------------
  // Dados da nota — campos completos
  // ------------------------------------------------------------------------

  it("mostra dados completos quando todos os campos estão preenchidos", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={[]} />);
    expect(screen.getByText("NF-001")).toBeInTheDocument();
    expect(screen.getByText("14/07/2026")).toBeInTheDocument(); // data_nf
    expect(screen.getByText("Petrobras Distribuidora")).toBeInTheDocument();
    expect(screen.getByText(/COT\.LIG\.001 · CAP 50\/70/)).toBeInTheDocument();
    expect(screen.getByText("19,2")).toBeInTheDocument(); // volume
    expect(screen.getByText("Pátio Central")).toBeInTheDocument();
  });

  it("mostra CNPJ formatado abaixo do fornecedor", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={[]} />);
    expect(screen.getByText("12.345.678/0001-90")).toBeInTheDocument();
  });

  it("mostra valor unitário formatado em BRL quando preenchido", () => {
    render(
      <NfeDetalhe
        nf={buildNf({ valor_unitario: 1234.5 })}
        lotes={[]}
        anexos={[]}
      />
    );
    // pt-BR: R$ 1.234,50
    expect(screen.getByText(/R\$\s*1\.234,50/)).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Dados da nota — campos vazios como "—"
  // ------------------------------------------------------------------------

  it("mostra '—' quando fornecedor_nome é null (rascunho sem fornecedor)", () => {
    render(
      <NfeDetalhe
        nf={buildNf({ fornecedor_nome: null, fornecedor_cnpj: null })}
        lotes={[]}
        anexos={[]}
      />
    );
    const field = document.querySelector('[data-testid="nfe-field-fornecedor"]');
    expect(field).not.toBeNull();
    expect(field?.textContent).toContain("—");
    // Não renderiza <p> de CNPJ quando cnpj é null
    expect(field?.querySelector("p.text-app-label")).toBeNull();
  });

  it("mostra '—' para data_chegada, valor_unitario e ensaios nulos", () => {
    render(
      <NfeDetalhe
        nf={buildNf({
          data_chegada: null,
          valor_unitario: null,
          ensaios: null,
          local_entrega_nome: null,
          observacao: null,
        })}
        lotes={[]}
        anexos={[]}
      />
    );
    for (const testId of [
      "nfe-field-data-chegada",
      "nfe-field-valor-unitario",
      "nfe-field-ensaios",
      "nfe-field-local-entrega",
    ]) {
      const f = document.querySelector(`[data-testid="${testId}"]`);
      expect(f, `${testId} deve existir`).not.toBeNull();
      expect(f?.textContent).toContain("—");
    }
    // Seção de observação não deve existir quando observacao é null
    expect(
      document.querySelector('[data-testid="nfe-detalhe-observacao"]')
    ).toBeNull();
  });

  it("mostra observação em seção separada quando preenchida", () => {
    render(
      <NfeDetalhe
        nf={buildNf({ observacao: "Entrega parcial conforme contrato." })}
        lotes={[]}
        anexos={[]}
      />
    );
    const section = document.querySelector(
      '[data-testid="nfe-detalhe-observacao"]'
    );
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain("Entrega parcial conforme contrato.");
  });

  // ------------------------------------------------------------------------
  // Trilha de rastreabilidade — lotes
  // ------------------------------------------------------------------------

  it("mostra empty state 'Nenhum lote vinculado' quando lotes=[]", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={[]} />);
    expect(
      screen.getByText("Nenhum lote vinculado ainda")
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-testid="nfe-detalhe-lotes-list"]')
    ).toBeNull();
  });

  it("renderiza lista de lotes quando preenchida, com link para /lotes/[id]", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={LOTES} anexos={[]} />);
    const list = document.querySelector(
      '[data-testid="nfe-detalhe-lotes-list"]'
    );
    expect(list).not.toBeNull();
    expect(screen.getByText("L-2026-001")).toBeInTheDocument();
    expect(screen.getByText("L-2026-002")).toBeInTheDocument();

    const links = screen.getAllByRole("link");
    const loteLinks = links.filter((a) =>
      (a.getAttribute("href") ?? "").startsWith("/lotes/")
    );
    expect(loteLinks).toHaveLength(2);
    expect(loteLinks[0]).toHaveAttribute("href", "/lotes/lote-1");
    expect(loteLinks[1]).toHaveAttribute("href", "/lotes/lote-2");
  });

  it("renderiza <StatusBadge> para cada lote com seu status", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={LOTES} anexos={[]} />);
    const items = document.querySelectorAll("[data-lote-status]");
    expect(items).toHaveLength(2);
    expect(items[0].getAttribute("data-lote-status")).toBe("valido");
    expect(items[1].getAttribute("data-lote-status")).toBe("rascunho");
  });

  // ------------------------------------------------------------------------
  // Anexos
  // ------------------------------------------------------------------------

  it("mostra empty state 'Sem anexos' quando anexos=[]", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={[]} />);
    expect(screen.getByText("Sem anexos")).toBeInTheDocument();
    expect(
      document.querySelector('[data-testid="nfe-detalhe-anexos-list"]')
    ).toBeNull();
  });

  it("renderiza lista de anexos com nome + tamanho + data", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={ANEXOS} />);
    expect(screen.getByText("nf_001.pdf")).toBeInTheDocument();
    expect(screen.getByText("nf_001_xml.pdf")).toBeInTheDocument();
    // Tamanhos: 123456 B → "120.6 KB" (aceita variação de sufixo B/KB/MB)
    expect(screen.getByText(/120\.6 KB/)).toBeInTheDocument();
    expect(screen.getByText(/5\.00 MB/)).toBeInTheDocument();
  });

  it("transforma anexo em <a target=_blank> quando há URL assinada", () => {
    const urls = new Map([["anx-1", "https://example.com/signed/anx-1.pdf"]]);
    render(
      <NfeDetalhe nf={buildNf()} lotes={[]} anexos={ANEXOS} anexoUrls={urls} />
    );
    const link = screen.getByText("nf_001.pdf").closest("a");
    expect(link).not.toBeNull();
    expect(link).toHaveAttribute("href", "https://example.com/signed/anx-1.pdf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");

    // anx-2 (sem URL) não vira <a> — cai no wrapper <div>
    const nonLink = screen.getByText("nf_001_xml.pdf").closest("a");
    expect(nonLink).toBeNull();
  });

  it("mostra badge 'PDF' para mime application/pdf", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={ANEXOS} />);
    const pdfBadges = screen.getAllByText("PDF");
    expect(pdfBadges).toHaveLength(2);
  });

  it("trata anexo com nome_arquivo=null como 'arquivo sem nome'", () => {
    render(
      <NfeDetalhe
        nf={buildNf()}
        lotes={[]}
        anexos={[
          {
            id: "anx-x",
            storage_key: "x",
            nome_arquivo: null,
            mime: "application/pdf",
            tamanho_bytes: 100,
            criado_em: "2026-07-14T10:00:00Z",
          },
        ]}
      />
    );
    expect(screen.getByText("arquivo sem nome")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Auditoria (datas)
  // ------------------------------------------------------------------------

  it("mostra data de cadastro no rodapé dos dados", () => {
    render(<NfeDetalhe nf={buildNf()} lotes={[]} anexos={[]} />);
    // 2026-07-14T10:00:00Z → "14/07/2026 10:00" em pt-BR UTC
    const dadosSection = document.querySelector(
      '[data-testid="nfe-detalhe-dados"]'
    );
    expect(dadosSection?.textContent).toMatch(/14\/07\/2026/);
  });

  it("mostra 'atualizada em' quando atualizado_em ≠ criado_em", () => {
    render(
      <NfeDetalhe
        nf={buildNf({
          criado_em: "2026-07-14T10:00:00Z",
          atualizado_em: "2026-07-15T09:00:00Z",
        })}
        lotes={[]}
        anexos={[]}
      />
    );
    const dadosSection = document.querySelector(
      '[data-testid="nfe-detalhe-dados"]'
    );
    expect(dadosSection?.textContent).toMatch(/atualizada em/);
    expect(dadosSection?.textContent).toMatch(/15\/07\/2026/);
  });
});

// ----------------------------------------------------------------------------
// Análise do material (unificação Recebimento de Carga, 2026-08-27)
// ----------------------------------------------------------------------------

describe("Análise do material", () => {
  it("sem análise iniciada: mostra CTA 'Iniciar análise' linkando ?nfeId=", () => {
    render(<NfeDetalhe nf={buildNf({ id: "nf-42" })} lotes={[]} anexos={[]} />);
    const cta = screen.getByTestId("nfe-analise-material-iniciar");
    expect(cta).toHaveTextContent("Iniciar análise do material");
    expect(cta.getAttribute("href")).toBe("/usina-ensaios?nfeId=nf-42");
    expect(screen.queryByTestId("nfe-analise-material-link")).toBeNull();
  });

  it("com análise iniciada: mostra resumo da ficha + link 'Ver ficha completa'", () => {
    render(
      <NfeDetalhe
        nf={buildNf()}
        lotes={[]}
        anexos={[]}
        analiseMaterial={{
          id: "ficha-9",
          unique_id: "FE17-2026-000009",
          codigo_exibicao: "PCS-000009",
          fe_code: "FE17",
          status: "em_ensaio",
          parecer: null,
        }}
      />
    );
    expect(screen.queryByTestId("nfe-analise-material-iniciar")).toBeNull();
    const link = screen.getByTestId("nfe-analise-material-link");
    expect(link.getAttribute("href")).toBe("/fichas/ficha-9");
    const section = document.querySelector('[data-testid="nfe-detalhe-analise-material"]');
    expect(section?.textContent).toMatch(/FE17/);
    // T-92: codigo_exibicao é o texto principal; unique_id vira tooltip (title).
    expect(section?.textContent).toMatch(/PCS-000009/);
    expect(section?.textContent).not.toMatch(/FE17-2026-000009/);
  });

  it("status inválido/desconhecido cai em 'rascunho' sem quebrar o badge", () => {
    render(
      <NfeDetalhe
        nf={buildNf()}
        lotes={[]}
        anexos={[]}
        analiseMaterial={{
          id: "ficha-9",
          unique_id: null,
          codigo_exibicao: null,
          fe_code: "FE17",
          status: "status-desconhecido",
          parecer: null,
        }}
      />
    );
    expect(screen.getByTestId("nfe-analise-material-link")).toBeInTheDocument();
  });
});
