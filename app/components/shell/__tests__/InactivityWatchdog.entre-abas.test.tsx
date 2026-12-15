import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { INACTIVITY_TIMEOUT_MS } from "@/lib/session-timeout";

/**
 * Aba esquecida não derruba a aba em uso. Cada aba mede a inatividade em memória; a última atividade de cada uma vai
 * também ao `localStorage` (carimbo de tempo, no máximo a cada 10 s) e o relógio que decide a saída usa o MAIOR entre o
 * da própria aba e o do armazenamento. Num mesmo teste o jsdom tem uma só janela, então "a outra aba" é simulada do
 * jeito que ela aparece para esta: uma gravação no armazenamento mais o evento `storage`.
 */
const logoutAction = vi.fn();
vi.mock("@/lib/logout", () => ({ logoutAction: (...a: unknown[]) => logoutAction(...a) }));
vi.mock("@/lib/offline/db", () => ({ limparAoExpirarSessao: vi.fn().mockResolvedValue(undefined) }));

const { InactivityWatchdog } = await import("../InactivityWatchdog");

const CHAVE = "estrata.atividade";
const MIN = 60_000;

const avancar = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** A outra aba teve atividade agora: grava o carimbo e avisa esta aba, como o navegador faz. */
function outraAbaAtiva() {
  const valor = String(Date.now());
  window.localStorage.setItem(CHAVE, valor);
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: CHAVE, newValue: valor }));
  });
}

describe("InactivityWatchdog — várias abas", () => {
  beforeEach(() => {
    logoutAction.mockClear();
    window.localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("aba parada com a outra aba ativa: não sai (a outra aba grava atividade a cada 10 min por 90 min)", async () => {
    render(<InactivityWatchdog />);
    for (let i = 0; i < 9; i++) {
      await avancar(10 * MIN);
      outraAbaAtiva();
    }
    await avancar(5 * MIN);
    expect(logoutAction).not.toHaveBeenCalled();
  });

  it("todas as abas paradas: sai 1 h depois da última atividade de QUALQUER aba, não antes", async () => {
    render(<InactivityWatchdog />);
    await avancar(30 * MIN);
    outraAbaAtiva(); // última atividade, aos 30 min
    await avancar(59 * MIN); // 89 min no relógio desta aba, 59 min depois da outra
    expect(logoutAction).not.toHaveBeenCalled();
    await avancar(2 * MIN); // 61 min depois da última atividade
    expect(logoutAction).toHaveBeenCalledTimes(1);
  });

  it("nenhuma aba teve atividade: sai em 1 h, como sempre (a saída por inatividade não enfraquece)", async () => {
    render(<InactivityWatchdog />);
    await avancar(INACTIVITY_TIMEOUT_MS - 5000);
    expect(logoutAction).not.toHaveBeenCalled();
    await avancar(6000);
    expect(logoutAction).toHaveBeenCalledTimes(1);
  });

  it("a atividade desta aba vai ao armazenamento, no máximo a cada 10 s", async () => {
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    render(<InactivityWatchdog />);
    const gravacoes = () => gravar.mock.calls.filter(([k]) => k === CHAVE).length;
    const base = gravacoes();
    expect(base).toBeGreaterThanOrEqual(1);

    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new Event("pointerdown"));
      await avancar(1000);
    }
    expect(gravacoes()).toBe(base); // dentro de 10 s: nenhuma gravação nova

    await avancar(10_000);
    window.dispatchEvent(new Event("pointerdown"));
    expect(gravacoes()).toBe(base + 1);
  });

  it("o armazenamento guarda só um carimbo de tempo (nenhum dado pessoal)", () => {
    render(<InactivityWatchdog />);
    window.dispatchEvent(new Event("pointerdown"));
    const valor = window.localStorage.getItem(CHAVE);
    expect(valor).toMatch(/^\d{13}$/);
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith("estrata.atividade"))).toEqual([CHAVE]);
  });

  it("armazenamento indisponível (lança): vale o comportamento de antes — sai em 1 h e nada quebra", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    render(<InactivityWatchdog />);
    window.dispatchEvent(new Event("pointerdown"));
    await avancar(INACTIVITY_TIMEOUT_MS - 5000);
    expect(logoutAction).not.toHaveBeenCalled();
    await avancar(6000);
    expect(logoutAction).toHaveBeenCalledTimes(1);
  });

  it("carimbo no futuro (relógio da outra aba adiantado) é ignorado: não adia a saída", async () => {
    window.localStorage.setItem(CHAVE, String(Date.now() + 5 * 60 * MIN));
    render(<InactivityWatchdog />);
    await avancar(INACTIVITY_TIMEOUT_MS + 1000);
    expect(logoutAction).toHaveBeenCalledTimes(1);
  });

  it("carimbo velho de uma sessão anterior (5 h atrás) não encurta nem alonga a saída", async () => {
    window.localStorage.setItem(CHAVE, String(Date.now() - 5 * 60 * MIN));
    render(<InactivityWatchdog />);
    await avancar(INACTIVITY_TIMEOUT_MS - 5000);
    expect(logoutAction).not.toHaveBeenCalled();
    await avancar(6000);
    expect(logoutAction).toHaveBeenCalledTimes(1);
  });

  it("evento `storage` de outra chave não mexe no relógio", async () => {
    render(<InactivityWatchdog />);
    await avancar(30 * MIN);
    window.localStorage.setItem("estrata.rascunho.x", String(Date.now()));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "estrata.rascunho.x", newValue: "1" }));
    });
    await avancar(31 * MIN);
    expect(logoutAction).toHaveBeenCalledTimes(1);
  });
});
