import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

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
  pontosTotal: 1_234_567,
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

  describe("relatório em palavras simples", () => {
    const pronto = async (rel: RelatorioMedida) => {
      montar();
      await escolher(arquivo());
      w.emitir({ tipo: "fim", resultado: { ok: true, relatorio: rel } });
      return screen.getByRole("region", { name: /resultado da medição/i });
    };

    it("a primeira linha diz se cabe na carga: sim", async () => {
      const r = await pronto(REL);
      const primeira = r.querySelector("[data-testid='medir-cabe']") as HTMLElement;
      expect(primeira.textContent).toBe("Cabe na carga: sim");
      // Vem antes das demais linhas do relatório.
      expect(r.querySelector("dl")?.compareDocumentPosition(primeira)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    });

    it("não cabe: diz não e o motivo em palavras simples", async () => {
      const r = await pronto({ ...REL, pontosInvalidos: 1, cabeNoCliente: false, restanteCliente: 10, recusas: ["1 ponto inválido: a carga não gravaria nada."] });
      const primeira = r.querySelector("[data-testid='medir-cabe']") as HTMLElement;
      expect(primeira.textContent).toBe("Cabe na carga: não");
      expect(screen.getByRole("alert")).toHaveTextContent(/1 ponto inválido/);
    });

    it("não cabe por teto do arquivo: o motivo aparece logo abaixo da primeira linha", async () => {
      const r = await pronto({ ...REL, cabeNoArquivo: false, recusas: [] });
      expect(r.querySelector("[data-testid='medir-cabe']")?.textContent).toBe("Cabe na carga: não");
      expect(screen.getByRole("alert")).toHaveTextContent(/teto de 5\.000\.000 pontos por arquivo/);
    });

    it("detalhe técnico fica em <details> fechado, com blocos, lotes e SHA-256", async () => {
      const r = await pronto(REL);
      const d = r.querySelector("details") as HTMLDetailsElement;
      expect(d).not.toBeNull();
      expect(d.open).toBe(false);
      expect(d.querySelector("summary")).toHaveTextContent("Detalhe técnico");
      expect(d).toHaveTextContent(REL.sha256);
      expect(d).toHaveTextContent(/12 blocos/);
      expect(d).toHaveTextContent(/1 lote/);
      // O resumo SHA-256 não aparece fora do detalhe.
      expect(r.textContent?.split(REL.sha256).length).toBe(2);
    });

    it("singular e plural corretos, sem '(s)'", async () => {
      const um = await pronto({ ...REL, superficies: 1, lotes: 1, pontosInvalidos: 1 });
      expect(um).toHaveTextContent(/em 1 superfície/);
      expect(um).not.toHaveTextContent(/1 superfícies/);
      expect(um).toHaveTextContent(/1 inválido\b(?!s)/);
      expect(um.textContent).not.toMatch(/\(s\)/);
      cleanup();
      const varios = await pronto({ ...REL, superficies: 2, lotes: 3, pontosInvalidos: 2 });
      expect(varios).toHaveTextContent(/em 2 superfícies/);
      expect(varios).toHaveTextContent(/2 inválidos/);
      expect(varios).toHaveTextContent(/3 lotes/);
      expect(varios.textContent).not.toMatch(/\(s\)/);
    });

    it("não mistura bases: o total do arquivo se divide em válidos e inválidos", async () => {
      const r = await pronto({ ...REL, pontos: 996, pontosTotal: 1000, pontosInvalidos: 4 });
      expect(r).toHaveTextContent(/1\.000 pontos no arquivo: 996 válidos e 4 inválidos/);
    });
  });

  it("recusa mostra o nome do arquivo", async () => {
    montar();
    await escolher(arquivo("vazio.xml", 0));
    expect(screen.getByRole("alert")).toHaveTextContent(/vazio\.xml/);
  });

  it("recusa vinda do worker também mostra o nome do arquivo escolhido", async () => {
    montar();
    await escolher(arquivo("cortado.xml"));
    w.emitir({ tipo: "fim", resultado: { ok: false, motivo: "cortado", mensagem: "O arquivo está incompleto." } });
    expect(screen.getByRole("alert")).toHaveTextContent(/cortado\.xml/);
    expect(screen.getByRole("alert")).toHaveTextContent("O arquivo está incompleto.");
  });

  it("falha do worker mostra o nome do arquivo", async () => {
    montar();
    await escolher(arquivo("grande.xml"));
    act(() => w.onerror?.({}));
    expect(screen.getByRole("alert")).toHaveTextContent(/grande\.xml/);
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
