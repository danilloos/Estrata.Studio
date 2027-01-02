import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";

/**
 * Importação de leituras: arquivo, referência do km escrito (SNV marcado), prévia e "Gravar".
 * "Gravar" fica desligado enquanto houver problema; a prévia diz quantos segmentos usaram o km escrito.
 */
const h = vi.hoisted(() => ({ analisar: vi.fn(), gravar: vi.fn(), refresh: vi.fn() }));

vi.mock("@/lib/pavimento/monitoracao/actions", () => ({
  analisarCargaAction: (fd: FormData) => h.analisar(fd),
  gravarCargaAction: (fd: FormData) => h.gravar(fd),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));

import { ImportarCarga } from "../[id]/importar/ImportarCarga";

const ID = "00000000-0000-0000-0000-0000000000c1";
const BOA = {
  ok: true,
  arquivo: "iri.xlsx",
  hash: "a".repeat(64),
  formato: "iri",
  segmentos: 12,
  porParametro: { IRI: 10, ATR: 2 },
  semLeitura: 1,
  porKmEscrito: 3,
  problemas: [],
  totalProblemas: 0,
  abasPuladas: [],
  semReferencia: [] as string[],
};

async function enviar() {
  const r = render(<ImportarCarga campanhaId={ID} />);
  const input = r.container.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "iri.xlsx")] } });
  await screen.findByText("Conferência do arquivo");
  return r;
}

beforeEach(() => {
  cleanup();
  for (const f of Object.values(h)) f.mockReset();
  h.analisar.mockResolvedValue(BOA);
});

describe("ImportarCarga", () => {
  it("a referência do km escrito abre com SNV marcado e vai junto com o arquivo e a campanha", async () => {
    render(<ImportarCarga campanhaId={ID} />);
    expect(screen.getByRole("radio", { name: /^SNV/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^PER/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /^PER/ }));
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "iri.xlsx")] } });
    await screen.findByText("Conferência do arquivo");
    const fd = h.analisar.mock.calls[0][0] as FormData;
    expect(fd.get("campanhaId")).toBe(ID);
    expect(fd.get("referencia")).toBe("PER");
    expect((fd.get("arquivo") as File).name).toBe("iri.xlsx");
  });

  it("a prévia diz quantos segmentos, por parâmetro, sem leitura e quantos usaram o km escrito", async () => {
    await enviar();
    expect(screen.getByText("12 segmentos no arquivo")).toBeInTheDocument();
    expect(screen.getByText(/3 segmentos usaram o km escrito/)).toBeInTheDocument();
    expect(screen.getByText(/1 segmento sem leitura/)).toBeInTheDocument();
    expect(screen.getByText(/IRI: 10/)).toBeInTheDocument();
  });

  it("sem problema, 'Gravar' liga e grava reenviando o arquivo com o hash", async () => {
    h.gravar.mockResolvedValue({ ok: true, cargaId: "k1" });
    await enviar();
    const gravar = screen.getByRole("button", { name: /^gravar/i });
    expect(gravar).toBeEnabled();
    fireEvent.click(gravar);
    await waitFor(() => expect(h.gravar).toHaveBeenCalled());
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("hash")).toBe(BOA.hash);
    expect(fd.get("campanhaId")).toBe(ID);
    expect(fd.get("referencia")).toBe("SNV");
    expect(await screen.findByText("Carga gravada")).toBeInTheDocument();
    expect(h.refresh).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /voltar à campanha/i })).toHaveAttribute("href", `/pavimento/${ID}`);
  });

  it("com problema, 'Gravar' fica desligado e os problemas aparecem com aba e linha", async () => {
    h.analisar.mockResolvedValue({
      ...BOA,
      totalProblemas: 2,
      problemas: [
        { aba: "Leituras", linha: 7, mensagem: "valor fora do intervalo" },
        { aba: "Leituras", linha: 9, mensagem: "sentido inválido" },
      ],
    });
    await enviar();
    expect(screen.getByRole("button", { name: /^gravar/i })).toBeDisabled();
    const tabela = screen.getByRole("table", { name: /problemas/i });
    expect(within(tabela).getByText("valor fora do intervalo")).toBeInTheDocument();
    expect(within(tabela).getByText("9")).toBeInTheDocument();
    expect(screen.queryByText(/mostrando/i)).toBeNull();
  });

  it("lista cortada em 200: diz 'mostrando 200 de N'", async () => {
    h.analisar.mockResolvedValue({
      ...BOA,
      totalProblemas: 350,
      problemas: Array.from({ length: 200 }, (_, i) => ({ aba: "Leituras", linha: i + 2, mensagem: "valor fora do intervalo" })),
    });
    await enviar();
    expect(screen.getByText(/mostrando 200 de 350/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^gravar/i })).toBeDisabled();
  });

  it("abas puladas aparecem com o nome", async () => {
    h.analisar.mockResolvedValue({ ...BOA, abasPuladas: ["Instruções", "Exemplo"] });
    await enviar();
    expect(screen.getByText(/abas que não foram lidas/i)).toHaveTextContent("Instruções, Exemplo");
  });

  it("concessão sem referência de km: diz o que falta e quem resolve, com todos os pares, mesmo fora da lista cortada", async () => {
    h.analisar.mockResolvedValue({
      ...BOA,
      totalProblemas: 252,
      semReferencia: ["BR-999/BA", "BR-997/BA"],
      problemas: Array.from({ length: 200 }, (_, i) => ({ aba: "Leituras", linha: i + 2, mensagem: "sem correspondência na referência de km" })),
    });
    await enviar();
    const aviso = screen.getByRole("alert");
    expect(aviso).toHaveTextContent(/BR-999\/BA/);
    expect(aviso).toHaveTextContent(/BR-997\/BA/);
    expect(aviso).toHaveTextContent(/referência de km dessa rodovia ainda não foi carregada/i);
    expect(aviso).toHaveTextContent(/administrador da plataforma/i);
    expect(within(aviso).queryByRole("link")).toBeNull();
    expect(aviso).not.toHaveTextContent(/cadastro rodoviário/i);
  });

  it("recusa do arquivo volta ao início com a frase e sem lista vazia", async () => {
    h.analisar.mockResolvedValue({ ok: false, error: "O arquivo está vazio." });
    render(<ImportarCarga campanhaId={ID} />);
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "iri.xlsx")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("O arquivo está vazio.");
  });

  it("erro ao gravar mostra a frase do servidor e mantém 'Gravar' disponível", async () => {
    h.gravar.mockResolvedValue({ ok: false, error: "Este trecho já tem leitura nesta campanha." });
    await enviar();
    fireEvent.click(screen.getByRole("button", { name: /^gravar/i }));
    expect(await screen.findByText("Este trecho já tem leitura nesta campanha.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^gravar/i })).toBeEnabled();
  });
});
