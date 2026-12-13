import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Mock do next/navigation.useRouter — capturamos push para assertionar redirect.
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));

// Mock da Server Action — InlineEnsaioForm redireciona em sucesso.
const createEnsaioActionMock = vi.fn();
vi.mock("@/app/(operacao)/ensaios/actions", () => ({
  createEnsaioAction: (prev: unknown, formData: FormData) =>
    createEnsaioActionMock(prev, formData),
}));

import { InlineEnsaioForm } from "../InlineEnsaioForm";

const INITIAL_VALUES = {
  familia: "misturas_asfalticas" as const,
  etapa: "usinagem" as const,
  tipo: "teor_de_ligante",
  ref_tipo: "lote" as const,
  ref_id: "550e8400-e29b-41d4-a716-446655440000",
  ref_label: "045820 (2026-07-16)",
};

describe("InlineEnsaioForm (T-16.y)", () => {
  beforeEach(() => {
    pushMock.mockReset();
    createEnsaioActionMock.mockReset();
    createEnsaioActionMock.mockResolvedValue({
      ok: true,
      ensaioId: "ensaio-new",
    });
  });

  it("renderiza o EnsaioFormPanel com defaultOpen (form visível)", () => {
    render(
      <InlineEnsaioForm
        initialValues={INITIAL_VALUES}
        loteId="550e8400-e29b-41d4-a716-446655440000"
        loteTicket="045820 (2026-07-16)"
      />
    );
    // Título do painel sempre renderizado (mesmo colapsado).
    // Cadastro flutuante: título no gatilho + no cabeçalho do dialog aberto.
    expect(screen.getAllByText("Cadastrar novo ensaio").length).toBeGreaterThan(0);
    // defaultOpen=true → corpo visível, com o input de tipo pré-preenchido.
    expect(screen.getByTestId("ensaio-tipo")).toBeInTheDocument();
    // Cadastro aberto = dialog flutuante sobre a tela. O gatilho sai da
    // árvore de acessibilidade enquanto o modal está aberto (Radix marca o
    // resto da página como aria-hidden), então o estado aberto é conferido
    // pelo próprio dialog, não pelo aria-expanded do botão.
    expect(
      screen.getByRole("dialog", { name: /Cadastrar novo ensaio/ })
    ).toBeInTheDocument();
  });

  it("pré-preenche tipo + familia + etapa a partir de initialValues", () => {
    render(
      <InlineEnsaioForm
        initialValues={INITIAL_VALUES}
        loteId="550e8400-e29b-41d4-a716-446655440000"
        loteTicket="045820 (2026-07-16)"
      />
    );
    const tipo = screen.getByTestId("ensaio-tipo") as HTMLInputElement;
    expect(tipo.value).toBe("teor_de_ligante");
    const familiaRg = screen.getByRole("radiogroup", {
      name: "Família do ensaio",
    });
    expect(familiaRg.getAttribute("data-value")).toBe("misturas_asfalticas");
  });

  it("lockRef=true ativo: exibe banner 'vinculado a este lote' + esconde select de lotes", () => {
    render(
      <InlineEnsaioForm
        initialValues={INITIAL_VALUES}
        loteId="550e8400-e29b-41d4-a716-446655440000"
        loteTicket="045820 (2026-07-16)"
      />
    );
    expect(screen.getByTestId("ensaio-ref-locked")).toBeInTheDocument();
    // select de lotes não deve aparecer (lockRef=true)
    expect(screen.queryByTestId("ensaio-ref_id")).not.toBeInTheDocument();
    // radiogroup de "Tipo de referência" também não
    expect(
      screen.queryByRole("radiogroup", { name: "Tipo de referência" })
    ).not.toBeInTheDocument();
  });

  it("hidden inputs carregam ref_tipo/ref_id/ref_label travados ao lote da URL", () => {
    render(
      <InlineEnsaioForm
        initialValues={INITIAL_VALUES}
        loteId="550e8400-e29b-41d4-a716-446655440000"
        loteTicket="045820 (2026-07-16)"
      />
    );
    const refTipo = screen.getByTestId(
      "ensaio-ref_tipo-hidden"
    ) as HTMLInputElement;
    const refId = screen.getByTestId(
      "ensaio-ref_id-hidden"
    ) as HTMLInputElement;
    const refLabel = screen.getByTestId(
      "ensaio-ref_label-hidden"
    ) as HTMLInputElement;
    expect(refTipo.value).toBe("lote");
    expect(refId.value).toBe("550e8400-e29b-41d4-a716-446655440000");
    expect(refLabel.value).toBe("045820 (2026-07-16)");
  });

  it("redireciona para /ensaios/[ensaioId] após submit com sucesso", async () => {
    render(
      <InlineEnsaioForm
        initialValues={INITIAL_VALUES}
        loteId="550e8400-e29b-41d4-a716-446655440000"
        loteTicket="045820 (2026-07-16)"
      />
    );
    // Familia/etapa/tipo já pré-preenchidos pelo initialValues; falta
    // resultado_valor + data (não vêm do deep-link).
    fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
      target: { value: "5,2" },
    });
    fireEvent.change(screen.getByTestId("ensaio-resultado_unidade"), {
      target: { value: "%" },
    });
    fireEvent.change(screen.getByTestId("ensaio-data"), {
      target: { value: "2026-07-29T10:30" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledTimes(1));
    expect(pushMock).toHaveBeenCalledWith("/ensaios/ensaio-new");
  });

  it("NÃO redireciona quando a action retorna erro", async () => {
    createEnsaioActionMock.mockResolvedValue({
      ok: false,
      error: "Acesso negado.",
    });
    render(
      <InlineEnsaioForm
        initialValues={INITIAL_VALUES}
        loteId="550e8400-e29b-41d4-a716-446655440000"
        loteTicket="045820 (2026-07-16)"
      />
    );
    fireEvent.change(screen.getByTestId("ensaio-resultado_valor"), {
      target: { value: "5,2" },
    });
    fireEvent.change(screen.getByTestId("ensaio-data"), {
      target: { value: "2026-07-29T10:30" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Salvar ensaio/ }));

    await waitFor(() =>
      expect(screen.getByTestId("ensaio-form-server-error")).toBeInTheDocument()
    );
    expect(pushMock).not.toHaveBeenCalled();
  });
});
