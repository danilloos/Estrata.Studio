import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { VarreduraRascunho } from "../VarreduraRascunho";
import { chaveRascunho, gravarRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";
import { fimDaValidade } from "@/lib/rascunho/validade";

const ANA: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const BETO: ContextoRascunho = { userId: "u-beto", clienteId: "c-1", obraId: "o-1" };
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
/** Leitura CRUA: `lerRascunho` apaga vencido ao ler e esconderia se a varredura rodou ou não. */
const existe = (c: ContextoRascunho, form: "nc" | "dosagem") => window.localStorage.getItem(chaveRascunho(c, form, null)) !== null;

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(fimDaValidade(T0) + 60_000); // um minuto depois do vencimento do mais antigo
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("VarreduraRascunho — roda em toda página, sem usuário e sem sessão", () => {
  it("ao abrir o app apaga o vencido de QUALQUER usuário e mantém o válido", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "vencido da Ana" }, T0);
    gravarRascunho(BETO, "dosagem", null, { numero: "válido do Beto" }, fimDaValidade(T0) - 3600_000);
    expect(existe(ANA, "nc")).toBe(true);
    render(<VarreduraRascunho />);
    expect(existe(ANA, "nc")).toBe(false);
    expect(existe(BETO, "dosagem")).toBe(true);
  });

  it("não desenha nada", () => {
    const { container } = render(<VarreduraRascunho />);
    expect(container).toBeEmptyDOMElement();
  });

  it("roda uma vez por carga da página: re-renderizar não varre de novo", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "vencido 1" }, T0);
    const { rerender } = render(<VarreduraRascunho />);
    expect(existe(ANA, "nc")).toBe(false);
    gravarRascunho(BETO, "nc", null, { titulo: "vencido 2, gravado depois" }, T0);
    rerender(<VarreduraRascunho />);
    expect(existe(BETO, "nc")).toBe(true);
  });

  it("nunca lança, nem com o armazenamento bloqueado", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "key").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    expect(() => render(<VarreduraRascunho />)).not.toThrow();
  });
});
