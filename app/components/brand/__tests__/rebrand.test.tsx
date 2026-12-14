import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

/**
 * Prova do "rebrand em um arquivo": trocando só os valores de `lib/brand.ts`, o wordmark, o endosso, o manifesto do
 * PWA e o rodapé do e-mail mudam juntos. (`public/offline.html` é HTML estático e fica coberto pelo guarda
 * `nome_produto_guard.test.ts`; quem faz fork edita também esse arquivo e regenera os ícones.)
 */
vi.mock("@/lib/brand", () => ({
  FABRICANTE: "acme.works",
  NOME_CURTO: "Zeta",
  NOME_SUFIXO: "Labs",
  NOME_PRODUTO: "Zeta.Labs",
  ENDOSSO_FABRICANTE: "Zeta.Labs by acme.works",
  SUBTITULO_PWA: "Gestão de Testes",
  DESCRICAO_PWA: "Descrição do produto Zeta.",
}));

import { BrandWordmark, ManufacturerEndorsement } from "../BrandMark";
import manifest from "@/app/manifest";
import { renderEmailShell } from "@/lib/notifications/email-shell";

describe("rebrand por lib/brand.ts", () => {
  it("wordmark completo e curto leem o nome do arquivo de marca", () => {
    const cheio = render(<BrandWordmark />).container;
    expect(cheio.textContent).toBe("Zeta.Labs");
    cheio.ownerDocument.body.innerHTML = "";
    const curto = render(<BrandWordmark short />).container;
    expect(curto.textContent).toBe("Z.L");
  });

  it("endosso do fabricante lê o domínio do arquivo de marca", () => {
    const { container } = render(<ManufacturerEndorsement />);
    expect(container.textContent).toBe("by acme.works");
    expect(container.textContent).not.toContain("vdc");
  });

  it("manifesto do PWA nasce da marca e mantém ícones e escopo", () => {
    const m = manifest();
    expect(m.name).toBe("Zeta.Labs — Gestão de Testes");
    expect(m.short_name).toBe("Zeta.Labs");
    expect(m.description).toContain("Descrição do produto Zeta.");
    expect(m.description).toContain("Zeta.Labs by acme.works");
    expect(m.icons?.map((i) => i.src)).toEqual([
      "/brand/icons/icon-192.png",
      "/brand/icons/icon-512.png",
      "/brand/icons/icon-maskable-512.png",
    ]);
    expect(m.start_url).toBe("/home");
  });

  it("rodapé do e-mail leva o endosso da marca", () => {
    const { html } = renderEmailShell({ preheader: "R", titulo: "X", paragrafos: ["Y"], motivo: "M" });
    expect(html).toContain("Zeta.Labs by acme.works");
    expect(html).not.toContain("vdc.studio");
  });
});
