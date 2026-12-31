import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ registrar: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/app/(operacao)/recebimento/actions", () => ({ registrarRecebimentoAction: h.registrar }));

import { ConferirPecas } from "../[id]/ConferirPecas";
import type { RegistroPeca } from "@/lib/testemunho/recebimento";

const registro = (extra: Partial<RegistroPeca> = {}): RegistroPeca => ({
  id: "r1", situacao: "integra", porQr: true, observacao: null, fotoUrl: null, motivoCorrecao: null, por: null, em: "2026-01-21T12:00:00Z", visto: null, decisao: null, ...extra,
});
const peca = (n: number, registros: RegistroPeca[] = []) => ({ sondagemId: `s${n}`, codigo: `CPA-000${n}`, codigoProvisorio: null as string | null, caixa: "Caixa 1", local: "km 410+050", letras: ["A"], registros, naoEnsaiar: [] as { letra: string; motivo: string }[] });
const abrir = (pecas = [peca(1), peca(2)]) => render(<ConferirPecas envioId="e1" pecas={pecas} />);
const dialogo = () => within(screen.getByRole("dialog"));

/** Câmera falsa que lê sempre o mesmo código. */
function comLeitor(codigo: string) {
  (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class { detect = async () => [{ rawValue: codigo }]; };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: vi.fn() }] }) } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 });
  Object.defineProperty(HTMLMediaElement.prototype, "srcObject", { configurable: true, set: () => {}, get: () => null });
}
async function lerQr() {
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "Ler QR da peça" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  vi.useRealTimers();
}

beforeEach(() => {
  vi.clearAllMocks();
  h.registrar.mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
});

describe("o que o laboratório precisa saber da peça", () => {
  it("mostra a decisão do gestor e as camadas que não serão ensaiadas, com o motivo", () => {
    abrir([
      {
        ...peca(1, [registro({ situacao: "quebrada", decisao: { tipo: "ensaiar", motivo: "Só a ponta quebrou", por: null, em: "2026-01-22T12:00:00Z" } })]),
        naoEnsaiar: [{ letra: "B", motivo: "Camada fina demais" }],
      },
    ]);
    expect(screen.getByText(/Decisão do gestor: Ensaiar assim mesmo/)).toBeInTheDocument();
    expect(screen.getByText(/Só a ponta quebrou/)).toBeInTheDocument();
    expect(screen.getByText(/Não ensaiar a camada B: Camada fina demais/)).toBeInTheDocument();
  });
});

describe("conferência à mão", () => {
  it("exige escolher a situação; íntegra grava sem foto, marcada como à mão", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Conferir CPA-0001" }));
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    expect(dialogo().getByRole("alert")).toHaveTextContent(/como a peça chegou/i);
    expect(h.registrar).not.toHaveBeenCalled();
    fireEvent.click(dialogo().getByRole("radio", { name: "Íntegra" }));
    expect(dialogo().queryByLabelText(/Foto da peça/)).toBeNull();
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    const f = h.registrar.mock.calls[0][0] as FormData;
    expect([f.get("envioId"), f.get("sondagemId"), f.get("situacao"), f.get("porQr"), f.get("foto")]).toEqual(["e1", "s1", "integra", "false", null]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("peça danificada só grava com foto", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Conferir CPA-0001" }));
    fireEvent.click(dialogo().getByRole("radio", { name: "Quebrada" }));
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    expect(dialogo().getByRole("alert")).toHaveTextContent(/foto/i);
    fireEvent.change(dialogo().getByLabelText(/Foto da peça/), { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    expect((h.registrar.mock.calls[0][0] as FormData).get("foto")).toBeInstanceOf(File);
  });

  it("recusa do servidor aparece no diálogo e o que foi preenchido fica", async () => {
    h.registrar.mockResolvedValue({ ok: false, error: "Este envio foi cancelado." });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Conferir CPA-0001" }));
    fireEvent.click(dialogo().getByRole("radio", { name: "Não chegou" }));
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    expect(await dialogo().findByRole("alert")).toHaveTextContent("Este envio foi cancelado.");
    expect(dialogo().getByRole("radio", { name: "Não chegou" })).toBeChecked();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

describe("peça já registrada", () => {
  it("corrigir pede motivo e aproveita a foto anterior", async () => {
    abrir([peca(1, [registro({ situacao: "quebrada", fotoUrl: "https://foto/1" })])]);
    fireEvent.click(screen.getByRole("button", { name: "Corrigir CPA-0001" }));
    fireEvent.click(dialogo().getByRole("radio", { name: "Trincada" }));
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    expect(dialogo().getByRole("alert")).toHaveTextContent(/motivo/i);
    fireEvent.change(dialogo().getByLabelText(/Motivo da correção/), { target: { value: "olhei de novo" } });
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    const f = h.registrar.mock.calls[0][0] as FormData;
    expect([f.get("motivo"), f.get("porQr")]).toEqual(["olhei de novo", "true"]);
  });

  it("peça que não tinha chegado é recebida depois, sem motivo", () => {
    abrir([peca(1, [registro({ situacao: "nao_chegou", porQr: null })])]);
    fireEvent.click(screen.getByRole("button", { name: "Receber CPA-0001" }));
    expect(dialogo().queryByLabelText(/Motivo/)).toBeNull();
    expect(dialogo().queryByRole("radio", { name: "Não chegou" })).toBeNull();
  });
});

describe("leitura do QR", () => {
  it("navegador sem leitor: explica que a conferência é pela lista", () => {
    abrir();
    expect(screen.queryByRole("button", { name: "Ler QR da peça" })).toBeNull();
    expect(screen.getByText(/pela lista/i)).toBeInTheDocument();
  });

  it("código do envio abre a peça, sem a opção de não ter chegado, e grava como pelo QR", async () => {
    comLeitor("CPA-0002");
    abrir();
    await lerQr();
    expect(screen.getByRole("dialog")).toHaveTextContent("CPA-0002");
    expect(dialogo().queryByRole("radio", { name: "Não chegou" })).toBeNull();
    fireEvent.click(dialogo().getByRole("radio", { name: "Íntegra" }));
    fireEvent.click(dialogo().getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    expect((h.registrar.mock.calls[0][0] as FormData).get("porQr")).toBe("true");
  });

  it("código de outro envio avisa e não abre nada; peça já conferida também avisa", async () => {
    comLeitor("CPA-0999");
    const { unmount } = abrir();
    await lerQr();
    expect(screen.getByRole("alert")).toHaveTextContent(/CPA-0999.*não está neste envio/);
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    comLeitor("CPA-0001");
    abrir([peca(1, [registro()])]);
    await lerQr();
    expect(screen.getByRole("alert")).toHaveTextContent(/já foi conferid/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
