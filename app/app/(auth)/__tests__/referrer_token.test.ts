import { describe, it, expect } from "vitest";
import { metadata as convite } from "../convite/page";
import { metadata as nova } from "../recuperar-senha/nova/page";
import { metadata as restaurar } from "../restaurar-conta/nova/page";
import { metadata as pedido } from "../recuperar-senha/page";

// Reforço do cabeçalho de next.config.mjs: as páginas que recebem um token no endereço dizem também no HTML
// (<meta name="referrer">) que o navegador não manda Referer.
describe("páginas com token no endereço", () => {
  it.each([
    ["/convite", convite],
    ["/recuperar-senha/nova", nova],
    ["/restaurar-conta/nova", restaurar],
  ])("%s pede referrer no-referrer", (_caminho, metadata) => {
    expect((metadata as { referrer?: string }).referrer).toBe("no-referrer");
  });

  it("a tela que só pede o link (sem token) não muda a política", () => {
    expect((pedido as { referrer?: string }).referrer).toBeUndefined();
  });
});
