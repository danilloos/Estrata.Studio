import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ trocar: vi.fn() }));
vi.mock("@/lib/caminhao/actions", () => ({ trocarMotoristaAction: h.trocar }));

import { MotoristaCampo } from "../MotoristaCampo";

beforeEach(() => {
  vi.clearAllMocks();
  h.trocar.mockResolvedValue({ ok: true });
});

describe("MotoristaCampo (DECISÃO-79)", () => {
  it("mostra nome e WhatsApp formatado e o botão Trocar para quem pode", () => {
    render(<MotoristaCampo caminhaoId="c1" motorista={{ nome: "Zé", whatsapp: "5571999998888" }} podeTrocar />);
    expect(screen.getByText("Motorista: Zé ((71) 99999-8888)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trocar" })).toBeInTheDocument();
  });

  it("quem não pode trocar não vê o botão", () => {
    render(<MotoristaCampo caminhaoId="c1" motorista={{ nome: "Zé", whatsapp: "5571999998888" }} podeTrocar={false} />);
    expect(screen.queryByRole("button", { name: "Trocar" })).toBeNull();
  });

  it("sem motorista o formulário já abre; salvar chama a action com o caminhão", async () => {
    const onTrocado = vi.fn();
    render(<MotoristaCampo caminhaoId="c1" motorista={null} podeTrocar onTrocado={onTrocado} />);
    fireEvent.change(screen.getByLabelText(/nome do motorista/i), { target: { value: "Novo" } });
    fireEvent.change(screen.getByLabelText(/whatsapp/i), { target: { value: "71999998888" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar motorista/i }));
    await waitFor(() => expect(onTrocado).toHaveBeenCalledWith({ nome: "Novo", whatsapp: "5571999998888" }));
    const fd = h.trocar.mock.calls[0][1] as FormData;
    expect(fd.get("caminhao_id")).toBe("c1");
    expect(fd.get("motorista_nome")).toBe("Novo");
  });

  it("erro de campo aparece no campo", async () => {
    h.trocar.mockResolvedValue({ ok: false, error: "Verifique", fieldErrors: { motorista_whatsapp: "WhatsApp inválido" } });
    render(<MotoristaCampo caminhaoId="c1" motorista={null} podeTrocar />);
    fireEvent.click(screen.getByRole("button", { name: /salvar motorista/i }));
    expect(await screen.findByText("WhatsApp inválido")).toBeInTheDocument();
  });
});
