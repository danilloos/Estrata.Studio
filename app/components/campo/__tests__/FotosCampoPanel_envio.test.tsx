import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { FotosCampoPanel, type AnexoUploadState } from "../FotosCampoPanel";

/**
 * 0199 (DECISÃO-231): cada foto leva um identificador de envio gerado no aparelho (`envio_id`). Dois toques no mesmo ciclo
 * mandam um envio só; reenviar a MESMA foto depois de uma falha reaproveita o identificador (o servidor devolve o anexo que
 * já gravou); escolher outra foto, mesmo igual na aparência, é outro envio.
 */
const actionMock = vi.fn<(prev: AnexoUploadState, fd: FormData) => Promise<AnexoUploadState>>();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/offline/useOfflineQueue", () => ({ useOfflineQueue: () => ({ online: true }) }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const foto = (nome = "f.jpg") => new File(["x"], nome, { type: "image/jpeg" });

function escolher(f: File) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [f], configurable: true });
  fireEvent.change(input);
}

beforeEach(() => {
  actionMock.mockReset();
});

describe("FotosCampoPanel — envio único", () => {
  it("cada envio leva um identificador (UUID) no campo envio_id", async () => {
    actionMock.mockResolvedValue({ ok: true, anexoId: "a1" });
    render(<FotosCampoPanel entidadeId="ap-1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />);
    escolher(foto());
    await waitFor(() => expect(actionMock).toHaveBeenCalledTimes(1));
    expect(String(actionMock.mock.calls[0][1].get("envio_id"))).toMatch(UUID);
  });

  it("dois toques no mesmo ciclo (antes da resposta): um envio só", async () => {
    let soltar!: (v: AnexoUploadState) => void;
    actionMock.mockImplementation(() => new Promise((res) => (soltar = res)));
    render(<FotosCampoPanel entidadeId="ap-1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />);
    const f = foto();
    escolher(f);
    escolher(f);
    expect(actionMock).toHaveBeenCalledTimes(1);
    await act(async () => soltar({ ok: true, anexoId: "a1" }));
    expect(await screen.findByTestId("fotos-ok")).toBeInTheDocument();
    expect(actionMock).toHaveBeenCalledTimes(1);
  });

  it("falhou e a pessoa envia a MESMA foto de novo: mesmo identificador; foto nova: outro identificador", async () => {
    actionMock.mockResolvedValueOnce({ ok: false, error: "Falha no upload." });
    actionMock.mockResolvedValue({ ok: true, anexoId: "a1" });
    render(<FotosCampoPanel entidadeId="ap-1" fieldName="aplicacao_id" fotos={[]} action={actionMock} />);
    const f = foto();
    escolher(f);
    await screen.findByTestId("fotos-erro");
    escolher(f);
    await screen.findByTestId("fotos-ok");
    escolher(foto());
    await waitFor(() => expect(actionMock).toHaveBeenCalledTimes(3));
    const ids = actionMock.mock.calls.map((c) => String(c[1].get("envio_id")));
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});
