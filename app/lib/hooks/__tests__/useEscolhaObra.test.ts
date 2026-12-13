import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";

const setActiveObraIdAction = vi.fn();
vi.mock("@/lib/obra/actions", () => ({
  setActiveObraIdAction: (...a: unknown[]) => setActiveObraIdAction(...a),
}));
const isRedirectError = vi.fn();
vi.mock("next/dist/client/components/redirect-error", () => ({
  isRedirectError: (e: unknown) => isRedirectError(e),
}));

import { useEscolhaObra } from "../useEscolhaObra";

function obra(p: Partial<ObraEscolha>): ObraEscolha {
  return {
    id: "o1",
    nome: "Obra 1",
    codigo: null,
    role: "gestor",
    situacao: "ativo",
    projeto_id: "p1",
    projeto_nome: "Concessão B",
    ponto: null,
    faixas: [],
    tipo_rotulo: null,
    tipo_chave: null,
    ...p,
  };
}

const OBRAS: ObraEscolha[] = [
  obra({ id: "a", projeto_id: "p2", projeto_nome: "Concessão B", faixas: [{ rodovia: "BR-2" } as never, { rodovia: "BR-1" } as never] }),
  obra({ id: "b", projeto_id: "p1", projeto_nome: "Concessão A", situacao: "pausado", faixas: [{ rodovia: "BR-1" } as never] }),
  obra({ id: "c", projeto_id: "p1", projeto_nome: "Concessão A", situacao: "ativo" }),
];

beforeEach(() => {
  setActiveObraIdAction.mockReset();
  isRedirectError.mockReset().mockReturnValue(false);
});

describe("useEscolhaObra — derivados", () => {
  it("concessões únicas ordenadas por nome, rodovias únicas ordenadas, contagem por situação", () => {
    const { result } = renderHook(() => useEscolhaObra(OBRAS, "/home"));
    expect(result.current.concessoes).toEqual([
      { id: "p1", nome: "Concessão A" },
      { id: "p2", nome: "Concessão B" },
    ]);
    expect(result.current.rodovias).toEqual(["BR-1", "BR-2"]);
    expect(result.current.contagem).toEqual({ ativo: 2, pausado: 1, encerrado: 0 });
    expect(result.current.tipos[0]).toHaveProperty("icone");
  });
});

describe("useEscolhaObra — entrar", () => {
  it("usa o destino padrão e o destino explícito", async () => {
    setActiveObraIdAction.mockResolvedValue({ ok: true });
    const { result } = renderHook(() => useEscolhaObra(OBRAS, "/home"));
    await act(async () => result.current.entrar("a"));
    expect(setActiveObraIdAction).toHaveBeenLastCalledWith("a", "/home");
    await act(async () => result.current.entrar("b", "/lotes"));
    expect(setActiveObraIdAction).toHaveBeenLastCalledWith("b", "/lotes");
  });

  it("falha da action: mostra o erro e libera 'entrando'", async () => {
    setActiveObraIdAction.mockResolvedValue({ ok: false, error: "Sem acesso" });
    const { result } = renderHook(() => useEscolhaObra(OBRAS, "/home"));
    await act(async () => result.current.entrar("a"));
    expect(result.current.erro).toBe("Sem acesso");
    expect(result.current.entrando).toBeNull();
  });

  it("redirect do servidor = sucesso: mantém 'entrando' e sem erro", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    isRedirectError.mockReturnValue(true);
    setActiveObraIdAction.mockRejectedValue(redirect);
    const { result } = renderHook(() => useEscolhaObra(OBRAS, "/home"));
    await act(async () => result.current.entrar("a"));
    expect(result.current.entrando).toBe("a");
    expect(result.current.erro).toBeNull();
  });

  it("exceção real: mensagem genérica e libera 'entrando'", async () => {
    setActiveObraIdAction.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useEscolhaObra(OBRAS, "/home"));
    await act(async () => result.current.entrar("a"));
    expect(result.current.erro).toBe("Não foi possível entrar na obra agora.");
    expect(result.current.entrando).toBeNull();
  });
});
