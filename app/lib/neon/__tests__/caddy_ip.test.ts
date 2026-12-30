import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// `ipDoCliente` (tentativas.ts) lê `CF-Connecting-IP` primeiro: na produção atual ele vem do Cloudflare e é legítimo.
// No servidor próprio não há Cloudflare e o Caddy repassaria o que o cliente mandar, o que deixaria um atacante
// escolher o IP contado pelo limite por IP. Guarda estática: o Caddyfile tira esse cabeçalho antes de repassar ao app.
// A prova com o proxy de pé é o caso de navegador/curl do relatório.
const caddyfile = readFileSync(resolve(__dirname, "../../../../deploy/servidor-proprio/Caddyfile"), "utf8");

function blocoDoApp(texto: string): string {
  const inicio = texto.indexOf("{$APP_HOST} {");
  expect(inicio, "bloco {$APP_HOST} ausente").toBeGreaterThanOrEqual(0);
  const fim = texto.indexOf("\n}", inicio);
  return texto.slice(inicio, fim);
}

describe("Caddyfile do servidor próprio: IP do cliente", () => {
  it("remove CF-Connecting-IP do pedido que entra antes de repassar ao app", () => {
    const bloco = blocoDoApp(caddyfile);
    expect(bloco).toMatch(/header_up\s+-CF-Connecting-IP/i);
  });

  it("não repassa o cabeçalho a partir de outro bloco que chegue ao app", () => {
    // O único `reverse_proxy` que leva ao app é o do bloco {$APP_HOST}.
    const comApp = caddyfile.split("\n").filter((l) => /reverse_proxy\s+app:/.test(l));
    expect(comApp).toHaveLength(1);
  });
});
