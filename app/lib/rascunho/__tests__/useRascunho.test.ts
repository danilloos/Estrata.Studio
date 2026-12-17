import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useRascunho } from "../useRascunho";
import { definirContextoRascunho } from "../contexto";
import { chaveRascunho, gravarRascunho, lerRascunho, type ContextoRascunho } from "../armazenamento";

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const CAMPOS = ["titulo", "foto_termometro", "senha", "n", "componentes"] as const;

type P = { valores: Record<string, unknown>; ativo?: boolean; alvo?: string | null; habilitado?: boolean };
const monta = (inicial: P) =>
  renderHook((p: P) => useRascunho({ form: "nc", alvo: p.alvo ?? null, ativo: p.ativo ?? true, habilitado: p.habilitado, valores: p.valores, campos: CAMPOS }), {
    initialProps: inicial,
  });

beforeEach(() => {
  window.localStorage.clear();
  definirContextoRascunho(CTX);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  definirContextoRascunho(null);
});

const digitar = async (h: ReturnType<typeof monta>, valores: Record<string, unknown>, extra: Partial<P> = {}) => {
  h.rerender({ valores, ...extra });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
};

describe("useRascunho", () => {
  it("guarda com atraso (debounce) e só depois de a pessoa mudar algo", async () => {
    const h = monta({ valores: { titulo: "" } });
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(lerRascunho(CTX, "nc", null)).toBeNull(); // nada digitado: nada guardado
    h.rerender({ valores: { titulo: "Pla" } });
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    expect(lerRascunho(CTX, "nc", null)).toBeNull(); // ainda dentro do atraso
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
    expect(lerRascunho(CTX, "nc", null)?.valores).toEqual({ titulo: "Pla" });
    expect(h.result.current.salvoEm).toBe(Date.now());
  });

  it("não guarda foto, arquivo nem senha, mesmo recebendo no valor", async () => {
    const h = monta({ valores: { titulo: "" } });
    await digitar(h, { titulo: "a", foto_termometro: new File(["x"], "t.jpg"), senha: "123", fora_da_lista: "x" });
    const r = lerRascunho(CTX, "nc", null)!;
    expect(r.valores).toEqual({ titulo: "a" });
    expect(JSON.stringify(window.localStorage)).not.toContain("t.jpg");
    expect(JSON.stringify(window.localStorage)).not.toContain("123");
  });

  it("com rascunho válido mostra o aviso e NÃO preenche nem sobrescreve até a escolha", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "guardado" }, Date.now() - 3600_000);
    const h = monta({ valores: { titulo: "" } });
    expect(h.result.current.aviso?.valores).toEqual({ titulo: "guardado" });
    await digitar(h, { titulo: "digitei" });
    expect(lerRascunho(CTX, "nc", null)?.valores).toEqual({ titulo: "guardado" }); // não sobrescreveu
    let devolvido: Record<string, unknown> | null = null;
    act(() => {
      devolvido = h.result.current.continuar();
    });
    expect(devolvido).toEqual({ titulo: "guardado" });
    expect(h.result.current.aviso).toBeNull();
  });

  it("descartar o aviso apaga o rascunho", () => {
    gravarRascunho(CTX, "nc", null, { titulo: "guardado" });
    const h = monta({ valores: { titulo: "" } });
    act(() => h.result.current.descartarAviso());
    expect(h.result.current.aviso).toBeNull();
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
  });

  it("REGRA GERAL: formulário igual ao estado inicial (campo ausente que vira \"\" depois de a tela montar) NUNCA gera rascunho", async () => {
    const h = monta({ valores: { titulo: undefined as unknown as string } });
    await digitar(h, { titulo: "" });
    await digitar(h, { titulo: "", extra: undefined as unknown as string });
    expect(window.localStorage.length).toBe(0);
    expect(h.result.current.salvoEm).toBeNull();
    expect(h.result.current.temAlgo()).toBe(false);
  });

  it("REGRA GERAL: descartar o aviso e não digitar nada deixa o armazenamento sem chave (A1 do navegador r13)", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "guardado" }, Date.now() - 3600_000);
    const h = monta({ valores: { titulo: undefined as unknown as string, componentes: [{ classe: "A", material: undefined }] } });
    act(() => h.result.current.descartarAviso());
    // a tela re-renderiza depois de montar os campos: ausente vira "" (era o caso do select da dosagem)
    await digitar(h, { titulo: "", componentes: [{ classe: "A", material: "" }] });
    expect(window.localStorage.length).toBe(0);
  });

  it("REGRA GERAL: rascunho antigo vazio (igual ao inicial) não gera aviso", () => {
    gravarRascunho(CTX, "nc", null, { titulo: "" });
    expect(monta({ valores: { titulo: undefined as unknown as string } }).result.current.aviso).toBeNull();
  });

  it("REGRA GERAL: digitar de verdade continua gravando; 0 e false contam como digitados", async () => {
    const h = monta({ valores: { titulo: "", n: undefined as unknown as number } });
    await digitar(h, { titulo: "", n: 0 });
    expect(lerRascunho(CTX, "nc", null)?.valores).toEqual({ titulo: "" , n: 0 });
  });

  it("sem rascunho, rascunho vencido ou de outro alvo/usuário: nenhum aviso", () => {
    gravarRascunho(CTX, "nc", "outro", { titulo: "x" });
    gravarRascunho({ ...CTX, userId: "u-beto" }, "nc", null, { titulo: "do Beto" });
    expect(monta({ valores: { titulo: "" } }).result.current.aviso).toBeNull();
    window.localStorage.clear();
    gravarRascunho(CTX, "nc", null, { titulo: "velho" }, Date.now() - 72 * 3600_000); // validade nova: fim do dia seguinte (72 h atrás vence em qualquer hora do dia)
    expect(monta({ valores: { titulo: "" } }).result.current.aviso).toBeNull();
  });

  it("rascunho igual ao que já está no formulário não gera aviso (reabrir o painel)", () => {
    gravarRascunho(CTX, "nc", null, { titulo: "igual" });
    expect(monta({ valores: { titulo: "igual" } }).result.current.aviso).toBeNull();
  });

  it("apagar() remove e o atraso pendente não ressuscita o rascunho", async () => {
    const h = monta({ valores: { titulo: "" } });
    await digitar(h, { titulo: "a" });
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
    h.rerender({ valores: { titulo: "ab" } });
    act(() => h.result.current.apagar()); // salvou o formulário antes do atraso vencer
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
    expect(h.result.current.salvoEm).toBeNull();
  });

  it("gravar, continuar, descartar e apagar não usam a rede (texto legal: nada vai ao servidor)", async () => {
    const fetchSpy = vi.fn();
    const beacon = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    try {
      const h = monta({ valores: { titulo: "" } });
      await digitar(h, { titulo: "a" });
      await digitar(h, { titulo: "ab" });
      act(() => void h.result.current.apagar());
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(beacon).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, "sendBeacon");
    }
  });

  it("desmontar (sessão perdida, navegação) NÃO apaga o rascunho", async () => {
    const h = monta({ valores: { titulo: "" } });
    await digitar(h, { titulo: "a" });
    h.unmount();
    expect(window.localStorage.getItem(chaveRascunho(CTX, "nc", null))).not.toBeNull();
  });

  it("painel fechado (ativo=false) ou formulário não habilitado: não lê nem grava", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "guardado" });
    const h = monta({ valores: { titulo: "" }, ativo: false });
    expect(h.result.current.aviso).toBeNull();
    await digitar(h, { titulo: "x" }, { ativo: false });
    expect(lerRascunho(CTX, "nc", null)?.valores).toEqual({ titulo: "guardado" });
    const h2 = monta({ valores: { titulo: "" }, habilitado: false });
    expect(h2.result.current.aviso).toBeNull();
  });

  it("sem contexto (obra desconhecida): inerte", async () => {
    definirContextoRascunho(null);
    const h = monta({ valores: { titulo: "" } });
    await digitar(h, { titulo: "a" });
    expect(window.localStorage.length).toBe(0);
    expect(h.result.current.salvoEm).toBeNull();
  });

  it("armazenamento cheio: o hook segue sem erro e sem indicador", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("cota", "QuotaExceededError");
    });
    const h = monta({ valores: { titulo: "" } });
    await digitar(h, { titulo: "a" });
    expect(h.result.current.salvoEm).toBeNull();
    vi.restoreAllMocks();
  });

  it("temAlgo(): falso ao abrir, verdadeiro depois de digitar ou com aviso pendente", async () => {
    const h = monta({ valores: { titulo: "" } });
    expect(h.result.current.temAlgo()).toBe(false);
    h.rerender({ valores: { titulo: "a" } });
    expect(h.result.current.temAlgo()).toBe(true);
    window.localStorage.clear();
    gravarRascunho(CTX, "nc", null, { titulo: "guardado" });
    expect(monta({ valores: { titulo: "" } }).result.current.temAlgo()).toBe(true);
  });

  it("valor sugerido que chega junto com a habilitação (ex.: km do ticket) não vira rascunho", async () => {
    const h = monta({ valores: { titulo: "" }, habilitado: false });
    h.rerender({ valores: { titulo: "sugerido pelo sistema" }, habilitado: true });
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
    expect(h.result.current.temAlgo()).toBe(false);
    // e o que a pessoa digitar depois disso continua sendo guardado
    await digitar(h, { titulo: "sugerido pelo sistema + eu" });
    expect(lerRascunho(CTX, "nc", null)?.valores).toEqual({ titulo: "sugerido pelo sistema + eu" });
  });

  it("trocar o alvo (outra carga) lê o rascunho daquele alvo", () => {
    gravarRascunho(CTX, "nc", "carga-2", { titulo: "da carga 2" });
    const h = monta({ valores: { titulo: "" }, alvo: "carga-1" });
    expect(h.result.current.aviso).toBeNull();
    h.rerender({ valores: { titulo: "" }, alvo: "carga-2" });
    expect(h.result.current.aviso?.valores).toEqual({ titulo: "da carga 2" });
  });
});
