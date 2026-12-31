import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SituacaoAssinatura } from "@/lib/ficha/assinatura";

const { assinar, refresh } = vi.hoisted(() => ({ assinar: vi.fn(), refresh: vi.fn() }));
vi.mock("../../actions", () => ({ assinarFichaAction: assinar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { AssinaturaDoLaudo, type AssinaturaDoLaudoProps } from "../AssinaturaDoLaudo";

const BASE: SituacaoAssinatura = {
  assinatura: null,
  anulada: false,
  pode_assinar: false,
  falta: null,
  laboratorios: [{ id: "l1", nome: "Laboratório Exemplo" }],
  responsaveis: ["Pessoa Exemplo"],
  resolvem: ["Admin Exemplo"],
};
const ASSINATURA = { nome: "Pessoa Exemplo", funcao: "Laboratorista responsável", laboratorio: "Laboratório Exemplo", em: "2031-08-02T15:30:00Z" };

const montar = (s: Partial<SituacaoAssinatura> | null, p: Partial<AssinaturaDoLaudoProps> = {}) => (
  <AssinaturaDoLaudo fichaId="f1" status="em_ensaio" versao={3} podeResolver={false} situacao={s && { ...BASE, ...s }} {...p} />
);

beforeEach(() => {
  assinar.mockReset().mockResolvedValue({ ok: true });
  refresh.mockReset();
});

describe("AssinaturaDoLaudo", () => {
  it("assinada: diz quem, função, laboratório e hora de Brasília, sem botão", () => {
    render(montar({ assinatura: ASSINATURA, pode_assinar: true }));
    expect(screen.getByTestId("ficha-assinatura-quem")).toHaveTextContent(
      "Assinado por Pessoa Exemplo, Laboratorista responsável, Laboratório Exemplo, em 02/08/2031 12:30."
    );
    expect(screen.queryByTestId("ficha-assinar")).toBeNull();
  });

  it("botão só para quem assina, com a ficha em ensaio", () => {
    const { rerender } = render(montar({}));
    expect(screen.queryByTestId("ficha-assinar")).toBeNull();
    expect(screen.getByText(/Quem assina: Pessoa Exemplo/)).toBeInTheDocument();
    rerender(montar({ pode_assinar: true }, { status: "em_coleta" }));
    expect(screen.queryByTestId("ficha-assinar")).toBeNull();
    rerender(montar({ pode_assinar: true }));
    expect(screen.getByTestId("ficha-assinar")).toBeInTheDocument();
  });

  it("grava a tela antes e assina a versão que o servidor conhece", async () => {
    const flush = vi.fn().mockResolvedValue(true);
    render(montar({ pode_assinar: true }, { gravacao: { flush, versaoAtual: () => 5, versao: null } }));
    fireEvent.click(screen.getByTestId("ficha-assinar"));
    await waitFor(() => expect(assinar).toHaveBeenCalledWith("f1", 5));
    expect(flush).toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent("Laudo assinado.");
    expect(refresh).toHaveBeenCalled();
  });

  it("gravação que falhou não assina; recusa aparece na tela", async () => {
    const flush = vi.fn().mockResolvedValueOnce(false);
    const { unmount } = render(montar({ pode_assinar: true }, { gravacao: { flush, versaoAtual: () => 5, versao: null } }));
    fireEvent.click(screen.getByTestId("ficha-assinar"));
    expect(await screen.findByRole("alert")).toHaveTextContent("ainda não foi gravada");
    expect(assinar).not.toHaveBeenCalled();
    unmount();
    assinar.mockResolvedValue({ ok: false, error: "Faltam campos." });
    render(montar({ pode_assinar: true }));
    fireEvent.click(screen.getByTestId("ficha-assinar"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Faltam campos.");
    expect(assinar).toHaveBeenCalledWith("f1", 3);
  });

  it("o que falta: atalho para quem resolve, nome de quem resolve para os outros", () => {
    const { rerender } = render(montar({ falta: "sem_laboratorio", laboratorios: [] }));
    expect(screen.getByTestId("ficha-assinatura-falta")).toHaveTextContent("Quem resolve: Admin Exemplo.");
    expect(screen.queryByRole("link")).toBeNull();
    rerender(montar({ falta: "sem_laboratorio", laboratorios: [] }, { podeResolver: true }));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/laboratorios");
    rerender(montar({ falta: "sem_responsavel" }, { podeResolver: true }));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/laboratorios/l1");
  });

  it("anulada avisa; antiga diz que é antiga; repetida sem assinatura não mostra nada; leitura que falhou avisa", () => {
    const { rerender, container } = render(montar({ anulada: true }));
    expect(screen.getByTestId("ficha-assinatura-anulada")).toBeInTheDocument();
    rerender(montar({}, { status: "validado" }));
    expect(screen.getByText("Validada antes da assinatura eletrônica.")).toBeInTheDocument();
    rerender(montar({}, { status: "repetido" }));
    expect(container).toBeEmptyDOMElement();
    rerender(montar(null));
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler a assinatura");
  });

  it("correção gravada numa ficha assinada: a tela lê a assinatura de novo", () => {
    const g = (versao: number | null) => ({ flush: vi.fn(), versaoAtual: () => 4, versao });
    const { rerender } = render(montar({ assinatura: ASSINATURA }, { gravacao: g(null) }));
    expect(refresh).not.toHaveBeenCalled();
    rerender(montar({ assinatura: ASSINATURA }, { gravacao: g(4) }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
