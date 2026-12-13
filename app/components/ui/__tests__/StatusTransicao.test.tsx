import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { StatusTransicao } from "../StatusTransicao";

const executar = vi.fn();

function renderTransicao(
  props: Partial<React.ComponentProps<typeof StatusTransicao>> = {}
) {
  return render(
    <StatusTransicao
      target="valido"
      label="Marcar como válido"
      testPrefix="x-status"
      campos={{ loteId: "l-1" }}
      exigeJustificativa={false}
      executar={executar}
      classeContainer="box"
      classeBotao={(pending) => (pending ? "btn pend" : "btn")}
      {...props}
    />
  );
}

beforeEach(() => {
  executar.mockReset();
  executar.mockResolvedValue({ ok: true });
});

describe("StatusTransicao — sem justificativa (form)", () => {
  it("renderiza <form> com hidden dos campos + novoStatus e botão com label", () => {
    renderTransicao();
    const form = screen.getByTestId("x-status-form-valido");
    expect(form.tagName).toBe("FORM");
    expect(form.querySelector('input[name="loteId"]')).toHaveValue("l-1");
    expect(form.querySelector('input[name="novoStatus"]')).toHaveValue("valido");
    expect(screen.getByTestId("x-status-button-valido")).toHaveTextContent(
      "Marcar como válido"
    );
    expect(form).toHaveClass("box");
  });

  it("submit chama executar com o FormData e mostra erro inline", async () => {
    executar.mockResolvedValue({ ok: false, error: "Nope" });
    renderTransicao();
    fireEvent.submit(screen.getByTestId("x-status-form-valido"));
    await waitFor(() =>
      expect(screen.getByTestId("x-status-error-valido")).toHaveTextContent("Nope")
    );
    const fd = executar.mock.calls[0][0] as FormData;
    expect(fd.get("loteId")).toBe("l-1");
    expect(fd.get("novoStatus")).toBe("valido");
  });

  it("dataAttrs vão no container; data-exige-justificativa=false", () => {
    renderTransicao({ dataAttrs: { "data-status-atual": "rascunho" } });
    const form = screen.getByTestId("x-status-form-valido");
    expect(form).toHaveAttribute("data-status-atual", "rascunho");
    expect(form).toHaveAttribute("data-exige-justificativa", "false");
  });

  it("sem dataAttrs não emite data-exige-justificativa", () => {
    renderTransicao();
    expect(
      screen.getByTestId("x-status-form-valido").hasAttribute("data-exige-justificativa")
    ).toBe(false);
  });
});

describe("StatusTransicao — com justificativa (ConfirmDialog)", () => {
  it("container é <div>, botão abre o diálogo e confirmar envia justificativa", async () => {
    renderTransicao({
      target: "bloqueado",
      label: "Bloquear lote",
      exigeJustificativa: true,
      dataAttrs: { "data-status-atual": "rascunho" },
    });
    const box = screen.getByTestId("x-status-form-bloqueado");
    expect(box.tagName).toBe("DIV");
    expect(box).toHaveAttribute("data-exige-justificativa", "true");
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeNull();

    fireEvent.click(screen.getByTestId("x-status-button-bloqueado"));
    const ta = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "Motivo técnico longo o bastante" } });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => expect(executar).toHaveBeenCalled());
    const fd = executar.mock.calls[0][0] as FormData;
    expect(fd.get("loteId")).toBe("l-1");
    expect(fd.get("novoStatus")).toBe("bloqueado");
    expect(fd.get("justificativa")).toBe("Motivo técnico longo o bastante");
  });

  it("campoExtra: valor escolhido entra no FormData; vazio não entra", async () => {
    renderTransicao({
      exigeJustificativa: true,
      campoExtra: {
        nome: "parecer",
        render: (valor, setValor) => (
          <select
            data-testid="x-parecer"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          >
            <option value="">—</option>
            <option value="aprovado">Aprovado</option>
          </select>
        ),
      },
    });
    fireEvent.click(screen.getByTestId("x-status-button-valido"));
    fireEvent.change(screen.getByTestId("x-parecer"), { target: { value: "aprovado" } });
    const ta = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "Justificativa suficiente aqui" } });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);
    await waitFor(() => expect(executar).toHaveBeenCalled());
    expect((executar.mock.calls[0][0] as FormData).get("parecer")).toBe("aprovado");
  });
});

describe("StatusTransicao — aviso do diálogo (descricao)", () => {
  const abre = () => fireEvent.click(screen.getByTestId("x-status-button-valido"));

  it("sem `descricao`: mantém o aviso de ação irreversível (padrão dos demais módulos)", () => {
    renderTransicao({ exigeJustificativa: true });
    abre();
    expect(screen.getByText(/não pode ser desfeita/)).toBeInTheDocument();
  });

  it("com `descricao`: mostra só a frase recebida, sem o aviso de irreversível", () => {
    renderTransicao({
      exigeJustificativa: true,
      descricao: "A reabertura fica registrada na trilha de auditoria, com a justificativa.",
    });
    abre();
    expect(
      screen.getByText("A reabertura fica registrada na trilha de auditoria, com a justificativa.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/não pode ser desfeita/)).toBeNull();
  });
});

describe("StatusTransicao — justificativa curta e recusa do servidor (diálogo fica aberto)", () => {
  const ta = () =>
    document.querySelector("[data-confirm-dialog-justificativa]") as HTMLTextAreaElement | null;
  const confirmar = () =>
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);
  const abre = () => fireEvent.click(screen.getByTestId("x-status-button-valido"));

  it("diz o mínimo na dica do campo", () => {
    renderTransicao({ exigeJustificativa: true, justificativaMin: 10 });
    abre();
    expect(screen.getByTestId("x-status-dialog-dica-valido")).toHaveTextContent(
      "mínimo de 10 caracteres"
    );
  });

  it("texto curto: não envia, mantém o diálogo aberto e o texto, e mostra a mensagem ao lado do campo", async () => {
    renderTransicao({ exigeJustificativa: true, justificativaMin: 10 });
    abre();
    fireEvent.change(ta()!, { target: { value: "curto" } });
    confirmar();
    expect(executar).not.toHaveBeenCalled();
    expect(ta()).not.toBeNull();
    expect(ta()!.value).toBe("curto");
    expect(screen.getByTestId("x-status-dialog-erro-valido")).toHaveTextContent(
      "A justificativa precisa de pelo menos 10 caracteres."
    );
  });

  it("espaços nas pontas não contam para o mínimo", () => {
    renderTransicao({ exigeJustificativa: true, justificativaMin: 10 });
    abre();
    fireEvent.change(ta()!, { target: { value: "   abc      " } });
    confirmar();
    expect(executar).not.toHaveBeenCalled();
    expect(screen.getByTestId("x-status-dialog-erro-valido")).toBeInTheDocument();
  });

  it("texto suficiente: envia e fecha o diálogo", async () => {
    renderTransicao({ exigeJustificativa: true, justificativaMin: 10 });
    abre();
    fireEvent.change(ta()!, { target: { value: "Motivo técnico longo o bastante" } });
    confirmar();
    await waitFor(() => expect(executar).toHaveBeenCalled());
    await waitFor(() => expect(ta()).toBeNull());
  });

  it("servidor recusa: diálogo fica aberto, texto fica e a frase do servidor aparece no diálogo", async () => {
    executar.mockResolvedValue({
      ok: false,
      error: "Use uma justificativa diferente da reabertura anterior.",
    });
    renderTransicao({ exigeJustificativa: true, justificativaMin: 10 });
    abre();
    fireEvent.change(ta()!, { target: { value: "Motivo técnico longo o bastante" } });
    confirmar();
    await waitFor(() =>
      expect(screen.getByTestId("x-status-dialog-erro-valido")).toHaveTextContent(
        "Use uma justificativa diferente da reabertura anterior."
      )
    );
    expect(ta()).not.toBeNull();
    expect(ta()!.value).toBe("Motivo técnico longo o bastante");
  });

  it("escrever de novo limpa a mensagem do diálogo", async () => {
    renderTransicao({ exigeJustificativa: true, justificativaMin: 10 });
    abre();
    fireEvent.change(ta()!, { target: { value: "curto" } });
    confirmar();
    expect(screen.getByTestId("x-status-dialog-erro-valido")).toBeInTheDocument();
    fireEvent.change(ta()!, { target: { value: "curto demais ainda" } });
    expect(screen.queryByTestId("x-status-dialog-erro-valido")).toBeNull();
  });
});

describe("StatusTransicao — fila offline", () => {
  it("offline + operacaoOffline: não chama executar e mostra aviso 'queued'", async () => {
    const orig = Object.getOwnPropertyDescriptor(window.navigator, "onLine");
    Object.defineProperty(window.navigator, "onLine", {
      value: false,
      configurable: true,
    });
    // Sem IndexedDB no jsdom, enqueueOfflineOp devolve false → erro explícito.
    renderTransicao({
      operacaoOffline: () => ({ tipo: "x" }) as never,
    });
    fireEvent.submit(screen.getByTestId("x-status-form-valido"));
    await waitFor(() =>
      expect(screen.getByTestId("x-status-error-valido")).toHaveTextContent(
        "Sem conexão e fila offline indisponível."
      )
    );
    expect(executar).not.toHaveBeenCalled();
    if (orig) Object.defineProperty(window.navigator, "onLine", orig);
  });
});
