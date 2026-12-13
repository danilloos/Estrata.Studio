/**
 * Testes do UsinaFormPanel (T-61.4 — suite nova; painel convertido do
 * useActionState inexistente no React 18 para handler direto).
 *
 * Cobertura:
 *   - renderização básica (form, campos, botões)
 *   - submit happy-path: chama createUsinaAction com FormData e redireciona
 *   - pending desabilita o botão durante o submit
 *   - fieldErrors do state aparecem no campo
 *   - modo edição usa updateUsinaAction
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { UsinaFormPanel } from "../UsinaFormPanel";

// Mock das Server Actions (padrão NfeFormPanel.test).
const createUsinaActionMock = vi.fn();
const updateUsinaActionMock = vi.fn();
vi.mock("../actions", () => ({
  createUsinaAction: (prev: unknown, formData: FormData) =>
    createUsinaActionMock(prev, formData),
  updateUsinaAction: (prev: unknown, formData: FormData) =>
    updateUsinaActionMock(prev, formData),
}));

// T-250 fatia 3b: sugestão de código livre no sistema (action em lib/usina).
const sugerirMock = vi.fn();
vi.mock("@/lib/usina/actions", () => ({
  sugerirCodigoUsinaAction: (base: string) => sugerirMock(base),
}));

// Mock do router (push/refresh chamados pós-sucesso).
const pushMock = vi.fn();
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

// Mock do useBuscaCnpj — hook de lookup não é alvo destes testes.
vi.mock("@/lib/hooks/useBuscaCnpj", () => ({
  useBuscaCnpj: () => ({
    cnpjInput: "",
    setCnpjInput: vi.fn(),
    buscando: false,
    buscaErro: null,
    buscaAlerta: null,
    dadosSnap: "{}",
    handleBuscarCnpj: vi.fn(),
  }),
}));

function fillValidForm() {
  fireEvent.change(screen.getByTestId("usina-input-nome"), {
    target: { value: "Usina Teste SUL" },
  });
}

describe("UsinaFormPanel", () => {
  beforeEach(() => {
    createUsinaActionMock.mockReset();
    updateUsinaActionMock.mockReset();
    pushMock.mockReset();
    refreshMock.mockReset();
    createUsinaActionMock.mockResolvedValue({ ok: true, id: "usina-new" });
    updateUsinaActionMock.mockResolvedValue({ ok: true, id: "usina-1" });
  });

  it("renderiza form com campo Nome e botão Cadastrar", () => {
    render(<UsinaFormPanel />);
    expect(screen.getByTestId("usina-form")).toBeInTheDocument();
    expect(screen.getByTestId("usina-input-nome")).toBeInTheDocument();
    expect(screen.getByTestId("usina-btn-salvar")).toHaveTextContent("Cadastrar");
  });

  it("T-250.3b: ao sair do nome, sugere um código LIVRE no sistema (a sugestão do banco substitui a local)", async () => {
    sugerirMock.mockResolvedValue("TESSU2");
    render(<UsinaFormPanel />);
    const nome = screen.getByTestId("usina-input-nome");
    fireEvent.change(nome, { target: { value: "Usina Teste SUL" } });
    fireEvent.blur(nome);
    expect(screen.getByTestId("usina-input-codigo")).toHaveValue("TESSUL");
    await waitFor(() => expect(screen.getByTestId("usina-input-codigo")).toHaveValue("TESSU2"));
    expect(sugerirMock).toHaveBeenCalledWith("TESSUL");
  });

  it("T-250.3b: se o usuário já digitou outro código, a sugestão do banco não o sobrescreve", async () => {
    let resolver: (v: string) => void = () => {};
    sugerirMock.mockReturnValue(new Promise<string>((r) => (resolver = r)));
    render(<UsinaFormPanel />);
    const nome = screen.getByTestId("usina-input-nome");
    fireEvent.change(nome, { target: { value: "Usina Teste SUL" } });
    fireEvent.blur(nome);
    fireEvent.change(screen.getByTestId("usina-input-codigo"), { target: { value: "MEU01" } });
    resolver("TESSU2");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId("usina-input-codigo")).toHaveValue("MEU01");
  });

  it("T-250.3b: o erro de código repetido aparece com a sugestão", async () => {
    createUsinaActionMock.mockResolvedValue({
      ok: false,
      error: "Código já usado no sistema; sugestão: TESSU2",
    });
    render(<UsinaFormPanel />);
    fillValidForm();
    fireEvent.submit(screen.getByTestId("usina-form"));
    expect(await screen.findByText(/Código já usado no sistema; sugestão: TESSU2/)).toBeInTheDocument();
  });

  it("modo edição mostra botão Atualizar e usa updateUsinaAction", async () => {
    render(
      <UsinaFormPanel
        usina={{
          id: "usina-1",
          nome: "Usina Norte",
          cnpj: null,
          razao_social: null,
          situacao_cadastral: null,
          municipio: null,
          uf: null,
          ativo: true,
          obra_id: "obra-1",
        } as never}
      />
    );
    expect(screen.getByTestId("usina-btn-salvar")).toHaveTextContent("Atualizar");

    fireEvent.submit(screen.getByTestId("usina-form"));
    await waitFor(() => {
      expect(updateUsinaActionMock).toHaveBeenCalledTimes(1);
    });
    expect(createUsinaActionMock).not.toHaveBeenCalled();
  });

  it("submit create happy-path: action com FormData + redirect pós-sucesso", async () => {
    render(<UsinaFormPanel />);
    fillValidForm();
    fireEvent.submit(screen.getByTestId("usina-form"));

    await waitFor(() => {
      expect(createUsinaActionMock).toHaveBeenCalledTimes(1);
    });
    const fd = createUsinaActionMock.mock.calls[0][1] as FormData;
    expect(fd.get("nome")).toBe("Usina Teste SUL");
    // redirect saiu do render — agora acontece APÓS o sucesso da action
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/usinas");
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("pending: botão desabilita durante o submit e reabilita no fim", async () => {
    let resolveAction: (v: unknown) => void = () => undefined;
    createUsinaActionMock.mockReturnValue(
      new Promise((resolve) => {
        resolveAction = resolve;
      })
    );
    render(<UsinaFormPanel />);
    const btn = screen.getByTestId("usina-btn-salvar");
    expect(btn).not.toBeDisabled();

    fireEvent.submit(screen.getByTestId("usina-form"));
    await waitFor(() => expect(btn).toBeDisabled());
    expect(btn).toHaveTextContent("Salvando…");

    resolveAction({ ok: true, id: "x" });
    await waitFor(() => expect(btn).not.toBeDisabled());
  });

  it("fieldErrors do state aparecem abaixo do campo", async () => {
    createUsinaActionMock.mockResolvedValue({
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { nome: "Nome já existe nesta obra." },
    });
    render(<UsinaFormPanel />);
    fillValidForm();
    fireEvent.submit(screen.getByTestId("usina-form"));

    expect(
      await screen.findByText("Nome já existe nesta obra.")
    ).toBeInTheDocument();
    expect(screen.getByTestId("usina-form-error")).toHaveTextContent(
      "Verifique os campos."
    );
    // erro → NÃO redireciona
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("T-250: sugere o código a partir do nome e envia no FormData", async () => {
    render(<UsinaFormPanel />);
    const codigo = screen.getByTestId("usina-input-codigo");
    expect(codigo).toHaveValue("");
    fillValidForm();
    fireEvent.blur(screen.getByTestId("usina-input-nome"));
    expect(codigo).toHaveValue("TESSUL");

    fireEvent.submit(screen.getByTestId("usina-form"));
    await waitFor(() => expect(createUsinaActionMock).toHaveBeenCalledTimes(1));
    const fd = createUsinaActionMock.mock.calls[0][1] as FormData;
    expect(fd.get("codigo")).toBe("TESSUL");
  });

  it("T-250: não sobrescreve o código que o admin já digitou", () => {
    render(<UsinaFormPanel />);
    fireEvent.change(screen.getByTestId("usina-input-codigo"), { target: { value: "meu01" } });
    fillValidForm();
    fireEvent.blur(screen.getByTestId("usina-input-nome"));
    expect(screen.getByTestId("usina-input-codigo")).toHaveValue("MEU01");
  });

  it("MapsLinkInput resolve link e escreve nos inputs readOnly de latitude/longitude", async () => {
    render(<UsinaFormPanel />);
    const mapsInput = screen.getByTestId("maps-link-input-field");

    fireEvent.change(mapsInput, {
      target: { value: "https://www.google.com/maps/@-25.4,-49.3,15z" },
    });
    fireEvent.blur(mapsInput);

    await waitFor(() => {
      expect(screen.getByTestId("usina-input-latitude")).toHaveValue("-25.4");
      expect(screen.getByTestId("usina-input-longitude")).toHaveValue("-49.3");
    });
  });
});
