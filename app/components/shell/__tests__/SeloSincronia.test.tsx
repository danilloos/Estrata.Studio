import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ fila: {} as Record<string, unknown>, opcoes: undefined as unknown }));
vi.mock("@/lib/offline/useOfflineQueue", () => ({
  useOfflineQueue: (opcoes: unknown) => {
    h.opcoes = opcoes;
    return h.fila;
  },
}));

import { SeloSincronia } from "../SeloSincronia";

const VAZIA = { items: [], online: true, pendingCount: 0, errorCount: 0, outraObraCount: 0 };
const selo = (fila: object) => {
  h.fila = { ...VAZIA, ...fila };
  return render(<SeloSincronia />).container.querySelector("[data-tone]");
};

beforeEach(() => {
  h.opcoes = undefined;
});

describe("selo de sincronia do alto da tela", () => {
  it("só diz Sincronizado, em verde, com conexão e fila vazia", () => {
    expect(selo({})).toHaveAttribute("data-tone", "success");
    expect(screen.getByText("Sincronizado")).toBeInTheDocument();
  });

  it("sem conexão fica amarelo, mesmo com registro esperando", () => {
    expect(selo({ online: false, pendingCount: 2 })).toHaveAttribute("data-tone", "attention");
    expect(screen.getByText("Sem conexão")).toBeInTheDocument();
  });

  it("conta o que falta enviar, inclusive o registro feito em outra obra", () => {
    expect(selo({ pendingCount: 2, outraObraCount: 1 })).toHaveAttribute("data-tone", "attention");
    expect(screen.getByText("3 a enviar")).toBeInTheDocument();
  });

  it("erro vence os outros estados e fica vermelho", () => {
    expect(selo({ online: false, pendingCount: 2, errorCount: 1 })).toHaveAttribute("data-tone", "danger");
    expect(screen.getByText("1 com erro")).toBeInTheDocument();
  });

  it("antes de ler a fila não afirma nada", () => {
    expect(selo({ items: null })).toBeNull();
  });

  it("só lê a fila: quem envia é o aviso do canto", () => {
    selo({});
    expect(h.opcoes).toEqual({ soLeitura: true });
  });
});
