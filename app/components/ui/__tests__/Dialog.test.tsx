import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ConfirmDialog } from "../Dialog";

describe("ConfirmDialog", () => {
  it("fechado não renderiza conteúdo", () => {
    render(
      <ConfirmDialog
        open={false}
        onOpenChange={() => {}}
        titulo="Bloquear lote L-2026-0479?"
        descricao="Esta ação não pode ser desfeita."
        onConfirmar={() => {}}
      />
    );
    expect(screen.queryByText("Bloquear lote L-2026-0479?")).not.toBeInTheDocument();
  });

  it("aberto mostra título, descrição e ícone de alerta", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        titulo="Bloquear lote L-2026-0479?"
        descricao="Esta ação não pode ser desfeita."
        onConfirmar={() => {}}
      />
    );
    expect(screen.getByText("Bloquear lote L-2026-0479?")).toBeInTheDocument();
    expect(screen.getByText("Esta ação não pode ser desfeita.")).toBeInTheDocument();
    const titulo = screen.getByText("Bloquear lote L-2026-0479?");
    expect(titulo.parentElement!.querySelector("svg[aria-hidden='true']")).not.toBeNull(); // ícone de alerta ao lado do título
  });

  it("botão confirmar começa desabilitado sem justificativa", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        titulo="X"
        descricao="Y"
        onConfirmar={() => {}}
      />
    );
    const btn = document.querySelector(
      "[data-confirm-dialog-confirmar]"
    ) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("digitar justificativa habilita o botão", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        titulo="X"
        descricao="Y"
        onConfirmar={() => {}}
      />
    );
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Teor fora da tolerância" } });
    const btn = document.querySelector(
      "[data-confirm-dialog-confirmar]"
    ) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });

  it("confirmar chama onConfirmar com a justificativa e fecha o dialog", async () => {
    const onConfirmar = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        titulo="X"
        descricao="Y"
        onConfirmar={onConfirmar}
      />
    );
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Saldo insuficiente" } });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => expect(onConfirmar).toHaveBeenCalledWith("Saldo insuficiente"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("espaço em branco não conta como justificativa válida", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        titulo="X"
        descricao="Y"
        onConfirmar={() => {}}
      />
    );
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "   " } });
    const btn = document.querySelector(
      "[data-confirm-dialog-confirmar]"
    ) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  describe("opções para manter o diálogo aberto", () => {
    const texto = () =>
      document.querySelector("[data-confirm-dialog-justificativa]") as HTMLTextAreaElement;
    const confirmar = () =>
      document.querySelector("[data-confirm-dialog-confirmar]") as HTMLButtonElement;

    it("sem `justificativaMin`: nenhuma dica na tela", () => {
      render(<ConfirmDialog open onOpenChange={() => {}} titulo="X" descricao="Y" onConfirmar={() => {}} />);
      expect(screen.queryByText(/mínimo de/)).toBeNull();
    });

    it("`justificativaMin`: mostra a dica abaixo do campo", () => {
      render(
        <ConfirmDialog open onOpenChange={() => {}} titulo="X" descricao="Y" justificativaMin={10}
          testIdDica="d-dica" onConfirmar={() => {}} />
      );
      expect(screen.getByTestId("d-dica")).toHaveTextContent("Obrigatória, com mínimo de 10 caracteres.");
    });

    it("texto abaixo do mínimo: mostra o erro, não chama onConfirmar e não fecha", () => {
      const onConfirmar = vi.fn();
      const onOpenChange = vi.fn();
      render(
        <ConfirmDialog open onOpenChange={onOpenChange} titulo="X" descricao="Y" justificativaMin={10}
          testIdErro="d-erro" onConfirmar={onConfirmar} />
      );
      fireEvent.change(texto(), { target: { value: "curto" } });
      fireEvent.click(confirmar());
      expect(screen.getByTestId("d-erro")).toHaveTextContent("A justificativa precisa de pelo menos 10 caracteres.");
      expect(onConfirmar).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(texto().value).toBe("curto");
    });

    it("onConfirmar devolve frase: diálogo fica aberto, com o texto e a frase dentro", async () => {
      const onOpenChange = vi.fn();
      render(
        <ConfirmDialog open onOpenChange={onOpenChange} titulo="X" descricao="Y" testIdErro="d-erro"
          onConfirmar={async () => "O servidor recusou."} />
      );
      fireEvent.change(texto(), { target: { value: "Motivo válido aqui" } });
      fireEvent.click(confirmar());
      await waitFor(() => expect(screen.getByTestId("d-erro")).toHaveTextContent("O servidor recusou."));
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(texto().value).toBe("Motivo válido aqui");
      fireEvent.change(texto(), { target: { value: "Outro motivo válido" } });
      expect(screen.queryByTestId("d-erro")).toBeNull();
    });

    it("justificativaMax: limita o campo e mostra o contador 'n/max'", () => {
      render(
        <ConfirmDialog open onOpenChange={() => {}} titulo="X" descricao="Y" justificativaMax={500} onConfirmar={() => {}} />
      );
      expect(texto().maxLength).toBe(500);
      expect(screen.getByText("0/500")).toBeInTheDocument();
      fireEvent.change(texto(), { target: { value: "abc" } });
      expect(screen.getByText("3/500")).toBeInTheDocument();
    });

    it("justificativaOpcional: confirmar já vale com o campo vazio e entrega texto vazio", async () => {
      const onConfirmar = vi.fn();
      render(
        <ConfirmDialog open onOpenChange={() => {}} titulo="X" descricao="Y" justificativaOpcional onConfirmar={onConfirmar} />
      );
      expect(confirmar().disabled).toBe(false);
      fireEvent.click(confirmar());
      await waitFor(() => expect(onConfirmar).toHaveBeenCalledWith(""));
    });

    it("sem justificativaOpcional (padrão): só espaços continua desabilitado", () => {
      render(<ConfirmDialog open onOpenChange={() => {}} titulo="X" descricao="Y" onConfirmar={() => {}} />);
      fireEvent.change(texto(), { target: { value: "   " } });
      expect(confirmar().disabled).toBe(true);
    });

    it("onConfirmar devolve null ou nada: fecha como antes", async () => {
      const onOpenChange = vi.fn();
      render(
        <ConfirmDialog open onOpenChange={onOpenChange} titulo="X" descricao="Y" onConfirmar={async () => null} />
      );
      fireEvent.change(texto(), { target: { value: "Motivo válido aqui" } });
      fireEvent.click(confirmar());
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    });
  });
});
