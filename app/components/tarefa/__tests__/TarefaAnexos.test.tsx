import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TarefaAnexoRow } from "@/lib/tarefa/schema";
import { TarefaAnexos } from "../TarefaAnexos";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

const anexar = vi.fn();
const excluir = vi.fn();
vi.mock("@/lib/tarefa/actions", () => ({
  anexarArquivoTarefaAction: (fd: FormData) => anexar(fd),
  excluirAnexoTarefaAction: (id: string) => excluir(id),
}));

const TAREFA = "11111111-1111-4111-8111-111111111111";
const meu: TarefaAnexoRow = {
  id: "a-meu",
  nome_arquivo: "laudo.pdf",
  mime: "application/pdf",
  tamanho_bytes: 2048,
  criado_em: "2026-10-03T10:00:00Z",
  url: "https://storage.local/assinada/laudo.pdf",
  pode_excluir: true,
};
const alheio: TarefaAnexoRow = { ...meu, id: "a-alheio", nome_arquivo: "foto.png", pode_excluir: false };

let onMudou: Mock<() => Promise<void>>;
beforeEach(() => {
  anexar.mockReset().mockResolvedValue({ ok: true, id: TAREFA });
  excluir.mockReset().mockResolvedValue({ ok: true, id: "a-meu" });
  onMudou = vi.fn().mockResolvedValue(undefined);
});

describe("TarefaAnexos (T-172 f2)", () => {
  it("lista os anexos com link e tamanho; excluir só aparece para quem pode", () => {
    render(<TarefaAnexos tarefaId={TAREFA} anexos={[meu, alheio]} onMudou={onMudou} />);

    expect(screen.getByRole("link", { name: "laudo.pdf" })).toHaveAttribute("href", meu.url);
    expect(screen.getByRole("link", { name: "laudo.pdf" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getAllByText(/2\.0 KB/)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Excluir anexo: laudo.pdf" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Excluir anexo: foto.png" })).toBeNull();
  });

  it("excluir pede confirmação antes de chamar a action", async () => {
    render(<TarefaAnexos tarefaId={TAREFA} anexos={[meu]} onMudou={onMudou} />);

    fireEvent.click(screen.getByRole("button", { name: "Excluir anexo: laudo.pdf" }));
    expect(excluir).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "confirmar exclusão" }));

    await waitFor(() => expect(excluir).toHaveBeenCalledWith("a-meu"));
    await waitFor(() => expect(onMudou).toHaveBeenCalled());
  });

  it("envia o arquivo escolhido com o id da tarefa e mostra o erro do servidor", async () => {
    anexar.mockResolvedValueOnce({ ok: false, error: "Tipo de arquivo não aceito." });
    render(<TarefaAnexos tarefaId={TAREFA} anexos={[]} onMudou={onMudou} />);
    const arquivo = new File(["%PDF-1.7"], "laudo.pdf", { type: "application/pdf" });

    expect(screen.getByRole("button", { name: "Anexar" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Escolher arquivo para anexar"), {
      target: { files: [arquivo] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Anexar" }));

    await waitFor(() => expect(anexar).toHaveBeenCalled());
    const fd = anexar.mock.calls[0][0] as FormData;
    expect(fd.get("tarefa_id")).toBe(TAREFA);
    expect((fd.get("arquivo") as File).name).toBe("laudo.pdf");
    expect(await screen.findByRole("alert")).toHaveTextContent("Tipo de arquivo não aceito.");
    expect(onMudou).not.toHaveBeenCalled();
  });
});

describe("TarefaAnexos — papel leitor (T-214 D2)", () => {
  it("leitor ve e baixa os anexos, mas nao anexa nem exclui", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <TarefaAnexos tarefaId={TAREFA} anexos={[meu]} onMudou={onMudou} />
      </PodeEscreverProvider>,
    );
    expect(screen.getByRole("link", { name: "laudo.pdf" })).toBeInTheDocument();
    expect(screen.queryByTestId("anexo-input")).toBeNull();
    expect(screen.queryByTestId("anexo-btn-enviar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir anexo: laudo.pdf" })).toBeNull();
  });
});
