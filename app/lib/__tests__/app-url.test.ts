import { afterEach, describe, expect, it, vi } from "vitest";
import { codigoDaLeitura } from "@/lib/domain/carga/descarga";
import { urlTicketCarga } from "@/lib/domain/carga/ticket";
import { parseEquipamentoIdentifier } from "@/lib/equipamento/identifier";

const NOVO = "http://localhost:3000"; // padrão neutro de desenvolvimento e teste
const NOVO_PRODUTO = "https://app.exemplo.com.br";
const ANTIGO_PROPRIO = "https://app.exemplo.com.br";
const ANTIGO_HOSPEDAGEM = "https://app-exemplo.onrender.com";

async function carregar() {
  vi.resetModules();
  return await import("../app-url");
}

async function carregarAppUrl() {
  return (await carregar()).APP_URL;
}

describe("APP_URL (T-174) — origem usada para GERAR links e QR", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sem NEXT_PUBLIC_APP_URL (dev/teste) usa o padrão neutro local, nunca um endereço de empresa", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);

    expect(await carregarAppUrl()).toBe(NOVO);
  });

  it("ARG de build sem valor (string vazia) também cai no padrão neutro local", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    expect(await carregarAppUrl()).toBe(NOVO);
  });

  it("usa NEXT_PUBLIC_APP_URL quando definida", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.exemplo.com.br");

    expect(await carregarAppUrl()).toBe("https://app.exemplo.com.br");
  });

  it("em produção sem NEXT_PUBLIC_APP_URL: erro claro no ponto de uso, sem derrubar o import (build)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    const { APP_URL, urlDaAplicacao } = await carregar();
    expect(APP_URL).toBe("");
    expect(() => urlDaAplicacao()).toThrow(/NEXT_PUBLIC_APP_URL.*(ARG|build)/s);
  });

  it("em produção com NEXT_PUBLIC_APP_URL: urlDaAplicacao devolve o valor", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", NOVO_PRODUTO);
    expect((await carregar()).urlDaAplicacao()).toBe(NOVO_PRODUTO);
  });

  it("QR gerado agora carrega o host configurado, nunca um dos antigos", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
    const { APP_URL } = await carregar();

    const ticket = urlTicketCarga(APP_URL, "K7M2-Q9T6", "BR-116", 412.3);
    const equipamento = `${APP_URL}/equipamentos/0b6f1c2e-1111-4222-8333-444455556666`;

    expect(ticket.startsWith(`${NOVO}/c/K7M2-Q9T6`)).toBe(true);
    expect(equipamento.startsWith(NOVO)).toBe(true);
    expect(ticket).not.toContain("pavicycle");
    expect(equipamento).not.toContain("pavicycle");
  });
});

describe("QR já impresso (host antigo) continua lido pelos leitores do app", () => {
  it("ticket de carga com host antigo e com host novo dão o mesmo código", () => {
    for (const base of [NOVO, ANTIGO_PROPRIO, ANTIGO_HOSPEDAGEM]) {
      expect(codigoDaLeitura(`${base}/c/K7M2-Q9T6?destino=BR-116-km-412.300`)).toEqual({ ok: true, codigo: "K7M2-Q9T6" });
    }
  });

  it("etiqueta de equipamento com host antigo e com host novo dão o mesmo id", () => {
    const id = "0b6f1c2e-1111-4222-8333-444455556666";
    for (const base of [NOVO, ANTIGO_PROPRIO, ANTIGO_HOSPEDAGEM]) {
      expect(parseEquipamentoIdentifier(`${base}/equipamentos/${id}`)).toEqual({ id });
    }
  });
});
