import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Recusa do Resend sem motivo no registro (produção: dois 403 com só `status` e `subject`). O registro passa a dizer o
 * MOTIVO por listas FECHADAS, nunca o corpo da resposta nem o endereço do destinatário. O pedido leva `User-Agent` fixo.
 * `fetch` sempre simulado: nenhum e-mail de verdade, nenhum serviço externo.
 */
const loggerMock = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: loggerMock }));
vi.mock("../smtp", async (orig) => ({ ...(await orig<typeof import("../smtp")>()), enviarPorSmtp: vi.fn() }));

import { sendSystemEmail } from "../enviar";
import { NOME_PRODUTO } from "@/lib/brand";

const PESSOA = "pessoa.secreta@cliente.example";
const EMAIL = { to: PESSOA, subject: "Assunto de teste", html: "<p>Y</p>" };
const todosOsLogs = () => JSON.stringify([...loggerMock.warn.mock.calls, ...loggerMock.error.mock.calls]);
const registroDaRecusa = () => {
  const c = loggerMock.error.mock.calls.find((x) => String(x[1]).includes("Resend recusou"));
  expect(c, "faltou o registro 'Resend recusou o envio'").toBeDefined();
  return c![0] as Record<string, unknown>;
};

let fetchMock: ReturnType<typeof vi.fn>;
const cabecalhos = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });
function recusa(status: number, corpo: string, headers: Record<string, string> = {}) {
  fetchMock.mockResolvedValue({ ok: false, status, text: async () => corpo, headers: cabecalhos(headers) });
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("RESEND_API_KEY", "re_teste_123");
  vi.stubEnv("SMTP_HOST", "");
  vi.stubEnv("EMAIL_REMETENTE", "nao-responda@exemplo.com.br");
  vi.stubEnv("EMAIL_MOTOR", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Resend recusa com o JSON de erro do Resend", () => {
  const casos: [string, string, string, string][] = [
    ["domínio não verificado", "validation_error", "The exemplo.com domain is not verified. Please, add and verify your domain.", "dominio_nao_verificado"],
    ["chave inválida", "validation_error", "API key is invalid", "chave_invalida"],
    ["chave restrita", "restricted_api_key", "This API key is restricted to only send emails from another domain", "chave_restrita"],
    ["modo de teste", "validation_error", `You can only send testing emails to your own email address (${PESSOA}).`, "so_envia_ao_proprio_email_em_teste"],
  ];
  for (const [nome, name, message, motivo] of casos) {
    it(`${nome}: registra code e motivo da lista fechada, sem a mensagem nem o endereço`, async () => {
      recusa(403, JSON.stringify({ statusCode: 403, name, message }));
      expect(await sendSystemEmail(EMAIL)).toBe(false);
      const r = registroDaRecusa();
      expect(r).toMatchObject({ status: 403, code: name, motivo, subject: "Assunto de teste" });
      expect(r).not.toHaveProperty("corpo");
      expect(todosOsLogs()).not.toContain(PESSOA);
      expect(todosOsLogs()).not.toContain(message);
    });
  }

  it("JSON com mensagem fora da lista: só o code, sem motivo", async () => {
    recusa(422, JSON.stringify({ statusCode: 422, name: "validation_error", message: `Algo estranho com ${PESSOA}` }));
    await sendSystemEmail(EMAIL);
    const r = registroDaRecusa();
    expect(r).toMatchObject({ status: 422, code: "validation_error" });
    expect(r).not.toHaveProperty("motivo");
    expect(todosOsLogs()).not.toContain(PESSOA);
  });
});

describe("recusa em JSON que não é o do Resend (sem `name`)", () => {
  it("JSON da borda: registra código e nome do erro, os campos, quem respondeu e o indício; nunca o texto", async () => {
    recusa(
      403,
      JSON.stringify({ title: "Error 1010: Access denied", detail: `Bloqueado para ${PESSOA}`, error_code: 1010, error_name: "browser_signature_banned" }),
      { "content-type": "application/json", server: "cloudflare", "cf-ray": "8abc123def-GRU" },
    );
    await sendSystemEmail(EMAIL);
    expect(registroDaRecusa()).toMatchObject({
      status: 403,
      corpo: "json_sem_nome",
      campos: "title,detail,error_code,error_name",
      error_code: "1010",
      error_name: "browser_signature_banned",
      content_type: "application/json",
      server: "cloudflare",
      cf_ray: "8abc123def-GRU",
      indicio: "bloqueio_de_borda",
    });
    expect(todosOsLogs()).not.toContain(PESSOA);
    expect(todosOsLogs()).not.toContain("Access denied");
  });

  it("só `message` desconhecida: diz que veio sem nome, sem a mensagem", async () => {
    recusa(403, JSON.stringify({ message: `Recusado para ${PESSOA}` }));
    await sendSystemEmail(EMAIL);
    const r = registroDaRecusa();
    expect(r).toMatchObject({ corpo: "json_sem_nome", campos: "message" });
    expect(r).not.toHaveProperty("indicio");
    expect(todosOsLogs()).not.toContain(PESSOA);
    expect(todosOsLogs()).not.toContain("Recusado");
  });

  it("campo ou valor fora do formato de identificador não entra no registro", async () => {
    recusa(403, JSON.stringify({ [PESSOA]: 1, error_code: PESSOA, error_name: `erro de ${PESSOA}` }));
    await sendSystemEmail(EMAIL);
    const r = registroDaRecusa();
    expect(r).toMatchObject({ corpo: "json_sem_nome", campos: "error_code,error_name" });
    expect(r).not.toHaveProperty("error_code");
    expect(r).not.toHaveProperty("error_name");
    expect(todosOsLogs()).not.toContain(PESSOA);
  });
});

describe("Resend recusa SEM ser o JSON do Resend", () => {
  it("bloqueio de borda (error code: 1010): registra corpo, content-type, server, cf-ray, cf-mitigated e o indício; nunca o corpo", async () => {
    recusa(403, `error code: 1010 para ${PESSOA}`, {
      "content-type": "text/plain; charset=UTF-8",
      server: "cloudflare",
      "cf-ray": "8abc123def-GRU",
      "cf-mitigated": "challenge",
    });
    await sendSystemEmail(EMAIL);
    const r = registroDaRecusa();
    expect(r).toMatchObject({
      status: 403,
      corpo: "nao_json",
      content_type: "text/plain; charset=UTF-8",
      server: "cloudflare",
      cf_ray: "8abc123def-GRU",
      cf_mitigated: "challenge",
      indicio: "bloqueio_de_borda",
    });
    expect(r).not.toHaveProperty("code");
    expect(todosOsLogs()).not.toContain(PESSOA);
    expect(todosOsLogs()).not.toContain("error code: 1010");
  });

  for (const corpo of ["<html><title>Just a moment...</title></html>", "Access denied", "error code: 1010"]) {
    it(`indício de borda para "${corpo.slice(0, 22)}"`, async () => {
      recusa(403, corpo, { "content-type": "text/html" });
      await sendSystemEmail(EMAIL);
      expect(registroDaRecusa()).toMatchObject({ indicio: "bloqueio_de_borda" });
    });
  }

  it("página HTML qualquer: indício pagina_html", async () => {
    recusa(502, "<html><body>Bad gateway</body></html>", { "content-type": "text/html" });
    await sendSystemEmail(EMAIL);
    expect(registroDaRecusa()).toMatchObject({ status: 502, corpo: "nao_json", indicio: "pagina_html" });
  });

  it("texto sem indício e sem cabeçalhos: só corpo=nao_json (campos ausentes não aparecem)", async () => {
    recusa(500, `falhou para ${PESSOA}`);
    await sendSystemEmail(EMAIL);
    const r = registroDaRecusa();
    expect(r).toMatchObject({ status: 500, corpo: "nao_json" });
    for (const k of ["indicio", "server", "cf_ray", "cf_mitigated", "content_type", "code"]) expect(r).not.toHaveProperty(k);
    expect(todosOsLogs()).not.toContain(PESSOA);
  });

  it("JSON que não é objeto (número) conta como não JSON", async () => {
    recusa(403, "123");
    await sendSystemEmail(EMAIL);
    expect(registroDaRecusa()).toMatchObject({ corpo: "nao_json" });
  });

  it("cabeçalho de resposta com quebra de linha ou muito longo é cortado (não vira registro enorme)", async () => {
    recusa(403, "x", { server: "a".repeat(500) });
    await sendSystemEmail(EMAIL);
    expect(String(registroDaRecusa().server).length).toBeLessThanOrEqual(100);
  });
});

describe("pedido ao Resend", () => {
  it("leva User-Agent explícito e estável (nome do produto), além dos cabeçalhos de sempre", async () => {
    fetchMock.mockResolvedValue({ ok: true });
    await sendSystemEmail(EMAIL);
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(NOME_PRODUTO);
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Authorization).toBe("Bearer re_teste_123");
  });

  it("o User-Agent não leva dado da instalação (sem endereço, sem chave)", async () => {
    fetchMock.mockResolvedValue({ ok: true });
    await sendSystemEmail(EMAIL);
    const ua = (fetchMock.mock.calls[0][1].headers as Record<string, string>)["User-Agent"];
    expect(ua).not.toMatch(/@|re_teste|http/i);
  });
});
