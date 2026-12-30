import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  conferir: vi.fn(),
  excluir: vi.fn(),
  anexar: vi.fn(),
  excluirAnexo: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: h.refresh }) }));
vi.mock("@/app/(operacao)/sondagens/actions", () => ({
  conferirSondagemAction: (id: string) => h.conferir(id),
  excluirSondagemAction: (id: string, j?: string) => h.excluir(id, j),
}));
vi.mock("@/app/(operacao)/sondagens/anexo_actions", () => ({
  anexarSondagemAction: (id: string, fd: FormData) => h.anexar(id, fd),
  excluirAnexoSondagemAction: (id: string, j?: string) => h.excluirAnexo(id, j),
}));

import { AcoesSondagem } from "../[id]/AcoesSondagem";
import { AnexosPanel } from "../[id]/AnexosPanel";

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
});

describe("AcoesSondagem", () => {
  it("conferir recusado lista os motivos e mantém rascunho", async () => {
    // Texto do error propositalmente sem separação útil: a tela usa a lista `motivos`.
    h.conferir.mockResolvedValue({
      ok: false,
      error: "Verifique.",
      motivos: ["Anexe o PDF do boletim.", "Camadas não chegam ao fundo do furo: faltam 3,00–5,00 m."],
    });
    render(<AcoesSondagem id="s1" codigo="SP-01" status="rascunho" podeExcluir={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Marcar como conferida" }));

    const itens = await screen.findAllByRole("listitem");
    expect(itens.map((i) => i.textContent)).toEqual([
      "Anexe o PDF do boletim.",
      "Camadas não chegam ao fundo do furo: faltam 3,00–5,00 m.",
    ]);
    expect(screen.getByTestId("sondagem-status")).toHaveTextContent("Rascunho");
    expect(screen.queryByRole("button", { name: "Excluir" })).toBeNull();
  });

  it("com falta conhecida, o botão fica bloqueado e a lista aparece sem clicar", () => {
    const { rerender } = render(<AcoesSondagem id="s1" codigo="PP-01" status="rascunho" podeExcluir={false} faltas={["Anexe uma foto da janela.", "Informe a faixa."]} />);
    const botao = screen.getByRole("button", { name: "Marcar como conferida" });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription(/Anexe uma foto da janela\. ?Informe a faixa\./);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    rerender(<AcoesSondagem id="s1" codigo="PP-01" status="rascunho" podeExcluir={false} faltas={[]} />);
    expect(botao).toBeEnabled();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("conferir aceito troca o selo para Conferida", async () => {
    h.conferir.mockResolvedValue({ ok: true, id: "s1" });
    render(<AcoesSondagem id="s1" codigo="SP-01" status="rascunho" podeExcluir />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar como conferida" }));
    await waitFor(() => expect(screen.getByTestId("sondagem-status")).toHaveTextContent("Conferida"));
    expect(h.refresh).toHaveBeenCalled();
  });

  it("admin exclui após confirmar e volta à lista", async () => {
    h.excluir.mockResolvedValue({ ok: true });
    render(<AcoesSondagem id="s1" codigo="SP-01" status="conferida" podeExcluir />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    fireEvent.change(await screen.findByLabelText("Motivo da exclusão"), { target: { value: "duplicada" } });
    fireEvent.click(screen.getByRole("button", { name: "Excluir sondagem" }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/sondagens"));
    expect(h.excluir).toHaveBeenCalledWith("s1", "duplicada");
  });
});

describe("AnexosPanel", () => {
  const PDF = {
    id: "a1",
    tipo: "boletim_pdf" as const,
    nome_arquivo: "boletim.pdf",
    mime: "application/pdf",
    tamanho_bytes: 2048,
    criado_em: "2026-11-11T10:00:00Z",
    url: "https://r2.local/x",
  };

  it("lista com link assinado em nova aba; sem botão de excluir para membro", () => {
    render(<AnexosPanel sondagemId="s1" anexos={[PDF]} podeExcluir={false} />);
    const link = screen.getByRole("link", { name: "boletim.pdf" });
    expect(link).toHaveAttribute("href", "https://r2.local/x");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("button", { name: /Excluir anexo/ })).toBeNull();
  });

  it("envia arquivo e tipo escolhido; erro do servidor aparece", async () => {
    h.anexar.mockResolvedValue({ ok: false, error: "Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPEG, WEBP) ou planilha XLSX." });
    render(<AnexosPanel sondagemId="s1" anexos={[]} podeExcluir={false} />);
    const file = new File(["MZ"], "boletim.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Arquivo"), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "croqui" } });
    fireEvent.click(screen.getByRole("button", { name: "Anexar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/^Tipo de arquivo não aceito/);
    const [id, fd] = h.anexar.mock.calls[0] as [string, FormData];
    expect(id).toBe("s1");
    expect(fd.get("tipo")).toBe("croqui");
    expect((fd.get("arquivo") as File).name).toBe("boletim.pdf");
  });

  it("recusa do servidor (não-admin) aparece como erro", async () => {
    h.excluirAnexo.mockResolvedValue({ ok: false, error: "Só o administrador pode remover anexos." });
    render(<AnexosPanel sondagemId="s1" anexos={[PDF]} podeExcluir />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir anexo boletim.pdf" }));
    fireEvent.change(await screen.findByLabelText("Motivo da exclusão"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Excluir anexo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Só o administrador pode remover anexos.");
  });

  it("admin exclui o último PDF e vê o aviso de volta a rascunho", async () => {
    h.excluirAnexo.mockResolvedValue({ ok: true, id: "a1", avisos: ["Sondagem voltou a rascunho: o PDF do boletim foi removido."] });
    render(<AnexosPanel sondagemId="s1" anexos={[PDF]} podeExcluir />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir anexo boletim.pdf" }));
    fireEvent.change(await screen.findByLabelText("Motivo da exclusão"), { target: { value: "errado" } });
    fireEvent.click(screen.getByRole("button", { name: "Excluir anexo" }));
    expect(await screen.findByText("Sondagem voltou a rascunho: o PDF do boletim foi removido.")).toBeInTheDocument();
    expect(h.excluirAnexo).toHaveBeenCalledWith("a1", "errado");
  });
});
