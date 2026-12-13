import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";

const h = vi.hoisted(() => ({ analisar: vi.fn(), confirmar: vi.fn(), refresh: vi.fn() }));

vi.mock("../importar_actions", () => ({
  analisarImportacaoAction: (fd: FormData) => h.analisar(fd),
  confirmarImportacaoAction: (fd: FormData) => h.confirmar(fd),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));

import { ImportarSondagens } from "../importar/ImportarSondagens";

const ANALISE = {
  ok: true,
  arquivo: "f.xlsx",
  hash: "h1",
  problemasOmitidos: 0,
  linhasSemFuro: 0,
  conferidosAAtualizar: [] as string[],
  resumo: { furosNoArquivo: 3, aCriar: 1, aAtualizar: 1, excluidos: 1, erros: 1, avisos: 1 },
  problemas: [
    { aba: "LOCA", linha: 4, furo: "SP-03", nivel: "erro", codigo: "utm_fora_da_faixa", mensagem: "UTM norte 90791327888 fora da faixa: vírgula decimal" },
    { aba: "GEOL", linha: 7, furo: "SP-01", nivel: "aviso", codigo: "unidade_desconhecida", mensagem: "Unidade xisto fora do catálogo" },
  ],
};

async function enviar() {
  const r = render(<ImportarSondagens />);
  const input = r.container.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "f.xlsx")] } });
  await screen.findByText("Relatório da análise");
  return r;
}

beforeEach(() => {
  cleanup();
  for (const f of Object.values(h)) f.mockReset();
  h.analisar.mockResolvedValue(ANALISE);
});

describe("ImportarSondagens", () => {
  it("mostra contagens e a tabela de problemas; filtra por nível", async () => {
    await enviar();
    const resumo = screen.getByTestId("sondagens-import-resumo");
    expect(within(resumo).getByText("Excluídos por erro").nextSibling).toHaveTextContent("1");
    const tabela = screen.getByTestId("sondagens-import-relatorio");
    expect(within(tabela).getAllByRole("row")).toHaveLength(3);
    expect(within(tabela).getByText(/vírgula decimal/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Avisos \(1\)/ }));
    expect(within(tabela).queryByText(/vírgula decimal/)).not.toBeInTheDocument();
    expect(within(tabela).getByText(/xisto/)).toBeInTheDocument();
  });

  it("o botão grava só os furos válidos, reenviando o arquivo com o hash, e mostra o resumo final com falhas", async () => {
    h.confirmar.mockResolvedValue({
      ok: true, criados: 1, atualizados: 0, semAlteracoes: 0, falhas: 1, excluidos: 1,
      resultados: [
        { codigo: "SP-01", resultado: "criado", avisos: [], voltouRascunho: false, avisosPosicao: [] },
        { codigo: "SP-02", resultado: "falhou", mensagem: "Há linhas de SPT: não dá para trocar o tipo.", avisos: [], voltouRascunho: false, avisosPosicao: [] },
      ],
    });
    await enviar();
    fireEvent.click(screen.getByRole("button", { name: "Gravar 2 furos" }));
    await screen.findByText("Importação concluída");
    const fd = h.confirmar.mock.calls[0][0] as FormData;
    expect(fd.get("hash")).toBe("h1");
    expect((fd.get("arquivo") as File).name).toBe("f.xlsx");
    const falhas = screen.getByTestId("sondagens-import-falhas");
    expect(within(falhas).getByText(/não dá para trocar o tipo/)).toBeInTheDocument();
    expect(h.refresh).toHaveBeenCalled();
  });

  it("erro da gravação volta ao relatório com a mensagem", async () => {
    h.confirmar.mockResolvedValue({ ok: false, error: "O arquivo ou o acervo mudou desde a análise." });
    await enviar();
    fireEvent.click(screen.getByRole("button", { name: /Gravar 2 furos/ }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("mudou desde a análise"));
  });

  it("falha na análise mostra o erro e mantém o seletor de arquivo", async () => {
    h.analisar.mockResolvedValue({ ok: false, error: "O arquivo passa de 10 MB." });
    const r = render(<ImportarSondagens />);
    fireEvent.change(r.container.querySelector("input[type=file]") as HTMLInputElement, { target: { files: [new File(["x"], "f.xlsx")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("10 MB");
    expect(r.container.querySelector("input[type=file]")).not.toBeNull();
  });

  it("alerta no topo quando há linhas sem furo e marca os conferidos que voltarão a rascunho", async () => {
    h.analisar.mockResolvedValue({ ...ANALISE, linhasSemFuro: 3, conferidosAAtualizar: ["SP-02", "SP-07"] });
    await enviar();
    expect(screen.getByTestId("sondagens-import-sem-furo")).toHaveTextContent(
      "Há 3 linhas que não pertencem a nenhum furo do arquivo — confira os códigos antes de confirmar."
    );
    expect(screen.getByTestId("sondagens-import-conferidos")).toHaveTextContent(/2 furos a atualizar estão conferidos.*SP-02, SP-07/);
  });

  it("resumo final lista por código quem voltou a rascunho e os avisos de posição", async () => {
    h.confirmar.mockResolvedValue({
      ok: true, criados: 0, atualizados: 2, semAlteracoes: 0, falhas: 0, excluidos: 0,
      resultados: [
        { codigo: "SP-02", resultado: "atualizado", avisos: [], voltouRascunho: true, avisosPosicao: [] },
        { codigo: "SP-05", resultado: "atualizado", avisos: [], voltouRascunho: false, avisosPosicao: ["Coordenada e km divergem 900 m."] },
      ],
    });
    await enviar();
    fireEvent.click(screen.getByRole("button", { name: /Gravar 2 furos/ }));
    await screen.findByText("Importação concluída");
    expect(screen.getByTestId("sondagens-import-rascunho")).toHaveTextContent("SP-02");
    expect(screen.getByTestId("sondagens-import-posicao")).toHaveTextContent(/SP-05.*divergem 900 m/);
  });

  it("a dica do envio informa o lote prático", async () => {
    const r = render(<ImportarSondagens />);
    expect(r.container).toHaveTextContent("lotes de até 200 furos");
  });
});
