/** Rascunho automático do cadastro manual de aplicação: digita, remonta, avisa, continua, descarta, envia. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AplicacaoFormPanel } from "../AplicacaoFormPanel";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ criar: vi.fn() }));
vi.mock("../actions", () => ({ createAplicacaoAction: (p: unknown, fd: FormData) => h.criar(p, fd) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("maplibre-gl", () => ({ default: { Map: vi.fn(() => ({ addSource: vi.fn(), addLayer: vi.fn(), getSource: vi.fn(), on: vi.fn(), remove: vi.fn() })) } }));

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const PROPS = { lotes: [], usinas: [], defaultOpen: true };

beforeEach(() => {
  window.localStorage.clear();
  h.criar.mockReset();
  h.criar.mockResolvedValue({ ok: true, aplicacaoId: "ap-1" });
  definirContextoRascunho(CTX);
});
afterEach(() => definirContextoRascunho(null));

const esperar = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const campo = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const digitarRodovia = async (v: string) => {
  fireEvent.change(campo("trecho-rodovia"), { target: { value: v } });
  await esperar(800);
};
const preencherValido = () => {
  const set = (id: string, value: string) => fireEvent.change(campo(id), { target: { value } });
  set("trecho-rodovia", "BR-999");
  set("trecho-km_inicial", "100");
  set("trecho-km_final", "100.5");
  set("trecho-latitude", "-23.5");
  set("trecho-longitude", "-46.6");
  set("aplicacao-data_aplicacao", "2026-07-15");
  set("aplicacao-espessura_mm", "50");
  set("aplicacao-area_m2", "1240");
  set("aplicacao-quantidade_t", "62");
};

describe("AplicacaoFormPanel — rascunho automático", () => {
  it("guarda com atraso o digitado, sem latitude e longitude", async () => {
    render(<AplicacaoFormPanel {...PROPS} />);
    fireEvent.change(campo("trecho-latitude"), { target: { value: "-23.5" } });
    await digitarRodovia("BR-999");
    const v = lerRascunho(CTX, "aplicacao", null)?.valores ?? {};
    expect(v).toMatchObject({ rodovia: "BR-999" });
    expect(Object.keys(v)).not.toContain("latitude");
    expect(Object.keys(v)).not.toContain("longitude");
  });

  it("formulário intacto não gera rascunho", async () => {
    render(<AplicacaoFormPanel {...PROPS} />);
    await esperar(900);
    expect(window.localStorage.length).toBe(0);
  });

  it("remonta com rascunho: avisa sem preencher; 'Continuar' preenche; 'Descartar' apaga", async () => {
    let r = render(<AplicacaoFormPanel {...PROPS} />);
    await digitarRodovia("BR-999");
    r.unmount();
    r = render(<AplicacaoFormPanel {...PROPS} />);
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(campo("trecho-rodovia").value).toBe("");
    fireEvent.click(screen.getByTestId("rascunho-continuar"));
    await waitFor(() => expect(campo("trecho-rodovia").value).toBe("BR-999"));
    r.unmount();
    r = render(<AplicacaoFormPanel {...PROPS} />);
    fireEvent.click(await screen.findByTestId("rascunho-descartar"));
    await waitFor(() => expect(lerRascunho(CTX, "aplicacao", null)).toBeNull());
    expect(campo("trecho-rodovia").value).toBe("");
  });

  it("envio com sucesso apaga o rascunho", async () => {
    render(<AplicacaoFormPanel {...PROPS} />);
    preencherValido();
    await esperar(800);
    expect(lerRascunho(CTX, "aplicacao", null)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Salvar aplicação/ }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    await waitFor(() => expect(lerRascunho(CTX, "aplicacao", null)).toBeNull());
  });

  it("rascunho de outro usuário não aparece", async () => {
    const r = render(<AplicacaoFormPanel {...PROPS} />);
    await digitarRodovia("BR-999");
    r.unmount();
    definirContextoRascunho({ ...CTX, userId: "u-beto" });
    render(<AplicacaoFormPanel {...PROPS} />);
    await esperar(50);
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
  });
});
