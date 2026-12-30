/** P-06 — descrição da NC: erro do campo visível e limite de 2.000 no textarea. */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NcFormPanel } from "../NcFormPanel";
import { EVENTO_SESSAO_EXPIRADA } from "@/lib/session-timeout";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/ui/FormPanel", () => ({
  FormPanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe("NcFormPanel — descrição (P-06)", () => {
  it("o textarea limita a 2.000 caracteres", () => {
    render(<NcFormPanel action={vi.fn()} />);
    expect(screen.getByLabelText("Descrição")).toHaveAttribute("maxlength", "2000");
  });

  it("F8: sessão caída não vira 'Falha de rede': repassa ao aviso de sessão expirada", async () => {
    const ouvinte = vi.fn();
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, ouvinte);
    const action = vi.fn().mockRejectedValue(new Error("An unexpected response was received from the server."));
    render(<NcFormPanel action={action} />);
    fireEvent.submit(screen.getByTestId("nc-form"));
    await waitFor(() => expect(ouvinte).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/falha de rede/i)).not.toBeInTheDocument();
    window.removeEventListener(EVENTO_SESSAO_EXPIRADA, ouvinte);
  });

  it("erro de rede de verdade continua mostrando 'Falha de rede'", async () => {
    const action = vi.fn().mockRejectedValue(new Error("Failed to fetch"));
    render(<NcFormPanel action={action} />);
    fireEvent.submit(screen.getByTestId("nc-form"));
    expect(await screen.findByText(/falha de rede/i)).toBeInTheDocument();
  });

  it("mostra a mensagem do campo quando a action recusa a descrição", async () => {
    const action = vi.fn().mockResolvedValue({
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { descricao: "Descrição deve ter no máximo 2000 caracteres." },
    });
    render(<NcFormPanel action={action} />);
    fireEvent.submit(screen.getByTestId("nc-form"));
    await waitFor(() =>
      expect(screen.getByText("Descrição deve ter no máximo 2000 caracteres.")).toBeInTheDocument()
    );
  });
});
