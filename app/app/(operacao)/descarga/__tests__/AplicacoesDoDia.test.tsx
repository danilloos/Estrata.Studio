import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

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

  it("0204 (P6): sem permissão de fechar (podeFechar=false) não há botão, só a frase da regra", () => {
    render(<AplicacoesDoDia aplicacoes={[{ ...AP, podeFechar: false }]} />);
    expect(screen.queryByRole("button", { name: "Fechar aplicação" })).toBeNull();
    expect(screen.getByTestId("so-quem-abriu")).toHaveTextContent(/quem abriu.*gestor.*administrador/i);
  });

  it("sem aplicação aberta: nada a mostrar", () => {
    const { container } = render(<AplicacoesDoDia aplicacoes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  // Fatia 4 (DECISÃO-223): o destaque deixa de ser "dia anterior" e passa a ser "aberta há mais de 12 horas".
  it("fatia 4: aberta há mais de 12 horas aparece em destaque, com a data e o texto 'Aberta há N horas. Feche informando a área.'", () => {
    render(<AplicacoesDoDia aplicacoes={[]} anteriores={[{ ...AP, id: "a-0", data: "2026-12-01", abertaEm: "2026-12-01T10:00:00-03:00" }]}
      agora="2026-12-03T10:00:00-03:00" />);
    const destaque = screen.getByRole("region", { name: /mais de 12 horas/i });
    expect(destaque).toHaveTextContent("01/12/2026");
    expect(destaque).toHaveTextContent(/área em aberto/i);
    expect(destaque).toHaveTextContent("Aberta há 48 horas. Feche informando a área.");
    expect(screen.getByRole("button", { name: "Fechar aplicação" })).toBeInTheDocument();
  });

  it("fatia 4: a de ontem à noite, com menos de 12 horas, NÃO é destacada (fica na lista normal, sem o aviso)", () => {
    render(<AplicacoesDoDia aplicacoes={[{ ...AP, data: "2026-12-15", abertaEm: "2026-12-15T22:00:00-03:00" }]} agora="2026-12-16T09:59:00-03:00" />);
    expect(screen.queryByRole("region", { name: /mais de 12 horas/i })).toBeNull();
    expect(screen.queryByText(/Aberta há/)).toBeNull();
    expect(screen.getByRole("region", { name: /Aplicações abertas/i })).toHaveTextContent("15/12/2026");
  });

  it("fatia 4: exatamente 12 horas ainda não destaca; 12 h e 1 min destaca", () => {
    const ap = { ...AP, data: "2026-12-15", abertaEm: "2026-12-15T20:00:00-03:00" };
    const { rerender } = render(<AplicacoesDoDia aplicacoes={[ap]} agora="2026-12-16T08:00:00-03:00" />);
    expect(screen.queryByRole("region", { name: /mais de 12 horas/i })).toBeNull();
    rerender(<AplicacoesDoDia aplicacoes={[ap]} agora="2026-12-16T08:01:00-03:00" />);
    expect(screen.getByRole("region", { name: /mais de 12 horas/i })).toHaveTextContent("Aberta há 12 horas. Feche informando a área.");
  });

  it("fatia 4: esquecida e recente convivem; só a esquecida vai para o destaque; a esquecida fecha com a área", async () => {
    const velha = { ...AP, id: "a-velha", data: "2026-12-14", abertaEm: "2026-12-14T08:00:00-03:00" };
    const nova = { ...AP, id: "a-nova", data: "2026-12-16", abertaEm: "2026-12-16T07:00:00-03:00" };
    render(<AplicacoesDoDia aplicacoes={[velha, nova]} agora="2026-12-16T09:00:00-03:00" />);
    const destaque = screen.getByRole("region", { name: /mais de 12 horas/i });
    expect(destaque).toHaveTextContent("Aberta há 49 horas");
    expect(screen.getByRole("region", { name: /Aplicações abertas/i })).not.toHaveTextContent("Aberta há");
    fireEvent.click(within(destaque).getByRole("button", { name: "Fechar aplicação" }));
    fireEvent.change(within(destaque).getByLabelText(/^Área/), { target: { value: "120" } });
    await act(async () => {
      fireEvent.click(within(destaque).getByRole("button", { name: "Confirmar fechamento" }));
    });
    expect((h.fechar.mock.calls[0][1] as FormData).get("aplicacao_id")).toBe("a-velha");
    expect((h.fechar.mock.calls[0][1] as FormData).get("area_m2")).toBe("120");
  });

  it("fatia 4: sem 'agora' (ou sem o momento da abertura) nada é destacado — nunca inventa o aviso", () => {
    render(<AplicacoesDoDia aplicacoes={[{ ...AP, data: "2026-12-01" }]} />);
    expect(screen.queryByRole("region", { name: /mais de 12 horas/i })).toBeNull();
    expect(screen.queryByText(/Aberta há/)).toBeNull();
  });
});
