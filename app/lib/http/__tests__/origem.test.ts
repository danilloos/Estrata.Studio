// T-224 F3 (C-26) — POST de /api/** só vale vindo do próprio site.
import { describe, expect, it } from "vitest";
import { origemPermitida, recusarOrigemInvalida } from "../origem";

const URL_API = "https://app.exemplo.com.br/api/sync";
const req = (headers: Record<string, string>, url = URL_API) =>
  new Request(url, { method: "POST", headers });

describe("origemPermitida", () => {
  it("aceita Origin do mesmo host", () => {
    expect(origemPermitida(req({ origin: "https://app.exemplo.com.br" }))).toBe(true);
  });

  it("recusa Origin de outro site", () => {
    expect(origemPermitida(req({ origin: "https://evil.example" }))).toBe(false);
  });

  it("recusa Origin 'null' (página sandbox / arquivo local)", () => {
    expect(origemPermitida(req({ origin: "null" }))).toBe(false);
  });

  it("recusa Origin ilegível", () => {
    expect(origemPermitida(req({ origin: "não é url" }))).toBe(false);
  });

  it("recusa host que só contém o nosso como prefixo", () => {
    expect(origemPermitida(req({ origin: "https://app.exemplo.com.br.evil.example" }))).toBe(false);
  });

  it("atrás do proxy, compara com x-forwarded-host (primeiro valor)", () => {
    const r = req(
      { origin: "https://app-exemplo.onrender.com", "x-forwarded-host": "app-exemplo.onrender.com, interno" },
      "http://localhost:10000/api/sync"
    );
    expect(origemPermitida(r)).toBe(true);
  });

  // Transição de endereço: o mesmo serviço atende o host novo e os dois antigos.
  // A regra compara o host do Origin com o host por onde a requisição chegou,
  // então vale para qualquer um dos três, e site de fora segue recusado.
  it.each(["estrata.exemplo.com.br", "app.exemplo.com.br", "app-exemplo.onrender.com"])(
    "chegando por %s: aceita o Origin do mesmo host e recusa site de fora",
    (host) => {
      const url = "http://localhost:10000/api/sync";
      expect(origemPermitida(req({ origin: `https://${host}`, "x-forwarded-host": host }, url))).toBe(true);
      expect(origemPermitida(req({ origin: "https://evil.example", "x-forwarded-host": host }, url))).toBe(false);
    }
  );

  it("Origin de um host nosso não vale quando a requisição chegou por outro host", () => {
    const r = req(
      { origin: "https://app-exemplo.onrender.com", "x-forwarded-host": "estrata.exemplo.com.br" },
      "http://localhost:10000/api/sync"
    );
    expect(origemPermitida(r)).toBe(false);
  });

  it("sem Origin, Sec-Fetch-Site cross-site é recusado", () => {
    expect(origemPermitida(req({ "sec-fetch-site": "cross-site" }))).toBe(false);
  });

  it("sem Origin, Sec-Fetch-Site same-origin passa", () => {
    expect(origemPermitida(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
  });

  it("sem Origin e sem Sec-Fetch-Site (cliente que não é navegador) passa", () => {
    expect(origemPermitida(req({}))).toBe(true);
  });

  it("Origin cruzado vence Sec-Fetch-Site same-origin forjado", () => {
    expect(origemPermitida(req({ origin: "https://evil.example", "sec-fetch-site": "same-origin" }))).toBe(false);
  });
});

describe("recusarOrigemInvalida", () => {
  it("devolve null quando a origem é válida", () => {
    expect(recusarOrigemInvalida(req({ origin: "https://app.exemplo.com.br" }))).toBeNull();
  });

  it("devolve 403 sem revelar o motivo", async () => {
    const res = recusarOrigemInvalida(req({ origin: "https://evil.example" }));
    expect(res?.status).toBe(403);
    expect(JSON.stringify(await res!.json())).not.toMatch(/origin|evil/i);
  });
});
