import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { hojeLocal } from "@/lib/domain/format";
import { FiltroTemporalControl } from "../FiltroTemporalControl";

describe("FiltroTemporalControl", () => {
  it("digitar início/fim chama onChange preservando o outro campo", () => {
    const onChange = vi.fn();
    render(<FiltroTemporalControl valor={{ inicio: null, fim: "2026-09-30" }} onChange={onChange} />);

    fireEvent.change(screen.getByTestId("mapas-filtro-temporal-inicio"), {
      target: { value: "2026-09-01" },
    });

    expect(onChange).toHaveBeenCalledWith({ inicio: "2026-09-01", fim: "2026-09-30" });
  });

  it("limpar campo (valor vazio) vira null, não string vazia", () => {
    const onChange = vi.fn();
    render(<FiltroTemporalControl valor={{ inicio: "2026-09-01", fim: null }} onChange={onChange} />);

    fireEvent.change(screen.getByTestId("mapas-filtro-temporal-inicio"), {
      target: { value: "" },
    });

    expect(onChange).toHaveBeenCalledWith({ inicio: null, fim: null });
  });

  it("preset de 30 dias gera range terminando hoje", () => {
    const onChange = vi.fn();
    render(<FiltroTemporalControl valor={{ inicio: null, fim: null }} onChange={onChange} />);

    fireEvent.click(screen.getByTestId("mapas-filtro-temporal-preset-30"));

    const chamada = onChange.mock.calls[0][0];
    // "Hoje" é o dia em America/Sao_Paulo (hojeLocal, T-201), não o UTC:
    // entre 21h e 24h de Brasília os dois divergem.
    expect(chamada.fim).toBe(hojeLocal(new Date()));
    expect(chamada.inicio < chamada.fim).toBe(true);
  });

  // T-49: o antigo botão "Tudo" (que zerava o filtro e prometia histórico
  // ilimitado) virou "24 meses" — o teto real que o servidor consulta. Um
  // botão que promete "tudo" e entrega 24 meses seria exatamente a UI
  // mentirosa que a auditoria flagrou.
  it("botão de 24 meses pede o teto explícito, não um filtro vazio", () => {
    const onChange = vi.fn();
    render(<FiltroTemporalControl valor={{ inicio: "2026-01-01", fim: "2026-12-31" }} onChange={onChange} />);

    fireEvent.click(screen.getByTestId("mapas-filtro-temporal-maximo"));

    const chamada = onChange.mock.calls[0][0];
    const hoje = new Date();
    const esperadoInicio = new Date(hoje);
    esperadoInicio.setMonth(esperadoInicio.getMonth() - 24);

    expect(chamada.fim).toBe(hojeLocal(hoje));
    // O ponto do teste: pede um início EXPLÍCITO de ~24 meses atrás — não
    // `null`, que o servidor resolveria como os 90 dias padrão.
    expect(chamada.inicio).toBe(hojeLocal(esperadoInicio));
    expect(chamada.inicio < chamada.fim).toBe(true);
  });

  it("não oferece mais um botão que zera o filtro", () => {
    render(<FiltroTemporalControl valor={{ inicio: null, fim: null }} onChange={vi.fn()} />);

    expect(screen.queryByTestId("mapas-filtro-temporal-limpar")).toBeNull();
  });

  it("avisa quando a janela pedida foi recortada no teto", () => {
    render(
      <FiltroTemporalControl
        valor={{ inicio: "2015-01-01", fim: "2026-09-13" }}
        onChange={vi.fn()}
        janela={{ inicio: "2024-09-13", fim: "2026-09-13", truncada: true }}
      />
    );

    expect(screen.getByTestId("mapas-filtro-temporal-truncada")).toHaveTextContent(
      /recortado no máximo de 24 meses/i
    );
  });

  it("não avisa nada quando a janela coube inteira", () => {
    render(
      <FiltroTemporalControl
        valor={{ inicio: "2026-09-01", fim: "2026-09-13" }}
        onChange={vi.fn()}
        janela={{ inicio: "2026-09-01", fim: "2026-09-13", truncada: false }}
      />
    );

    expect(screen.queryByTestId("mapas-filtro-temporal-truncada")).toBeNull();
  });
});
