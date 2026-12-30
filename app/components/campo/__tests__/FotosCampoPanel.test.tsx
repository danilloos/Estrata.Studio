import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { FotosCampoPanel, type AnexoUploadState } from "../FotosCampoPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

/**
 * Testes do FotosCampoPanel (T-66, generalizado no T-110) — upload de fotos
 * de campo (só-online v1), agnóstico de entidade (aplicação, pilha, ...).
 *
 * Mock: action injetada (padrão do repo) + useOfflineQueue (online/offline).
 */

const actionMock = vi.fn<
  (prev: AnexoUploadState, fd: FormData) => Promise<AnexoUploadState>
>();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

const onlineRef = { current: true };
vi.mock("@/lib/offline/useOfflineQueue", () => ({
  useOfflineQueue: () => ({ online: onlineRef.current }),
}));

const FOTOS = [
  { id: "f1", url: "https://signed/1", nome_arquivo: "pista1.jpg" },
  { id: "f2", url: "https://signed/2", nome_arquivo: "pista2.jpg" },
];

describe("FotosCampoPanel", () => {
  beforeEach(() => {
    actionMock.mockReset();
    refreshMock.mockReset();
    onlineRef.current = true;
  });

  it("renderiza grid de fotos existentes", () => {
    render(
      <FotosCampoPanel
        entidadeId="a1"
        fieldName="aplicacao_id"
        fotos={FOTOS}
        action={actionMock}
      />
    );
    expect(screen.getByTestId("fotos-grid").children).toHaveLength(2);
  });

  it("espaça os filhos com gap, não com space-y (o último filho é um sr-only)", () => {
    render(
      <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />
    );
    const secao = screen.getByTestId("fotos-campo-panel");
    expect(secao.className).not.toMatch(/space-y/);
    expect(secao.className).toMatch(/\bflex\b/);
    expect(secao.className).toMatch(/\bflex-col\b/);
    expect(secao.className).toMatch(/\bgap-3\b/);
  });

  it("online: sem aviso de offline", () => {
    render(
      <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />
    );
    expect(screen.queryByTestId("fotos-offline-aviso")).toBeNull();
  });

  it("offline: aviso explícito de upload só-online", () => {
    onlineRef.current = false;
    render(
      <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />
    );
    expect(screen.getByTestId("fotos-offline-aviso")).toHaveTextContent(
      /sem conexão/i
    );
  });

  it("upload: FormData usa o fieldName injetado (agnóstico de entidade)", async () => {
    actionMock.mockResolvedValue({ ok: true, anexoId: "anx-1" });
    render(
      <FotosCampoPanel entidadeId="p-9" fieldName="pilha_id" fotos={[]} action={actionMock} />
    );

    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]'
    );
    expect(input).not.toBeNull();
    const file = new File(["fake"], "foto.jpg", { type: "image/jpeg" });
    fireEvent(input!, new Event("change", { bubbles: true }));
    Object.defineProperty(input!, "files", { value: [file] });
    fireEvent.change(input!);

    await waitFor(() => {
      expect(actionMock).toHaveBeenCalledTimes(1);
    });
    const fd = actionMock.mock.calls[0][1] as FormData;
    expect(fd.get("pilha_id")).toBe("p-9");
    expect(fd.get("aplicacao_id")).toBeNull();
    expect(fd.get("foto")).toBeInstanceOf(File);

    await waitFor(() => {
      expect(screen.getByTestId("fotos-ok")).toBeInTheDocument();
    });
    expect(refreshMock).toHaveBeenCalled();
  });

  it("depois do envio, 'Foto(s) anexada(s).' aparece uma única vez na tela", async () => {
    actionMock.mockResolvedValue({ ok: true, anexoId: "anx-1" });
    render(
      <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input!, "files", { value: [new File(["x"], "f.jpg", { type: "image/jpeg" })] });
    fireEvent.change(input!);
    await screen.findByTestId("fotos-ok");
    expect(screen.getAllByText("Foto(s) anexada(s).")).toHaveLength(1);
  });

  it("erro da action aparece com role=alert", async () => {
    actionMock.mockResolvedValue({
      ok: false,
      error: "Foto acima de 8 MB.",
    });
    render(
      <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />
    );

    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]'
    );
    const file = new File(["fake"], "grande.jpg", { type: "image/jpeg" });
    Object.defineProperty(input!, "files", { value: [file] });
    fireEvent.change(input!);

    expect(await screen.findByTestId("fotos-erro")).toHaveTextContent(
      "Foto acima de 8 MB."
    );
  });
});

describe("FotosCampoPanel — papel leitor (T-214 D2)", () => {
  it("leitor ve as fotos, mas nao o campo de upload nem o aviso offline", () => {
    onlineRef.current = false;
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={FOTOS} action={actionMock} />
      </PodeEscreverProvider>,
    );
    expect(screen.getByTestId("fotos-grid").children).toHaveLength(2);
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByTestId("fotos-offline-aviso")).toBeNull();
  });
});
