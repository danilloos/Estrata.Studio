import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * Teste de produção (laboratório): "Ligar equipamento" gravava, mas o painel seguia em "Equipamentos (0)" até recarregar a
 * página. O painel só se atualizava pelas propriedades vindas do servidor (via `router.refresh()`); quando a atualização
 * não chega, nada mudava na tela. Agora o painel aplica na hora o que a ação confirmou e depois acompanha o servidor.
 * Aqui `router.refresh()` não faz nada (simula a atualização que não chegou).
 */
const h = vi.hoisted(() => ({ ligar: vi.fn(), soltar: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("../../actions", () => ({ ligarEquipamentoFichaAction: h.ligar, soltarEquipamentoFichaAction: h.soltar }));

import { EquipamentosLaboratorio } from "../EquipamentosLaboratorio";

const EQ1 = { id: "e1", codigo: "EQ-1", descricao: "Prensa" };
const EQ2 = { id: "e2", codigo: "EQ-2", descricao: "Estufa" };

beforeEach(() => {
  h.ligar.mockReset().mockResolvedValue({ ok: true });
  h.soltar.mockReset().mockResolvedValue({ ok: true });
  h.refresh.mockReset();
});

describe("EquipamentosLaboratorio — lista na tela sem recarregar", () => {
  it("ligar: o equipamento entra na lista na hora e sai das opções", async () => {
    render(<EquipamentosLaboratorio fichaId="f1" ligados={[]} disponiveis={[EQ1, EQ2]} editavel />);
    fireEvent.change(screen.getByTestId("ficha-equipamento-escolher"), { target: { value: "e1" } });
    fireEvent.click(screen.getByTestId("ficha-equipamento-ligar"));
    await waitFor(() => expect(screen.getByText("Equipamentos (1)")).toBeInTheDocument());
    expect(screen.getByText(/EQ-1 · Prensa/, { selector: "span" })).toBeInTheDocument();
    expect(screen.getByTestId("ficha-equipamento-soltar-e1")).toBeInTheDocument();
    expect(h.refresh).toHaveBeenCalled();
  });

  it("soltar: o equipamento sai da lista na hora", async () => {
    render(<EquipamentosLaboratorio fichaId="f1" ligados={[EQ1]} disponiveis={[EQ1, EQ2]} editavel />);
    fireEvent.click(screen.getByTestId("ficha-equipamento-soltar-e1"));
    await waitFor(() => expect(screen.getByText("Equipamentos (0)")).toBeInTheDocument());
    expect(screen.getByText("Nenhum equipamento ligado a esta ficha.")).toBeInTheDocument();
  });

  it("ação recusada: a lista não muda e o erro aparece", async () => {
    h.ligar.mockResolvedValue({ ok: false, error: "Recusado." });
    render(<EquipamentosLaboratorio fichaId="f1" ligados={[]} disponiveis={[EQ1]} editavel />);
    fireEvent.change(screen.getByTestId("ficha-equipamento-escolher"), { target: { value: "e1" } });
    fireEvent.click(screen.getByTestId("ficha-equipamento-ligar"));
    await waitFor(() => expect(screen.getByTestId("ficha-equipamento-erro")).toHaveTextContent("Recusado."));
    expect(screen.getByText("Equipamentos (0)")).toBeInTheDocument();
  });

  it("o servidor manda outra lista (atualização chegou): a tela segue o servidor", () => {
    const { rerender } = render(<EquipamentosLaboratorio fichaId="f1" ligados={[]} disponiveis={[EQ1]} editavel />);
    rerender(<EquipamentosLaboratorio fichaId="f1" ligados={[EQ1]} disponiveis={[EQ1]} editavel />);
    expect(screen.getByText("Equipamentos (1)")).toBeInTheDocument();
  });
});

describe("EquipamentosLaboratorio — largura igual à dos outros cartões (1280 px)", () => {
  it("o cartão fica dentro do mesmo recipiente dos outros blocos da ficha (p-6, máx. 1400 px, centrado)", () => {
    render(<EquipamentosLaboratorio fichaId="f1" ligados={[EQ1]} disponiveis={[EQ1]} editavel />);
    const cartao = screen.getByTestId("ficha-equipamentos-lab");
    const recipiente = cartao.parentElement!;
    expect(recipiente.className).toContain("p-6");
    expect(recipiente.className).toContain("max-w-[1400px]");
    expect(recipiente.className).toContain("mx-auto");
    expect(cartao.className).toContain("rounded-lg");
  });
});
