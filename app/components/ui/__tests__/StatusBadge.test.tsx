import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  StatusBadge,
  ALL_STATUS,
  statusTone,
  type StatusBadgeStatus,
} from "../StatusBadge";

describe("StatusBadge", () => {
  describe("render dos 17 status", () => {
    it.each(ALL_STATUS.map((s) => [s] as const))(
      "renderiza status %s sem erro",
      (status) => {
        expect(() => render(<StatusBadge status={status} />)).not.toThrow();
      }
    );

    it("expõe exatamente 17 status no ALL_STATUS", () => {
      expect(ALL_STATUS).toHaveLength(17);
    });
  });

  describe("labels default (pt-BR)", () => {
    it.each([
      ["valido", "Válido"],
      ["liberado", "Liberado"],
      ["conforme", "Conforme"],
      ["sincronizado", "Sincronizado"],
      ["concluida", "Concluída"],
      ["aprovado", "Aprovado"],
      ["atencao", "Atenção"],
      ["pendente", "Pendente"],
      ["em-execucao", "Em execução"],
      ["bloqueado", "Bloqueado"],
      ["nao-conforme", "Não conforme"],
      ["reprovado", "Reprovado"],
      ["rascunho", "Rascunho"],
      ["planejada", "Planejada"],
      ["obsoleto", "Obsoleta"],
    ] as const)("%s → %s", (status, expected) => {
      render(<StatusBadge status={status} />);
      expect(screen.getByText(expected)).toBeInTheDocument();
    });
  });

  describe("override de label", () => {
    it("respeita prop `label` custom", () => {
      render(<StatusBadge status="valido" label="OK custom" />);
      expect(screen.getByText("OK custom")).toBeInTheDocument();
      expect(screen.queryByText("Válido")).not.toBeInTheDocument();
    });
  });

  describe("mapeamento de tom (categoria visual)", () => {
    const successStatuses: StatusBadgeStatus[] = [
      "valido",
      "liberado",
      "conforme",
      "sincronizado",
      "concluida",
      "aprovado",
    ];
    const attentionStatuses: StatusBadgeStatus[] = [
      "atencao",
      "pendente",
      "em-execucao",
      "em_andamento",
    ];
    const dangerStatuses: StatusBadgeStatus[] = [
      "bloqueado",
      "nao-conforme",
      "reprovado",
    ];
    const neutralStatuses: StatusBadgeStatus[] = [
      "rascunho",
      "planejada",
      "obsoleto",
      "nao_iniciada",
    ];

    it.each(successStatuses)(
      "%s é tom success (verde)",
      (status) => {
        expect(statusTone(status)).toBe("success");
      }
    );
    it.each(attentionStatuses)(
      "%s é tom attention (âmbar)",
      (status) => {
        expect(statusTone(status)).toBe("attention");
      }
    );
    it.each(dangerStatuses)(
      "%s é tom danger (vermelho)",
      (status) => {
        expect(statusTone(status)).toBe("danger");
      }
    );
    it.each(neutralStatuses)(
      "%s é tom neutral (cinza)",
      (status) => {
        expect(statusTone(status)).toBe("neutral");
      }
    );

    // Cobertura: soma das categorias = 17 (regressão contra drop acidental)
    it("categorias cobrem 17 status sem sobreposição", () => {
      const all = [
        ...successStatuses,
        ...attentionStatuses,
        ...dangerStatuses,
        ...neutralStatuses,
      ];
      expect(new Set(all).size).toBe(17);
      expect(all).toHaveLength(17);
    });
  });

  describe("atributos data-* (introspecção p/ testes/e2e)", () => {
    it("expõe data-status e data-tone", () => {
      const { container } = render(<StatusBadge status="bloqueado" />);
      const badge = container.firstChild as HTMLElement;
      expect(badge.getAttribute("data-status")).toBe("bloqueado");
      expect(badge.getAttribute("data-tone")).toBe("danger");
    });
  });

  describe("dot sempre presente", () => {
    it("renderiza um único dot (span aria-hidden)", () => {
      const { container } = render(<StatusBadge status="valido" />);
      const dots = container.querySelectorAll("span[aria-hidden='true']");
      expect(dots).toHaveLength(1);
      // dot tem 6px (w-1.5 h-1.5 = 0.375rem = 6px)
      expect(dots[0].className).toMatch(/w-1\.5/);
      expect(dots[0].className).toMatch(/h-1\.5/);
      expect(dots[0].className).toMatch(/rounded-full/);
    });
  });
});
