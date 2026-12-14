import { beforeEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MediaLote, type MediaLoteBloco } from "../MediaLote";
import { criterioMediaLote, type FichaMediaLote } from "@/lib/domain/usinagem/media_lote";

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ficha = (i: number, desvio: number | null): FichaMediaLote => ({
  fichaId: `id-${i}`,
  codigo: `FE20-00${i}`,
  dataColeta: `2026-11-0${i}`,
  status: "validado",
  desvio,
});

function bloco(titulo: string, desvios: number[], tolerancia = 0.2): MediaLoteBloco {
  return {
    chave: titulo === "Teor de ligante" ? "teor" : "espessura",
    titulo,
    resultado: criterioMediaLote({
      fichas: desvios.map((d, i) => ficha(i + 1, d)),
      tolerancia,
      unidade: "p.p.",
    }),
  };
}

const abrirNcMediaLoteAction = vi.hoisted(() => vi.fn());
vi.mock("../actions_nc", () => ({ abrirNcMediaLoteAction }));

describe("MediaLote — botão Abrir NC (DECISÃO-65)", () => {
  const reprovado = () => bloco("Teor de ligante", [0.5, 0.5, 0.5, 0.5]);
  // Resposta preparada e não consumida num teste não pode vazar para o seguinte.
  beforeEach(() => abrirNcMediaLoteAction.mockReset());

  it("aparece só com média reprovada e permissão", () => {
    const { rerender } = render(<MediaLote loteId="l1" blocos={[reprovado()]} podeAbrirNc />);
    expect(screen.getByRole("button", { name: /abrir nc/i })).toBeInTheDocument();

    rerender(<MediaLote loteId="l1" blocos={[reprovado()]} podeAbrirNc={false} />);
    expect(screen.queryByRole("button", { name: /abrir nc/i })).not.toBeInTheDocument();

    rerender(<MediaLote loteId="l1" blocos={[bloco("Teor de ligante", [0.1, 0.1, 0.1, 0.1])]} podeAbrirNc />);
    expect(screen.queryByRole("button", { name: /abrir nc/i })).not.toBeInTheDocument();

    rerender(<MediaLote loteId="l1" blocos={[bloco("Teor de ligante", [0.5])]} podeAbrirNc />);
    expect(screen.queryByRole("button", { name: /abrir nc/i })).not.toBeInTheDocument();
  });

  it("clique chama a action com lote e parâmetro e mostra o retorno; segundo clique avisa que já existe", async () => {
    abrirNcMediaLoteAction.mockResolvedValueOnce({ ok: true, id: "t1", jaExistia: false });
    abrirNcMediaLoteAction.mockResolvedValueOnce({ ok: true, id: "t1", jaExistia: true });
    render(<MediaLote loteId="l1" blocos={[reprovado()]} podeAbrirNc />);
    fireEvent.click(screen.getByRole("button", { name: /abrir nc/i }));
    expect(abrirNcMediaLoteAction).toHaveBeenCalledWith("l1", "teor");
    expect(await screen.findByText(/NC aberta/)).toBeInTheDocument();
    // No React 19 a mensagem pode aparecer antes de a transição terminar; com o botão ainda
    // desabilitado o segundo clique não vale (como para uma pessoa). Espera o botão voltar.
    await waitFor(() => expect(screen.getByRole("button", { name: /abrir nc/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /abrir nc/i }));
    expect(await screen.findByText(/já existe NC aberta/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ir para \/nc/i })).toHaveAttribute("href", "/nc");
  });

  it("erro da action: role=alert com token de erro; sucesso: role=status", async () => {
    abrirNcMediaLoteAction.mockResolvedValueOnce({ ok: false, error: "Falhou." });
    render(<MediaLote loteId="l1" blocos={[reprovado()]} podeAbrirNc />);
    fireEvent.click(screen.getByRole("button", { name: /abrir nc/i }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Falhou.");
    expect(alerta.className).toContain("text-status-block-dot");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("leitura das fichas falhou: mostra o aviso no lugar de 'não avaliada'", () => {
    render(<MediaLote loteId="l1" leituraFalhou blocos={[bloco("Teor de ligante", [0.1])]} />);
    expect(screen.getByText("Não foi possível ler as fichas do lote; recarregue a página.")).toBeInTheDocument();
    expect(screen.queryByText(/média não avaliada/)).not.toBeInTheDocument();
  });

  it("erro da action: mostra a mensagem e não mostra o link para /nc", async () => {
    abrirNcMediaLoteAction.mockResolvedValueOnce({ ok: false, error: "Só o gestor abre." });
    render(<MediaLote loteId="l1" blocos={[reprovado()]} podeAbrirNc />);
    fireEvent.click(screen.getByRole("button", { name: /abrir nc/i }));
    expect(await screen.findByText(/Só o gestor abre/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /ir para \/nc/i })).not.toBeInTheDocument();
  });

  it("erro que não começa com 'Só' também não mostra o link", async () => {
    abrirNcMediaLoteAction.mockResolvedValueOnce({ ok: false, error: "Falha ao abrir." });
    render(<MediaLote loteId="l1" blocos={[reprovado()]} podeAbrirNc />);
    fireEvent.click(screen.getByRole("button", { name: /abrir nc/i }));
    expect(await screen.findByText(/Falha ao abrir/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /ir para \/nc/i })).not.toBeInTheDocument();
  });
});

describe("MediaLote", () => {
  it("mostra 'n de 4 — média não avaliada' com menos de 4 fichas", () => {
    render(<MediaLote blocos={[bloco("Teor de ligante", [0.1, 0.1])]} />);
    expect(screen.getByText(/2 de 4 — média não avaliada/)).toBeInTheDocument();
    expect(screen.queryByText("Reprovado")).not.toBeInTheDocument();
  });

  it("aprovado: selo, uma contagem só e unidade no desvio de cada ficha", () => {
    render(<MediaLote blocos={[bloco("Teor de ligante", [0.1, 0.1, 0.1, 0.1])]} />);
    const sec = screen.getByTestId("media-lote-teor");
    expect(within(sec).getByText("Aprovado")).toBeInTheDocument();
    expect(within(sec).getByText(/4 fichas \(mín\. 4, máx\. 10\)/)).toBeInTheDocument();
    expect(within(sec).queryByText(/4 de 10/)).not.toBeInTheDocument();
    expect(within(sec).getAllByText(/desvio 0,10 p\.p\./)).toHaveLength(4);
    expect(within(sec).getByRole("link", { name: "FE20-001" })).toHaveAttribute("href", "/fichas/id-1");
  });

  it("fora do critério: selo reprovado", () => {
    render(<MediaLote blocos={[bloco("Teor de ligante", [0.5, 0.5, 0.5, 0.5])]} />);
    expect(screen.getByText("Reprovado")).toBeInTheDocument();
  });
});
