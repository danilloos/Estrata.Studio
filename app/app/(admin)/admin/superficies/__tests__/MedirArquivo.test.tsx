import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const actionsMock = vi.hoisted(() => ({ descartarArquivoAction: vi.fn() }));
vi.mock("@/lib/admin/superficie/actions", () => actionsMock);

import { MedirArquivo } from "../MedirArquivo";
import type { RelatorioMedida } from "@/lib/admin/superficie/medir";

class FalsoWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessageerror: ((e: unknown) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  emitir(data: unknown) {
    act(() => this.onmessage?.({ data }));
  }
}

const REL: RelatorioMedida = {
  nome: "levantamento.xml",
  bytes: 2_500_000,
  sha256: "ab".repeat(32),
  superficies: 2,
  pontos: 1_234_567,
  pontosInvalidos: 0,
  norte: { min: 8000000.5, max: 8000150 },
  leste: { min: 500000.25, max: 500050 },
  cota: { min: 90, max: 120 },
  blocos: 12,
  partes: 12,
  lotes: 1,
  bytesDeBloco: 14_800_000,
  tetoArquivo: 5_000_000,
  restanteCliente: 100_000_000,
  cabeNoArquivo: true,
  cabeNoCliente: true,
  recusas: [],
};

let w: FalsoWorker;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  w = new FalsoWorker();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const montar = () => render(<MedirArquivo tetoArquivo={5_000_000} restanteCliente={100_000_000} criarWorker={() => w as unknown as Worker} />);
const arquivo = (nome = "levantamento.xml", tamanho = 1000) => {
  const f = new File(["x"], nome, { type: "text/xml" });
  Object.defineProperty(f, "size", { value: tamanho });
  return f;
};
const escolher = async (f: File) => {
  await act(async () => {
    fireEvent.change(screen.getByTestId("medir-arquivo-input"), { target: { files: [f] } });
  });
};

describe("MedirArquivo", () => {
  it("só computador: botão some em tela pequena e aparece o texto 'use um computador'", () => {
    montar();
    const botao = screen.getByRole("button", { name: /medir arquivo/i });
    expect(botao.className).toMatch(/\bhidden\b/);
    expect(botao.className).toMatch(/\bsm:inline-flex\b/);
    const aviso = screen.getByText(/use um computador/i);
    expect(aviso.className).toMatch(/\bsm:hidden\b/);
  });

  it("mede em Web Worker: manda o arquivo e os tetos, mostra o progresso e permite cancelar", async () => {
    montar();
    const f = arquivo("a.xml", 1000);
    await escolher(f);
    expect(w.postMessage).toHaveBeenCalledWith({ tipo: "medir", arquivo: f, tetoArquivo: 5_000_000, restanteCliente: 100_000_000 });
    w.emitir({ tipo: "progresso", lidos: 500, total: 1000 });
    const barra = screen.getByRole("progressbar");
    expect(barra).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText(/lendo a\.xml/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(w.terminate).toHaveBeenCalled();
    expect(screen.getByText(/medição cancelada/i)).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("mostra o resultado em palavras simples", async () => {
    montar();
    await escolher(arquivo());
    w.emitir({ tipo: "fim", resultado: { ok: true, relatorio: REL } });
    const r = screen.getByRole("region", { name: /resultado da medição/i });
    expect(r).toHaveTextContent("levantamento.xml");
    expect(r).toHaveTextContent("2,38 MB");
    expect(r).toHaveTextContent("1.234.567");
    expect(r).toHaveTextContent("8.000.000,50");
    expect(r).toHaveTextContent("500.050,00");
    expect(r).toHaveTextContent("90,00");
    expect(r).toHaveTextContent(REL.sha256);
    expect(r).toHaveTextContent(/12 blocos/);
    expect(r).toHaveTextContent(/1 lote/);
    expect(r).toHaveTextContent(/cabe no teto de 5\.000\.000 pontos por arquivo/i);
    expect(r).toHaveTextContent(/nada foi gravado nem enviado/i);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("recusas da validação aparecem em role=alert", async () => {
    montar();
    await escolher(arquivo());
    w.emitir({
      tipo: "fim",
      resultado: { ok: true, relatorio: { ...REL, pontosInvalidos: 3, cabeNoCliente: false, restanteCliente: 10, recusas: ["3 ponto(s) inválido(s): a carga não gravaria nada.", "Passa do teto do cliente."] } },
    });
    const alerta = screen.getByRole("alert");
    expect(alerta).toHaveTextContent("3 ponto(s) inválido(s)");
    expect(alerta).toHaveTextContent("Passa do teto do cliente.");
  });

  it("recusa de leitura (cortado, vazio, não LandXML): frase clara em role=alert", async () => {
    montar();
    await escolher(arquivo());
    w.emitir({ tipo: "fim", resultado: { ok: false, motivo: "cortado", mensagem: "O arquivo está incompleto." } });
    expect(screen.getByRole("alert")).toHaveTextContent("O arquivo está incompleto.");
    expect(screen.getByRole("alert")).toHaveTextContent(/nada foi gravado/i);
  });

  it("arquivo acima de 600 MB: recusa antes de abrir o worker", async () => {
    const criar = vi.fn(() => w as unknown as Worker);
    render(<MedirArquivo tetoArquivo={5_000_000} restanteCliente={1} criarWorker={criar} />);
    await escolher(arquivo("enorme.xml", 601 * 1024 * 1024));
    expect(criar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/600 MB/);
  });

  it("arquivo vazio: recusa antes de abrir o worker", async () => {
    const criar = vi.fn(() => w as unknown as Worker);
    render(<MedirArquivo tetoArquivo={5_000_000} restanteCliente={1} criarWorker={criar} />);
    await escolher(arquivo("vazio.xml", 0));
    expect(criar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/vazio/i);
  });

  it("falha do worker (ex.: memória): frase clara", async () => {
    montar();
    await escolher(arquivo());
    act(() => w.onerror?.({}));
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível medir/i);
  });

  it("mensagem ilegível do worker (onmessageerror): recusa `ilegivel` e encerra o worker", async () => {
    montar();
    await escolher(arquivo());
    act(() => w.onmessageerror?.({}));
    expect(w.terminate).toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível ler o arquivo/i);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("recusa leva o foco ao alerta; o título do resultado não desenha contorno largo", async () => {
    const { unmount } = montar();
    await escolher(arquivo("vazio.xml", 0));
    const alerta = screen.getByRole("alert");
    expect(alerta).toHaveAttribute("tabindex", "-1");
    expect(alerta).toHaveFocus();
    unmount();

    montar();
    await escolher(arquivo());
    w.emitir({ tipo: "fim", resultado: { ok: true, relatorio: REL } });
    const titulo = screen.getByRole("heading", { name: /resultado da medição/i });
    expect(titulo).toHaveFocus();
    expect(titulo.className).toMatch(/\bfocus:outline-hidden\b/);
  });

  it("nenhuma action e nenhuma chamada de rede, do começo ao fim", async () => {
    montar();
    await escolher(arquivo());
    w.emitir({ tipo: "progresso", lidos: 1, total: 1000 });
    w.emitir({ tipo: "fim", resultado: { ok: true, relatorio: REL } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(actionsMock.descartarArquivoAction).not.toHaveBeenCalled();
  });

  it("ao sair da tela o worker é encerrado", async () => {
    const { unmount } = montar();
    await escolher(arquivo());
    unmount();
    expect(w.terminate).toHaveBeenCalled();
  });
});
