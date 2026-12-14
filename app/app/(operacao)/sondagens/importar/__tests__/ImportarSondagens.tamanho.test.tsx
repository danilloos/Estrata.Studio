/** P-07 — arquivo acima do limite é recusado no cliente, sem chamar a action (o Next daria HTTP 500). */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ANEXO_MAX_BYTES } from "@/lib/sondagem/schema";

const h = vi.hoisted(() => ({ analisar: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../../importar_actions", () => ({
  analisarImportacaoAction: h.analisar,
  confirmarImportacaoAction: vi.fn(),
}));

import { ImportarSondagens } from "../ImportarSondagens";

function arquivo(tamanho: number) {
  const f = new File(["x"], "furos.xlsx");
  Object.defineProperty(f, "size", { value: tamanho });
  return f;
}

function enviar(f: File) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [f] } });
}

describe("ImportarSondagens — tamanho (P-07)", () => {
  it("arquivo grande: mostra a frase de tamanho e não chama a action", async () => {
    h.analisar.mockClear();
    render(<ImportarSondagens />);
    enviar(arquivo(ANEXO_MAX_BYTES + 1));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O arquivo passa de 10 MB. Divida a planilha em mais de um arquivo."
    );
    expect(h.analisar).not.toHaveBeenCalled();
  });

  it("arquivo dentro do limite segue para a análise", async () => {
    h.analisar.mockClear();
    h.analisar.mockResolvedValue({ ok: false, error: "x" });
    render(<ImportarSondagens />);
    enviar(arquivo(1000));
    await screen.findByRole("alert");
    expect(h.analisar).toHaveBeenCalledTimes(1);
  });
});
