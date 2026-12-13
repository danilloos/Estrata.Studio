import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ fechar: vi.fn() }));
vi.mock("@/lib/descarga/actions", () => ({ fecharAplicacaoAction: h.fechar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { AplicacoesDoDia } from "../AplicacoesDoDia";

const AP = { id: "a-1", trechoId: "t-1", trecho: "BR-116 km 400+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 28.5 };

beforeEach(() => h.fechar.mockReset().mockResolvedValue({ ok: true }));

describe("AplicacoesDoDia (6b: fechar a aplicação do dia)", () => {
  it("aplicação aberta mostra a soma das descargas e a área 'em aberto'", () => {
    render(<AplicacoesDoDia aplicacoes={[AP]} />);
    expect(screen.getByText(/28,500 t/)).toBeInTheDocument();
    expect(screen.getByText(/área em aberto/i)).toBeInTheDocument();
  });

  it("fecha com comprimento × largura (calcula a área na tela) e manda à action", async () => {
    render(<AplicacoesDoDia aplicacoes={[AP]} />);
    fireEvent.click(screen.getByRole("button", { name: "Fechar aplicação" }));
    fireEvent.change(screen.getByLabelText(/Comprimento/), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(/Largura/), { target: { value: "3,5" } });
    expect(screen.getByText(/350,000 m²/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirmar fechamento" }));
    });
    const fd = h.fechar.mock.calls[0][1] as FormData;
    expect([fd.get("aplicacao_id"), fd.get("comprimento_m"), fd.get("largura_m")]).toEqual(["a-1", "100", "3,5"]);
  });

  it("sem aplicação aberta: nada a mostrar", () => {
    const { container } = render(<AplicacoesDoDia aplicacoes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("6c (DECISÃO-92): aberta de dia anterior aparece em destaque, com a data, para fechar", () => {
    render(<AplicacoesDoDia aplicacoes={[]} anteriores={[{ ...AP, id: "a-0", data: "2026-12-01" }]} />);
    const destaque = screen.getByRole("region", { name: /de dias anteriores/i });
    expect(destaque).toHaveTextContent("01/12/2026");
    expect(destaque).toHaveTextContent(/área em aberto/i);
    expect(screen.getByRole("button", { name: "Fechar aplicação" })).toBeInTheDocument();
  });
});
