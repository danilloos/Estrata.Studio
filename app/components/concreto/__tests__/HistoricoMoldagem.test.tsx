import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { HistoricoMoldagem, MoldagemCancelada } from "../HistoricoMoldagem";

describe("HistoricoMoldagem", () => {
  it("sem registro, não mostra a seção", () => {
    const { container } = render(<HistoricoMoldagem registros={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("mostra quando, quem, o motivo e o que mudou de e para, em frases", () => {
    render(
      <HistoricoMoldagem
        registros={[
          {
            tipo: "correcao",
            motivo: "Data digitada errada",
            antes: { data_moldagem: "2026-12-01" },
            depois: { data_moldagem: "2026-12-05" },
            feito_em: "2026-12-06T13:30:00Z",
            feito_por: "Maria",
          },
        ]}
      />
    );
    expect(screen.getByRole("heading", { name: "Histórico" })).toBeTruthy();
    const item = screen.getByTestId("historico-item").textContent ?? "";
    expect(item).toContain("Maria");
    expect(item).toContain("Data digitada errada");
    expect(item).toContain("Data da moldagem: de 01/12/2026 para 05/12/2026");
    expect(item).toContain("06/12/2026");
  });

  it("autor que a tela não lê vira frase neutra", () => {
    render(
      <HistoricoMoldagem
        registros={[{ tipo: "cancelamento", motivo: "Engano", antes: { cancelada: false }, depois: { cancelada: true }, feito_em: "2026-12-06T13:30:00Z", feito_por: null }]}
      />
    );
    expect(screen.getByTestId("historico-item").textContent).toContain("Moldagem cancelada");
    expect(screen.getByTestId("historico-item").textContent).toContain("Usuário não identificado");
  });
});

describe("MoldagemCancelada", () => {
  it("avisa no topo com motivo, quem e quando", () => {
    render(<MoldagemCancelada motivo="Cadastrada por engano" por="Maria" em="2026-12-06T13:30:00Z" />);
    const aviso = screen.getByTestId("moldagem-cancelada");
    expect(aviso.getAttribute("role")).toBe("status");
    expect(aviso.textContent).toContain("Moldagem cancelada");
    expect(aviso.textContent).toContain("Cadastrada por engano");
    expect(aviso.textContent).toContain("Maria");
    expect(aviso.textContent).toContain("06/12/2026");
  });
});
