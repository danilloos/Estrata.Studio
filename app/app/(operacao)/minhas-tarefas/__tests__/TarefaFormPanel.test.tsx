import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TarefaFormPanel } from "../TarefaFormPanel";
import type { TarefaActionState } from "@/lib/tarefa/schema";
import type { MembroObraOption } from "@/lib/tarefa/schema";

/**
 * Testes do TarefaFormPanel (T-63) — molde T-61: handler direto + pending
 * useState manual (sem useActionState — React 18).
 *
 * Mock da action: o painel não sabe se é create/delegação/update.
 */

// user_ids precisam ser UUIDs válidos (schema z.string().uuid()).
const U1 = "00000000-0000-4000-8000-000000000001";
const U2 = "00000000-0000-4000-8000-000000000002";
const U3 = "00000000-0000-4000-8000-000000000003";

const MEMBROS: MembroObraOption[] = [
  { user_id: U1, nome: "Ana Martins", email: "ana@x.com", role: "gestor" },
  { user_id: U2, nome: "Bruno Souza", email: "bruno@x.com", role: "operador" },
  { user_id: U3, nome: "Carla Dias", email: "carla@x.com", role: "operador" },
];

const actionMock = vi.fn<(prev: TarefaActionState, fd: FormData) => Promise<TarefaActionState>>();

// Mock do router (push/refresh pós-sucesso).
const pushMock = vi.fn();
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

function preencherBasico() {
  fireEvent.change(screen.getByTestId("tarefa-input-titulo"), {
    target: { value: "Conferir teor do lote 42" },
  });
  fireEvent.change(screen.getByTestId("tarefa-input-descricao"), {
    target: { value: "Teor fora da faixa — repetir ensaio." },
  });
}

function selecionarResponsavel(nome: string) {
  const inputs = document.querySelectorAll<HTMLInputElement>("input[type=text]");
  const input = Array.from(inputs).find((i) =>
    i.getAttribute("aria-label")?.includes("responsá")
  );
  if (!input) throw new Error("input de typeahead não encontrado");
  fireEvent.change(input, { target: { value: nome.slice(0, 3).toLowerCase() } });
  const opcao = screen.getByText(nome, { selector: "button" });
  fireEvent.click(opcao);
}

describe("TarefaFormPanel", () => {
  beforeEach(() => {
    actionMock.mockReset();
    pushMock.mockReset();
    refreshMock.mockReset();
  });

  it("renderiza campos essenciais", () => {
    render(
      <TarefaFormPanel action={actionMock} membros={MEMBROS} />
    );
    expect(screen.getByTestId("tarefa-input-titulo")).toBeInTheDocument();
    expect(screen.getByTestId("tarefa-input-prioridade")).toBeInTheDocument();
    expect(screen.getByTestId("tarefa-input-data-inicio")).toBeInTheDocument();
    expect(screen.getByTestId("tarefa-input-data-fim")).toBeInTheDocument();
    expect(screen.getByTestId("tarefa-btn-salvar")).toHaveTextContent(
      "Salvar tarefa"
    );
  });

  it("prefill de delegação mostra origem da pendência", () => {
    render(
      <TarefaFormPanel
        action={actionMock}
        membros={MEMBROS}
        origem={{
          origem_tipo: "lote",
          origem_id: "lote-42",
          origem_href: "/lotes/lote-42",
          titulo_sugerido: "Lote 42",
          motivo: "Teor fora",
        }}
        submitLabel="Delegar tarefa"
      />
    );
    expect(screen.getByTestId("tarefa-origem-prefill")).toHaveTextContent(
      "Lote 42"
    );
    expect(screen.getByText("Ver origem")).toHaveAttribute(
      "href",
      "/lotes/lote-42"
    );
  });

  it("happy-path: submit com responsável → action com FormData + redirect", async () => {
    actionMock.mockResolvedValue({ ok: true, id: "tarefa-nova" });
    render(<TarefaFormPanel action={actionMock} membros={MEMBROS} />);

    preencherBasico();
    selecionarResponsavel("Bruno Souza");
    fireEvent.submit(screen.getByTestId("tarefa-form"));

    await waitFor(() => {
      expect(actionMock).toHaveBeenCalledTimes(1);
    });
    const fd = actionMock.mock.calls[0][1] as FormData;
    expect(fd.get("titulo")).toBe("Conferir teor do lote 42");
    expect(fd.get("prioridade")).toBe("media");
    expect(fd.getAll("responsaveis")).toEqual([U2]);
    expect(fd.get("origem_tipo")).toBeNull(); // manual: sem origem

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/minhas-tarefas");
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("pending desabilita o botão durante o submit", async () => {
    let resolveAction: (v: TarefaActionState) => void = () => undefined;
    actionMock.mockReturnValue(
      new Promise((resolve) => {
        resolveAction = resolve;
      })
    );
    render(<TarefaFormPanel action={actionMock} membros={MEMBROS} />);

    preencherBasico();
    selecionarResponsavel("Ana Martins");
    const btn = screen.getByTestId("tarefa-btn-salvar");
    fireEvent.submit(screen.getByTestId("tarefa-form"));

    await waitFor(() => expect(btn).toBeDisabled());
    expect(btn).toHaveTextContent("Salvando…");

    resolveAction({ ok: true, id: "x" });
    await waitFor(() => expect(btn).not.toBeDisabled());
  });

  it("erro da action aparece e NÃO redireciona", async () => {
    actionMock.mockResolvedValue({
      ok: false,
      error: "Acesso negado (RLS).",
      fieldErrors: { titulo: "Título muito curto." },
    });
    render(<TarefaFormPanel action={actionMock} membros={MEMBROS} />);

    preencherBasico();
    selecionarResponsavel("Carla Dias");
    fireEvent.submit(screen.getByTestId("tarefa-form"));

    expect(
      await screen.findByTestId("tarefa-form-error")
    ).toHaveTextContent("Acesso negado (RLS).");
    expect(pushMock).not.toHaveBeenCalled();
  });

  // T-176 (smoke M7): sem responsável o zodResolver barra o submit no
  // cliente — a mensagem do schema tem que aparecer, não uma tela muda.
  it("validação do cliente: sem responsável mostra o erro do schema", async () => {
    render(<TarefaFormPanel action={actionMock} membros={MEMBROS} />);

    preencherBasico();
    fireEvent.submit(screen.getByTestId("tarefa-form"));

    expect(await screen.findByText("Pelo menos 1 responsável é obrigatório.")).toBeInTheDocument();
    expect(actionMock).not.toHaveBeenCalled();
  });

  it("chips: adicionar e remover responsável", () => {
    render(<TarefaFormPanel action={actionMock} membros={MEMBROS} />);
    selecionarResponsavel("Ana Martins");
    expect(screen.getByText("Ana Martins")).toBeInTheDocument();

    // remover: clicar no chip (botão com o nome)
    fireEvent.click(screen.getByText("Ana Martins"));
    const chipsResp = screen.getByTestId("tarefa-chips-responsaveis");
    expect(chipsResp).toHaveTextContent("Nenhum selecionado");
  });

  // Campo: NC não vai para quem não vê relatórios; tarefa comum vai.
  describe("lista de pessoas de NC", () => {
    const COM_CAMPO: MembroObraOption[] = [
      ...MEMBROS.map((m) => ({ ...m, ve_relatorios: true })),
      { user_id: "00000000-0000-4000-8000-000000000009", nome: "Dario Fiscal", email: "dario@x.com", role: "fiscal_usina", ve_relatorios: false },
    ];

    function buscarResponsavel(texto: string) {
      const input = Array.from(document.querySelectorAll<HTMLInputElement>("input[type=text]")).find((i) =>
        i.getAttribute("aria-label")?.includes("responsá")
      )!;
      fireEvent.change(input, { target: { value: texto } });
    }

    it("NC: quem não vê relatórios não aparece como opção", () => {
      render(<TarefaFormPanel action={actionMock} membros={COM_CAMPO} ehNc />);
      buscarResponsavel("dar");
      expect(screen.queryByText("Dario Fiscal", { selector: "button" })).toBeNull();
      expect(screen.getByText("Nenhum membro encontrado.")).toBeInTheDocument();
    });

    it("tarefa comum: o fiscal aparece como opção", () => {
      render(<TarefaFormPanel action={actionMock} membros={COM_CAMPO} />);
      buscarResponsavel("dar");
      expect(screen.getByText("Dario Fiscal", { selector: "button" })).toBeInTheDocument();
    });
  });
});
