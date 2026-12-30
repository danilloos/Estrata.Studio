// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { PedidoMedida, RespostaMedida } from "../medir.worker";

// Tudo inventado e pequeno.
const VALIDO =
  '<?xml version="1.0"?><LandXML version="1.2"><Surfaces><Surface name="S"><Definition surfType="TIN"><Pnts>' +
  '<P id="1">8000000.5 500000.25 100</P><P id="2">8000050 500050 110.5</P><P id="3">8000150 500050 90</P>' +
  '</Pnts><Faces><F>1 2 3</F></Faces></Definition></Surface></Surfaces></LandXML>';

type Contexto = { onmessage: ((e: { data: PedidoMedida }) => Promise<void>) | null; postMessage: (m: RespostaMedida) => void };

let mensagens: RespostaMedida[];

beforeEach(async () => {
  mensagens = [];
  vi.resetModules();
  vi.stubGlobal("self", { onmessage: null, postMessage: (m: RespostaMedida) => mensagens.push(m) });
  await import("../medir.worker");
});
afterEach(() => vi.unstubAllGlobals());

const pedido = (arquivo: unknown): { data: PedidoMedida } => ({
  data: { tipo: "medir", arquivo: arquivo as File, tetoArquivo: 5_000_000, restanteCliente: 150_000_000 },
});

describe("medir.worker (handler real)", () => {
  it("arquivo cujo stream() lança: sempre posta `fim` com recusa `ilegivel`", async () => {
    const ctx = globalThis.self as unknown as Contexto;
    const quebrado = {
      name: "x.xml",
      size: 10,
      stream: () => {
        throw new Error("sem leitura");
      },
    };
    await ctx.onmessage?.(pedido(quebrado));
    const fim = mensagens.find((m) => m.tipo === "fim");
    expect(fim).toBeDefined();
    expect(fim).toMatchObject({ tipo: "fim", resultado: { ok: false, motivo: "ilegivel" } });
  });

  it("arquivo válido pequeno: posta `fim` ok", async () => {
    const ctx = globalThis.self as unknown as Contexto;
    const bytes = new TextEncoder().encode(VALIDO);
    const arquivo = { name: "x.xml", size: bytes.length, stream: () => new Blob([bytes]).stream() };
    await ctx.onmessage?.(pedido(arquivo));
    const fim = mensagens.find((m) => m.tipo === "fim");
    expect(fim).toMatchObject({ tipo: "fim", resultado: { ok: true } });
  });
});
