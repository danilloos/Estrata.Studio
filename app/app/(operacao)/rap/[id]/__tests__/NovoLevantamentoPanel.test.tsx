import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NovoLevantamentoPanel } from "../NovoLevantamentoPanel";
import type { CriarLevantamentoState } from "../../actions";
import type { AnexoUploadState } from "@/components/campo/FotosCampoPanel";

/**
 * NovoLevantamentoPanel (T-113.B) — cubagem de pilha de RAP.
 *
 * Cobertura: abertura do form flutuante, observação obrigatória quando
 * contaminado (espelha o refine do zod), fluxo de 2 passos (cria
 * levantamento → sobe fotos selecionadas), erro de cada etapa.
 */

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

const criarLevantamentoAction = vi.fn<
  (prev: CriarLevantamentoState, fd: FormData) => Promise<CriarLevantamentoState>
>();
const anexarFotoAction = vi.fn<
  (prev: AnexoUploadState, fd: FormData) => Promise<AnexoUploadState>
>();

function abrirPainel() {
  // T-165 f2: o gatilho virou pílula ("+ Novo levantamento"); o título longo
  // segue existindo, mas dentro do dialog.
  fireEvent.click(screen.getByRole("button", { name: /Novo levantamento/ }));
}

function preencherCamposObrigatorios() {
  fireEvent.change(screen.getByTestId("levantamento-data"), { target: { value: "2026-09-07" } });
  fireEvent.change(screen.getByTestId("levantamento-volume"), { target: { value: "850" } });
  fireEvent.change(screen.getByTestId("levantamento-forma"), { target: { value: "topografia" } });
  fireEvent.change(screen.getByTestId("levantamento-contaminacao"), { target: { value: "limpo" } });
}

describe("NovoLevantamentoPanel", () => {
  beforeEach(() => {
    refreshMock.mockReset();
    criarLevantamentoAction.mockReset();
    anexarFotoAction.mockReset();
  });

  it("renderiza fechado por padrão; abre ao clicar no header", () => {
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    expect(screen.getByTestId("novo-levantamento-panel")).toHaveAttribute("data-open", "false");
    abrirPainel();
    expect(screen.getByTestId("novo-levantamento-panel")).toHaveAttribute("data-open", "true");
  });

  it("submit com campos válidos (contaminacao=limpo) chama a action com FormData correto", async () => {
    criarLevantamentoAction.mockResolvedValue({ ok: true, levantamentoId: "levant-1" });
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-9"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    preencherCamposObrigatorios();
    fireEvent.click(screen.getByTestId("novo-levantamento-salvar"));

    await waitFor(() => expect(criarLevantamentoAction).toHaveBeenCalledTimes(1));
    const fd = criarLevantamentoAction.mock.calls[0][1] as FormData;
    expect(fd.get("pilha_id")).toBe("pilha-9");
    expect(fd.get("data")).toBe("2026-09-07");
    expect(fd.get("volume_m3")).toBe("850");
    expect(fd.get("forma_levantamento")).toBe("topografia");
    expect(fd.get("contaminacao")).toBe("limpo");
    expect(anexarFotoAction).not.toHaveBeenCalled();

    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("contaminacao≠limpo sem observação bloqueia submit (refine client-side)", async () => {
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    preencherCamposObrigatorios();
    fireEvent.change(screen.getByTestId("levantamento-contaminacao"), {
      target: { value: "organica" },
    });
    fireEvent.click(screen.getByTestId("novo-levantamento-salvar"));

    await new Promise((r) => setTimeout(r, 50));
    expect(criarLevantamentoAction).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Descreva a contaminação encontrada/)
    ).toBeInTheDocument();
  });

  it("contaminacao≠limpo COM observação passa e envia observacao no FormData", async () => {
    criarLevantamentoAction.mockResolvedValue({ ok: true, levantamentoId: "levant-2" });
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    preencherCamposObrigatorios();
    fireEvent.change(screen.getByTestId("levantamento-contaminacao"), {
      target: { value: "organica" },
    });
    fireEvent.change(screen.getByTestId("levantamento-observacao"), {
      target: { value: "Óleo visível na pilha" },
    });
    fireEvent.click(screen.getByTestId("novo-levantamento-salvar"));

    await waitFor(() => expect(criarLevantamentoAction).toHaveBeenCalledTimes(1));
    const fd = criarLevantamentoAction.mock.calls[0][1] as FormData;
    expect(fd.get("observacao")).toBe("Óleo visível na pilha");
  });

  it("label da observação muda pra 'obrigatória' quando contaminado", () => {
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    expect(screen.getByText("Observação")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("levantamento-contaminacao"), {
      target: { value: "inorganica" },
    });
    expect(screen.getByText("Observação sobre a contaminação *")).toBeInTheDocument();
  });

  it("upload de foto: após criar com sucesso, sobe cada arquivo selecionado com levantamento_id novo", async () => {
    criarLevantamentoAction.mockResolvedValue({ ok: true, levantamentoId: "levant-3" });
    anexarFotoAction.mockResolvedValue({ ok: true, anexoId: "anexo-1" });
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    preencherCamposObrigatorios();

    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    const file = new File(["fake"], "pilha.jpg", { type: "image/jpeg" });
    fireEvent(fileInput!, new Event("change", { bubbles: true }));
    Object.defineProperty(fileInput!, "files", { value: [file] });
    fireEvent.change(fileInput!);

    expect(
      await within(screen.getByTestId("levantamento-fotos-selecionadas")).findByText("pilha.jpg")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("novo-levantamento-salvar"));

    await waitFor(() => expect(anexarFotoAction).toHaveBeenCalledTimes(1));
    const fotoFd = anexarFotoAction.mock.calls[0][1] as FormData;
    expect(fotoFd.get("levantamento_id")).toBe("levant-3");
    expect(fotoFd.get("pilha_id")).toBe("pilha-1");
    expect(fotoFd.get("foto")).toBeInstanceOf(File);
    expect(String(fotoFd.get("envio_id"))).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });

  it("erro no criarLevantamentoAction aparece na tela e não tenta subir foto", async () => {
    criarLevantamentoAction.mockResolvedValue({ ok: false, error: "Falha ao salvar." });
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    preencherCamposObrigatorios();
    fireEvent.click(screen.getByTestId("novo-levantamento-salvar"));

    expect(await screen.findByTestId("novo-levantamento-server-error")).toHaveTextContent(
      "Falha ao salvar."
    );
    expect(anexarFotoAction).not.toHaveBeenCalled();
  });

  it("erro no upload de foto aparece com aviso — levantamento já foi salvo", async () => {
    criarLevantamentoAction.mockResolvedValue({ ok: true, levantamentoId: "levant-4" });
    anexarFotoAction.mockResolvedValue({ ok: false, error: "Foto acima de 8 MB." });
    render(
      <NovoLevantamentoPanel
        pilhaId="pilha-1"
        criarLevantamentoAction={criarLevantamentoAction}
        anexarFotoAction={anexarFotoAction}
      />
    );
    abrirPainel();
    preencherCamposObrigatorios();

    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    const file = new File(["fake"], "grande.jpg", { type: "image/jpeg" });
    Object.defineProperty(fileInput!, "files", { value: [file] });
    fireEvent.change(fileInput!);

    fireEvent.click(screen.getByTestId("novo-levantamento-salvar"));

    expect(await screen.findByTestId("novo-levantamento-erro-fotos")).toHaveTextContent(
      /foto acima de 8 mb/i
    );
  });
});
