import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

// Toque no campo (DECISÃO-230 A): (1) o botão que existe no HTML do servidor avisa que ainda não está pronto;
// (2) dois toques rápidos em um botão que grava só gravam uma vez.
const h = vi.hoisted(() => ({ fechar: vi.fn(), registrar: vi.fn(), consultar: vi.fn() }));
vi.mock("@/lib/descarga/actions", () => ({
  fecharAplicacaoAction: h.fechar,
  registrarDescargaAction: h.registrar,
  consultarCargaAction: h.consultar,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/offline/useOnline", () => ({ useOnline: () => true }));
vi.mock("@/lib/offline/submit", () => ({
  enqueueOfflineOp: vi.fn(),
  isOffline: () => false,
  isNetworkError: (e: unknown) => e instanceof TypeError,
}));

import { AplicacoesDoDia } from "../AplicacoesDoDia";
import { LerCodigoCarga } from "../LerCodigoCarga";
import { DescargaForm } from "../DescargaForm";

const AP = { id: "a-1", trechoId: "t-1", trecho: "BR-999 km 10+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 28.5 };
const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");

beforeEach(() => {
  h.fechar.mockReset().mockResolvedValue({ ok: true });
  h.registrar.mockReset();
});

describe("Antes de a parte interativa carregar", () => {
  it("'Fechar aplicação' avisa que ainda não está pronto (aria-disabled), em vez de engolir o toque", () => {
    const b = doc(renderToString(<AplicacoesDoDia aplicacoes={[AP]} />)).querySelector("button")!;
    expect(b.textContent).toBe("Fechar aplicação");
    expect(b.getAttribute("aria-disabled"), "Esperava aria-disabled no HTML do servidor.").toBe("true");
    expect(b.getAttribute("data-pronto")).toBe("false");
  });

  it("depois de montar, 'Fechar aplicação' fica pronto e abre o painel", () => {
    render(<AplicacoesDoDia aplicacoes={[AP]} />);
    const b = screen.getByRole("button", { name: "Fechar aplicação" });
    expect(b.hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(b);
    expect(screen.getByRole("button", { name: "Confirmar fechamento" })).toBeInTheDocument();
  });

  it("'Conferir carga' avisa que ainda não está pronto", () => {
    const b = doc(renderToString(<LerCodigoCarga onCodigo={vi.fn()} />)).querySelector("button")!;
    expect(b.textContent).toContain("Conferir carga");
    expect(b.getAttribute("aria-disabled")).toBe("true");
  });

  it("os botões 'Somar à aplicação aberta' e 'Registrar descarga' nem existem no HTML do servidor (nascem depois, no aparelho)", () => {
    const html = renderToString(
      <DescargaForm
        obraId="o" usuarioId="u" trechos={[]} aplicacoes={[]} termometros={[]}
        marca={{ logo: { tipo: "texto", texto: "X" }, concessao: "X" }}
      />,
    );
    expect(html).not.toContain("Registrar descarga");
    expect(html).not.toContain("Somar à aplicação aberta");
  });
});

describe("Dois toques rápidos gravam uma vez só", () => {
  it("'Confirmar fechamento' tocado duas vezes manda UM fechamento", async () => {
    let solta!: (v: { ok: true }) => void;
    h.fechar.mockImplementation(() => new Promise((r) => { solta = r; }));
    render(<AplicacoesDoDia aplicacoes={[AP]} />);
    fireEvent.click(screen.getByRole("button", { name: "Fechar aplicação" }));
    fireEvent.change(screen.getByLabelText(/^Área/), { target: { value: "350" } });
    const confirmar = screen.getByRole("button", { name: "Confirmar fechamento" });
    await act(async () => {
      fireEvent.click(confirmar);
      fireEvent.click(confirmar);
    });
    expect(h.fechar, "Dois toques seguidos fecharam a aplicação duas vezes.").toHaveBeenCalledTimes(1);
    await act(async () => { solta({ ok: true }); });
  });
});
