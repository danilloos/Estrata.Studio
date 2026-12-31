import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ ler: vi.fn(), soLab: vi.fn(), nome: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }), ehSoLaboratorio: h.soLab }));
vi.mock("@/lib/testemunho/envio", () => ({ lerEnvio: h.ler }));
vi.mock("@/lib/testemunho/queries", () => ({ nomeDaConcessionaria: h.nome }));

import GuiaTestemunhoPage from "../page";

const ID = "00000000-0000-4000-8000-0000000000f1";
const abrir = async (envio: string = ID) => render(await GuiaTestemunhoPage({ searchParams: Promise.resolve({ envio }) }));
const ENVIO = {
  id: ID,
  codigo: "G-0001",
  dataEnvio: "2026-01-20",
  transportadoPor: "João",
  observacao: null,
  laboratorio: { nome: "Lab Um", municipio: "Cidade", uf: "BA", endereco: null },
  cancelamento: null,
  testemunhos: [
    { sondagemId: "s1", codigo: "CPA-0001", local: "BR-999/BA, km 410+050", letras: ["A", "B"], caixa: "Caixa 1" },
    { sondagemId: "s2", codigo: "CPA-0002", local: "BR-999/BA, km 411+000", letras: ["A"], caixa: "Caixa 2" },
  ],
  retiradas: [],
};

describe("guia de envio de testemunhos", () => {
  beforeEach(() => {
    h.ler.mockReset();
    h.soLab.mockResolvedValue(false);
    h.nome.mockResolvedValue("Concessionária Fictícia");
  });

  it("quem só é laboratório não abre a guia", async () => {
    h.soLab.mockResolvedValue(true);
    await abrir();
    expect(screen.getByText("Guia não encontrada")).toBeInTheDocument();
    expect(h.ler).not.toHaveBeenCalled();
  });

  it("traz número, destino, quem leva, peças por caixa, QR do envio e as duas assinaturas", async () => {
    h.ler.mockResolvedValue({ ok: true, envio: ENVIO });
    await abrir();
    const guia = screen.getByTestId("guia-testemunho");
    for (const texto of ["Concessionária Fictícia", "G-0001", "20/01/2026", "Lab Um", "João", "Caixa 1", "Caixa 2", "CPA-0001", "A e B", "Entrega", "Recebimento no laboratório"]) {
      expect(guia).toHaveTextContent(texto);
    }
    expect(screen.getByTestId("qr-code").getAttribute("data-qr-value")).toMatch(new RegExp(`/sondagens/testemunho/envios/${ID}$`));
    expect(guia).toHaveTextContent("2 testemunhos, 3 peças, 2 caixas");
  });

  it("sem o nome da concessionária a guia não sai", async () => {
    h.ler.mockResolvedValue({ ok: true, envio: ENVIO });
    h.nome.mockResolvedValue(null);
    await abrir();
    expect(screen.getByText(/nome da concessionária não foi lido/)).toBeInTheDocument();
    expect(screen.queryByTestId("guia-testemunho")).toBeNull();
  });

  it("envio cancelado, inexistente ou com id inválido não imprime; leitura com erro diz que falhou", async () => {
    h.ler.mockResolvedValue({ ok: true, envio: { ...ENVIO, cancelamento: { em: "2026-01-21T12:00:00Z", por: "Ana", motivo: "engano" } } });
    await abrir();
    expect(screen.getByText("Envio cancelado")).toBeInTheDocument();
    expect(screen.queryByTestId("guia-testemunho")).toBeNull();
    h.ler.mockResolvedValue({ ok: true, envio: null });
    await abrir();
    expect(screen.getByText("Guia não encontrada")).toBeInTheDocument();
    h.ler.mockClear();
    await abrir("x");
    expect(h.ler).not.toHaveBeenCalled();
    h.ler.mockResolvedValue({ ok: false, error: "Não foi possível carregar o envio." });
    await abrir();
    expect(screen.getByText("Não foi possível carregar o envio.")).toBeInTheDocument();
  });
});
