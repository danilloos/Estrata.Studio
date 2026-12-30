import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ despachar: vi.fn(), push: vi.fn() }));
vi.mock("../actions", () => ({ despacharEnvioAction: h.despachar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: vi.fn() }) }));

import { MontarEnvio } from "../nova/MontarEnvio";

const t = (n: number, extra = {}) => ({
  id: `s${n}`,
  codigo: `CPA-000${n}`,
  local: `BR-999/BA, km 41${n}+000`,
  letras: ["A", "B"],
  extraidoEm: "2026-01-15T12:00:00Z",
  furoFechado: true,
  ...extra,
});
const montar = () =>
  render(
    <MontarEnvio
      hoje="2026-01-20"
      laboratorios={[{ id: "l1", nome: "Lab Um", local: "Cidade/BA" }]}
      testemunhos={[t(1), t(2, { furoFechado: false }), t(3, { extraidoEm: null })]}
    />,
  );
const marcar = (codigo: string) => fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(codigo) }));
const conferir = () => fireEvent.click(screen.getByRole("button", { name: "Conferir envio" }));
const preencher = () => {
  fireEvent.change(screen.getByLabelText(/laboratório de destino/i), { target: { value: "l1" } });
  fireEvent.change(screen.getByLabelText(/quem leva/i), { target: { value: "João" } });
};

beforeEach(() => vi.clearAllMocks());

describe("MontarEnvio", () => {
  it("testemunho não extraído aparece desabilitado, com o que falta", () => {
    montar();
    expect(screen.getByRole("checkbox", { name: /CPA-0003/ })).toBeDisabled();
    expect(screen.getByText(/marque como extraído/i)).toBeInTheDocument();
  });

  it("caixa nova só abre quando a atual tem peça; cada testemunho entra na caixa aberta", () => {
    montar();
    const abrir = screen.getByRole("button", { name: "Abrir caixa 2" });
    expect(abrir).toBeDisabled();
    marcar("CPA-0001");
    fireEvent.click(abrir);
    marcar("CPA-0002");
    expect(screen.getByLabelText("Caixa de CPA-0001")).toHaveValue("1");
    expect(screen.getByLabelText("Caixa de CPA-0002")).toHaveValue("2");
    expect(screen.getByTestId("resumo-caixas")).toHaveTextContent(/Caixa 1\s*1 testemunho/);
    expect(screen.getByTestId("resumo-caixas")).toHaveTextContent(/Caixa 2\s*1 testemunho/);
  });

  it("sem destino, sem quem leva ou sem testemunho não abre o resumo: diz o que falta em cada campo", () => {
    montar();
    conferir();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Escolha o laboratório de destino.")).toBeInTheDocument();
    expect(screen.getByText("Informe quem leva as peças.")).toBeInTheDocument();
    expect(screen.getByText("Marque ao menos um testemunho.")).toBeInTheDocument();
  });

  it("o resumo lista caixas e destino e avisa do furo aberto; só o segundo botão despacha", async () => {
    h.despachar.mockResolvedValue({ ok: true, id: "e1" });
    montar();
    preencher();
    marcar("CPA-0001");
    marcar("CPA-0002");
    conferir();
    const resumo = screen.getByRole("dialog");
    expect(resumo).toHaveTextContent("Lab Um");
    expect(resumo).toHaveTextContent("CPA-0001");
    expect(within(resumo).getByText(/furo de CPA-0002 ainda não foi fechado/i)).toBeInTheDocument();
    expect(h.despachar).not.toHaveBeenCalled();
    fireEvent.click(within(resumo).getByRole("button", { name: "Despachar envio" }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/sondagens/testemunho/envios/e1"));
    expect(h.despachar).toHaveBeenCalledWith({
      laboratorioId: "l1",
      data: "2026-01-20",
      transportadoPor: "João",
      observacao: "",
      pecas: [
        { sondagemId: "s1", caixa: 1 },
        { sondagemId: "s2", caixa: 1 },
      ],
    });
  });

  it("recusa do servidor aparece no resumo e mantém a montagem", async () => {
    h.despachar.mockResolvedValue({ ok: false, error: "Um dos testemunhos já está em outro envio." });
    montar();
    preencher();
    marcar("CPA-0001");
    conferir();
    fireEvent.click(screen.getByRole("button", { name: "Despachar envio" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("já está em outro envio");
    expect(h.push).not.toHaveBeenCalled();
  });
});
