import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ etiquetas: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }) }));
vi.mock("@/lib/concreto/queries", () => ({ etiquetasDaMoldagem: h.etiquetas }));
vi.mock("../../testemunho/BarraImpressao", () => ({ BarraImpressao: () => <div data-testid="barra" /> }));
vi.mock("@/components/concreto/EtiquetaConcreto", () => ({
  CSS_ETIQUETA_CONCRETO: "",
  FolhaEtiquetasConcreto: () => <div data-testid="folha" />,
}));

import EtiquetasConcretoImpressaoPage from "../page";

const ID = "00000000-0000-0000-0000-0000000000f1";
const abrir = async () => render(await EtiquetasConcretoImpressaoPage({ searchParams: Promise.resolve({ moldagem: ID }) }));

describe("página de etiquetas do concreto", () => {
  beforeEach(() => h.etiquetas.mockReset());

  it("moldagem cancelada: recusa com frase clara e não monta a folha de etiquetas", async () => {
    h.etiquetas.mockResolvedValue("cancelada");
    await abrir();
    expect(screen.getByText("Moldagem cancelada")).toBeTruthy();
    expect(screen.getByText(/não imprime etiqueta/i)).toBeTruthy();
    expect(screen.queryByTestId("folha")).toBeNull();
  });

  it("moldagem que não aparece: frase de sempre; com etiquetas, monta a folha", async () => {
    h.etiquetas.mockResolvedValue(null);
    await abrir();
    expect(screen.getByText(/não existe, ou não é da sua concessão/i)).toBeTruthy();
    h.etiquetas.mockResolvedValue([{ codigo: "CPC-0001-1" }]);
    await abrir();
    expect(screen.getByTestId("folha")).toBeTruthy();
  });
});
