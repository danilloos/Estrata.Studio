import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const actionMock = vi.fn();
vi.mock("../actions", () => ({ recalcularFichasDoTracoAction: (...a: unknown[]) => actionMock(...a) }));

import { RecalcularFichasDoTraco } from "../RecalcularFichasDoTraco";

const RES = { total: 3, mudariamAbertas: 2, mudariamTerminais: 1, recalculadas: 2, falhas: 0 };

beforeEach(() => actionMock.mockReset());

describe("RecalcularFichasDoTraco", () => {
  it("simular manda modo simular e mostra a contagem, avisando que terminais não mudam", async () => {
    actionMock.mockResolvedValue({ ok: true, simulado: true, resultado: RES });
    render(<RecalcularFichasDoTraco dosagemId="d1" />);
    fireEvent.click(screen.getByTestId("dosagem-recalcular-simular"));
    const txt = await screen.findByTestId("dosagem-recalcular-resultado");
    const fd = actionMock.mock.calls[0][1] as FormData;
    expect(fd.get("id")).toBe("d1");
    expect(fd.get("modo")).toBe("simular");
    expect(txt).toHaveTextContent("Simulação: 3 ficha(s)");
    expect(txt).toHaveTextContent("2 aberta(s) mudariam");
    expect(txt).toHaveTextContent("1 validada(s)/reprovada(s) mudariam e não são alteradas");
  });

  it("aplicar manda modo aplicar e mostra o que foi recalculado", async () => {
    actionMock.mockResolvedValue({ ok: true, simulado: false, resultado: RES });
    render(<RecalcularFichasDoTraco dosagemId="d1" />);
    fireEvent.click(screen.getByTestId("dosagem-recalcular-aplicar"));
    const txt = await screen.findByTestId("dosagem-recalcular-resultado");
    expect((actionMock.mock.calls[0][1] as FormData).get("modo")).toBe("aplicar");
    expect(txt).toHaveTextContent("Aplicado:");
    expect(txt).toHaveTextContent("2 recalculada(s) · 0 falha(s)");
  });

  it("erro da action aparece como alerta", async () => {
    actionMock.mockResolvedValue({ ok: false, error: "Aplicar o recálculo exige o administrador do cliente." });
    render(<RecalcularFichasDoTraco dosagemId="d1" />);
    fireEvent.click(screen.getByTestId("dosagem-recalcular-aplicar"));
    expect(await screen.findByRole("alert")).toHaveTextContent("exige o administrador");
  });
});
