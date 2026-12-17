/** Rascunho automático do ensaio de campo: digita, remonta, avisa, continua, descarta, envia. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EnsaioCampoFormPanel } from "../EnsaioCampoFormPanel";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ criar: vi.fn() }));
vi.mock("../actions", () => ({ createEnsaioCampoAction: (p: unknown, fd: FormData) => h.criar(p, fd) }));
vi.mock("@/lib/offline/db", () => ({
  openOfflineStore: async () => ({ all: async () => [], put: async () => undefined, delete: async () => undefined, clear: async () => undefined }),
}));

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const APLICACOES = [{ id: "550e8400-e29b-41d4-a716-446655440000", nome: "Aplicação 2026-08-10" }];

beforeEach(() => {
  window.localStorage.clear();
  h.criar.mockReset();
  h.criar.mockResolvedValue({ ok: true, ensaioCampoId: "ec-1" });
  definirContextoRascunho(CTX);
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => definirContextoRascunho(null));

const esperar = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const campo = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const mudar = (id: string, value: string) => fireEvent.change(campo(id), { target: { value } });
const montar = () => render(<EnsaioCampoFormPanel aplicacoes={APLICACOES} defaultOpen />);

describe("EnsaioCampoFormPanel — rascunho automático", () => {
  it("guarda o cabeçalho e os corpos de prova, sem latitude e longitude", async () => {
    montar();
    mudar("ensaio-campo-latitude", "-20.5");
    mudar("ensaio-campo-rodovia", "BR-999");
    mudar("ensaio-campo-cp-0-cp_numero", "CP-01");
    await esperar(800);
    const v = lerRascunho(CTX, "ensaio_campo", null)?.valores ?? {};
    expect(v).toMatchObject({ rodovia: "BR-999" });
    expect((v.corpos_prova as { cp_numero: string }[])[0].cp_numero).toBe("CP-01");
    expect(Object.keys(v)).not.toContain("latitude");
    expect(Object.keys(v)).not.toContain("longitude");
  });

  it("formulário intacto não gera rascunho", async () => {
    montar();
    await esperar(900);
    expect(window.localStorage.length).toBe(0);
  });

  it("remonta: avisa sem preencher; 'Continuar' preenche (inclusive o CP); 'Descartar' apaga", async () => {
    let r = montar();
    mudar("ensaio-campo-rodovia", "BR-999");
    mudar("ensaio-campo-cp-0-cp_numero", "CP-01");
    await esperar(800);
    r.unmount();
    r = montar();
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(campo("ensaio-campo-rodovia").value).toBe("");
    fireEvent.click(screen.getByTestId("rascunho-continuar"));
    await waitFor(() => expect(campo("ensaio-campo-rodovia").value).toBe("BR-999"));
    expect(campo("ensaio-campo-cp-0-cp_numero").value).toBe("CP-01");
    r.unmount();
    montar();
    fireEvent.click(await screen.findByTestId("rascunho-descartar"));
    await waitFor(() => expect(lerRascunho(CTX, "ensaio_campo", null)).toBeNull());
    expect(campo("ensaio-campo-rodovia").value).toBe("");
  });

  it("envio com sucesso apaga o rascunho", async () => {
    montar();
    mudar("ensaio-campo-rodovia", "BR-999");
    mudar("ensaio-campo-km_inicial", "10");
    mudar("ensaio-campo-km_final", "11");
    mudar("ensaio-campo-latitude", "-20.5");
    mudar("ensaio-campo-longitude", "-45.6");
    mudar("ensaio-campo-data_ensaio", "2026-08-16");
    mudar("ensaio-campo-cp-0-cp_numero", "CP-01");
    mudar("ensaio-campo-cp-0-data_extracao", "2026-08-16");
    mudar("ensaio-campo-cp-0-densidade_cp_extraido", "2.350");
    mudar("ensaio-campo-cp-0-densidade_dosagem_laboratorio", "2.400");
    await esperar(800);
    expect(lerRascunho(CTX, "ensaio_campo", null)).not.toBeNull();
    fireEvent.click(screen.getByTestId("ensaio-campo-submit"));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    await waitFor(() => expect(lerRascunho(CTX, "ensaio_campo", null)).toBeNull());
  });
});
