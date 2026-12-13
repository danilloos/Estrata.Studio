/**
 * Testes do GradeHistoricoModal (T-40.B Phase 2c).
 *
 * Valida:
 *   - Empty state quando versoes=[]
 *   - Render da lista ordenada (mais recente primeiro)
 *   - Contador de versões no header
 *   - Item: v, alterado_por, datahora, motivo
 *   - Click "Ver alterações" expande diff
 *   - Click "Ocultar" recolhe diff
 *   - Escape fecha modal
 *   - Click no backdrop fecha modal
 *   - Click no botão X fecha modal
 *   - Click no botão footer "Fechar" fecha modal
 *   - Diff mostra chaves alteradas por bucket
 *   - v1 (sem anterior) mostra todas as chaves como adicionadas
 *   - onClose não chamado quando isOpen=false (component retorna null)
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GradeHistoricoModal } from "../GradeHistoricoModal";
import type { FichaVersaoRow } from "@/lib/ficha/schema";

function makeVersao(overrides: Partial<FichaVersaoRow>): FichaVersaoRow {
  return {
    id: `v${overrides.versao ?? 1}-id`,
    versao: 1,
    atributos: {},
    resultado_bruto: {},
    resultado_calc: {},
    alterado_por: "analista@pavicycle.dev",
    alterado_em: "2026-08-04T12:00:00Z",
    motivo: null,
    ...overrides,
  };
}

describe("GradeHistoricoModal — empty state + closed", () => {
  it("retorna null (sem render) quando isOpen=false", () => {
    const { container } = render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen={false}
        onClose={vi.fn()}
      />
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("grade-historico-dialog")).toBeNull();
  });

  it("exibe empty state quando versoes=[]", () => {
    render(
      <GradeHistoricoModal versoes={[]} isOpen onClose={vi.fn()} />
    );
    expect(screen.getByTestId("grade-historico-empty")).toHaveTextContent(
      "Sem versões registradas para esta ficha."
    );
    expect(screen.queryByTestId("grade-historico-list")).toBeNull();
    // Contador não aparece quando vazio.
    expect(screen.queryByTestId("grade-historico-count")).toBeNull();
  });
});

describe("GradeHistoricoModal — listagem", () => {
  it("renderiza versões ordenadas (mais recente primeiro)", () => {
    const versoes = [
      makeVersao({
        versao: 1,
        alterado_em: "2026-08-04T10:00:00Z",
        alterado_por: "a@x",
      }),
      makeVersao({
        versao: 2,
        alterado_em: "2026-08-04T11:00:00Z",
        alterado_por: "b@x",
      }),
      makeVersao({
        versao: 3,
        alterado_em: "2026-08-04T12:00:00Z",
        alterado_por: "c@x",
      }),
    ];
    render(<GradeHistoricoModal versoes={versoes} isOpen onClose={vi.fn()} />);
    const items = screen.getAllByTestId("grade-historico-item");
    expect(items).toHaveLength(3);
    // Mais recente primeiro: v3, v2, v1.
    expect(items[0]).toHaveAttribute("data-versao", "3");
    expect(items[1]).toHaveAttribute("data-versao", "2");
    expect(items[2]).toHaveAttribute("data-versao", "1");
  });

  it("exibe contador de versões no header (singular/plural)", () => {
    const { rerender } = render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTestId("grade-historico-count")).toHaveTextContent(
      "1 versão"
    );

    rerender(
      <GradeHistoricoModal
        versoes={[
          makeVersao({ versao: 1 }),
          makeVersao({ versao: 2 }),
        ]}
        isOpen
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTestId("grade-historico-count")).toHaveTextContent(
      "2 versões"
    );
  });

  it("T-248: mostra o nome do autor e nunca o UUID", () => {
    const uuid = "9f1c2d3e-aaaa-4bbb-8ccc-0123456789ab";
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 2, alterado_por: uuid, alterado_por_nome: "Maria Souza" }), makeVersao({ versao: 1, alterado_por: uuid, alterado_por_nome: null })]}
        isOpen
        onClose={vi.fn()}
      />
    );
    const autores = screen.getAllByTestId("grade-historico-item").map((i) => i.querySelector("[data-historico-item-autor]")?.textContent);
    expect(autores).toEqual(["Maria Souza", "—"]);
    expect(document.body.textContent).not.toContain(uuid);
  });

  it("exibe v, autor, datahora, motivo em cada item", () => {
    const v = makeVersao({
      versao: 4,
      alterado_por: "maria@pavicycle.dev",
      alterado_em: "2026-08-04T14:30:00Z",
      motivo: "Correção de penetração",
    });
    render(
      <GradeHistoricoModal versoes={[v]} isOpen onClose={vi.fn()} />
    );
    const item = screen.getByTestId("grade-historico-item");
    expect(item.querySelector('[data-historico-item-versao]')).toHaveTextContent(
      "v4"
    );
    expect(
      item.querySelector('[data-historico-item-autor]')
    ).toHaveTextContent("maria@pavicycle.dev");
    // Datahora formatada em pt-BR (não assert formato exato devido a tz).
    expect(item.querySelector('[data-historico-item-data]')).not.toBeNull();
    expect(
      item.querySelector('[data-historico-item-motivo]')
    ).toHaveTextContent("“Correção de penetração”");
  });

  it("exibe autor como '—' quando alterado_por é null", () => {
    const v = makeVersao({ versao: 1, alterado_por: null });
    render(
      <GradeHistoricoModal versoes={[v]} isOpen onClose={vi.fn()} />
    );
    expect(
      screen.getByTestId("grade-historico-item").querySelector(
        '[data-historico-item-autor]'
      )
    ).toHaveTextContent("—");
  });

  it("omite separador de motivo quando motivo é null", () => {
    const v = makeVersao({ versao: 1, motivo: null });
    render(
      <GradeHistoricoModal versoes={[v]} isOpen onClose={vi.fn()} />
    );
    expect(
      screen.getByTestId("grade-historico-item").querySelector(
        '[data-historico-item-motivo]'
      )
    ).toBeNull();
  });
});

describe("GradeHistoricoModal — diff expansível", () => {
  it("v1 (sem anterior) mostra todas as chaves como alteradas quando expandida", () => {
    const v1 = makeVersao({
      versao: 1,
      atributos: { fornecedor: "X" },
      resultado_bruto: { pen_r1: 64 },
      resultado_calc: { pen_media: 65 },
    });
    render(
      <GradeHistoricoModal versoes={[v1]} isOpen onClose={vi.fn()} />
    );
    // Click expandir.
    fireEvent.click(screen.getByTestId("grade-historico-toggle"));
    const diff = screen.getByTestId("grade-historico-diff");
    expect(diff).toBeInTheDocument();
    // 3 buckets.
    expect(diff.querySelector('[data-diff-bucket="atributos"]')).not.toBeNull();
    expect(
      diff.querySelector('[data-diff-bucket="resultado_bruto"]')
    ).not.toBeNull();
    expect(
      diff.querySelector('[data-diff-bucket="resultado_calc"]')
    ).not.toBeNull();
    // Chaves.
    expect(diff.querySelector('[data-diff-key="fornecedor"]')).not.toBeNull();
    expect(diff.querySelector('[data-diff-key="pen_r1"]')).not.toBeNull();
    expect(diff.querySelector('[data-diff-key="pen_media"]')).not.toBeNull();
  });

  it("v2 compara com v1: só mostra chaves realmente alteradas", () => {
    const v1 = makeVersao({
      versao: 1,
      atributos: { a: 1, b: 2 },
      resultado_bruto: { x: 10 },
    });
    const v2 = makeVersao({
      versao: 2,
      atributos: { a: 1, b: 99 }, // só b mudou
      resultado_bruto: { x: 10 }, // sem mudança
    });
    render(
      <GradeHistoricoModal
        versoes={[v1, v2]}
        isOpen
        onClose={vi.fn()}
      />
    );
    // v2 é o item mais recente (índice 0).
    const items = screen.getAllByTestId("grade-historico-item");
    const toggleV2 = items[0].querySelector(
      '[data-testid="grade-historico-toggle"]'
    ) as HTMLButtonElement;
    fireEvent.click(toggleV2);
    const diffV2 = items[0].querySelector('[data-testid="grade-historico-diff"]');
    expect(diffV2).not.toBeNull();
    // Só b mudou em atributos; resultado_bruto sem diff.
    expect(diffV2!.querySelector('[data-diff-key="b"]')).not.toBeNull();
    expect(diffV2!.querySelector('[data-diff-key="a"]')).toBeNull();
    expect(diffV2!.querySelector('[data-diff-key="x"]')).toBeNull();
    expect(
      diffV2!.querySelector('[data-diff-bucket="resultado_bruto"]')
    ).toBeNull();
  });

  it("toggle recolhe diff no segundo click", () => {
    const v1 = makeVersao({
      versao: 1,
      atributos: { a: 1 },
    });
    render(
      <GradeHistoricoModal versoes={[v1]} isOpen onClose={vi.fn()} />
    );
    const toggle = screen.getByTestId("grade-historico-toggle");
    fireEvent.click(toggle);
    expect(screen.getByTestId("grade-historico-diff")).toBeInTheDocument();
    expect(toggle).toHaveTextContent("Ocultar");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("grade-historico-diff")).toBeNull();
    expect(toggle).toHaveTextContent("Ver alterações");
  });

  it("omite toggle quando versão não tem diff (todas vazias)", () => {
    const v1 = makeVersao({
      versao: 1,
      atributos: {},
      resultado_bruto: {},
      resultado_calc: {},
    });
    render(
      <GradeHistoricoModal versoes={[v1]} isOpen onClose={vi.fn()} />
    );
    expect(screen.queryByTestId("grade-historico-toggle")).toBeNull();
  });
});

describe("GradeHistoricoModal — fechamento", () => {
  it("botão X (header) dispara onClose", () => {
    const onClose = vi.fn();
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByTestId("grade-historico-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("botão 'Fechar' do footer dispara onClose", () => {
    const onClose = vi.fn();
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByTestId("grade-historico-footer-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("click no backdrop (overlay) dispara onClose", () => {
    const onClose = vi.fn();
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={onClose}
      />
    );
    fireEvent.mouseDown(screen.getByTestId("grade-historico-overlay"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("click dentro do dialog NÃO dispara onClose", () => {
    const onClose = vi.fn();
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={onClose}
      />
    );
    fireEvent.mouseDown(screen.getByTestId("grade-historico-dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Escape dispara onClose", () => {
    const onClose = vi.fn();
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={onClose}
      />
    );
    fireEvent.keyDown(screen.getByTestId("grade-historico-dialog"), {
      key: "Escape",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("GradeHistoricoModal — acessibilidade", () => {
  it("dialog tem role=dialog, aria-modal=true, aria-labelledby", () => {
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={vi.fn()}
      />
    );
    const dialog = screen.getByTestId("grade-historico-dialog");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby", "grade-historico-title");
  });

  it("botão X tem aria-label 'Fechar histórico'", () => {
    render(
      <GradeHistoricoModal
        versoes={[makeVersao({ versao: 1 })]}
        isOpen
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTestId("grade-historico-close")).toHaveAttribute(
      "aria-label",
      "Fechar histórico"
    );
  });
});
