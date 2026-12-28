import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ retirar: vi.fn(), cancelar: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/(operacao)/sondagens/testemunho/envios/actions", () => ({ retirarDoEnvioAction: h.retirar, cancelarEnvioAction: h.cancelar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));

import { CancelarEnvio, RetirarDoEnvio } from "../[id]/MudarEnvio";

beforeEach(() => vi.clearAllMocks());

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
