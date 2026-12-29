import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ retirar: vi.fn(), cancelar: vi.fn(), decidir: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/(operacao)/recebimento/actions", () => ({ darCienciaAction: vi.fn(), decidirPecaAction: h.decidir }));
vi.mock("@/app/(operacao)/sondagens/testemunho/envios/actions", () => ({ retirarDoEnvioAction: h.retirar, cancelarEnvioAction: h.cancelar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));

import { CancelarEnvio, DecidirPeca, RetirarDoEnvio } from "../[id]/MudarEnvio";

beforeEach(() => vi.clearAllMocks());

describe("Decidir sobre a peça danificada", () => {
  const abrir = (atual: "ensaiar" | "nova_extracao" | null = null) => {
    render(<DecidirPeca envioId="e1" recebimentoId="r1" codigo="CPA-0001" atual={atual} />);
    fireEvent.click(screen.getByRole("button", { name: /CPA-0001/ }));
    return within(screen.getByRole("dialog"));
  };

  it("exige a escolha e o motivo; grava e atualiza a página", async () => {
    h.decidir.mockResolvedValue({ ok: true });
    const d = abrir();
    const confirmar = d.getByRole("button", { name: "Confirmar decisão" });
    expect(confirmar).toBeDisabled();
    fireEvent.change(d.getByLabelText(/Motivo da decisão/), { target: { value: " trinca só na borda " } });
    fireEvent.click(confirmar);
    expect(await d.findByRole("alert")).toHaveTextContent(/Escolha ensaiar assim mesmo ou pedir nova extração/);
    expect(h.decidir).not.toHaveBeenCalled();
    fireEvent.click(d.getByRole("radio", { name: /Ensaiar assim mesmo/ }));
    fireEvent.click(confirmar);
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(h.decidir).toHaveBeenCalledWith("e1", "r1", "ensaiar", "trinca só na borda");
  });

  it("já decidida: o botão muda de nome e a decisão atual vem marcada; recusa fica no diálogo", async () => {
    h.decidir.mockResolvedValue({ ok: false, error: "Esta decisão já está em vigor." });
    const d = abrir("nova_extracao");
    expect(screen.getByRole("button", { name: "Mudar decisão sobre CPA-0001", hidden: true })).toBeInTheDocument();
    expect(d.getByRole("radio", { name: /Pedir nova extração/ })).toBeChecked();
    fireEvent.change(d.getByLabelText(/Motivo da decisão/), { target: { value: "m" } });
    fireEvent.click(d.getByRole("button", { name: "Confirmar decisão" }));
    expect(await d.findByRole("alert")).toHaveTextContent("Esta decisão já está em vigor.");
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

describe("Retirar do envio e cancelar envio", () => {
  it("retirar exige motivo, chama a action com o texto e atualiza a página", async () => {
    h.retirar.mockResolvedValue({ ok: true });
    render(<RetirarDoEnvio envioId="e1" sondagemId="s1" codigo="CPA-0001" />);
    fireEvent.click(screen.getByRole("button", { name: "Retirar CPA-0001 do envio" }));
    const dialogo = screen.getByRole("dialog");
    const confirmar = within(dialogo).getByRole("button", { name: "Retirar do envio" });
    expect(confirmar).toBeDisabled();
    fireEvent.change(within(dialogo).getByRole("textbox"), { target: { value: " peça trocada " } });
    fireEvent.click(confirmar);
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(h.retirar).toHaveBeenCalledWith("e1", "s1", "peça trocada");
  });

  it("recusa do servidor mantém o diálogo aberto com a frase, e a página não atualiza", async () => {
    h.cancelar.mockResolvedValue({ ok: false, error: "Este envio já foi cancelado. Atualize a página." });
    render(<CancelarEnvio envioId="e1" codigo="G-0001" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar envio" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "engano" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText(/já foi cancelado/)).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("queda da conexão vira frase no diálogo", async () => {
    h.cancelar.mockRejectedValue(new Error("rede"));
    render(<CancelarEnvio envioId="e1" codigo="G-0001" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar envio" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "engano" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(await screen.findByText(/Sem resposta do servidor/)).toBeInTheDocument();
  });
});
