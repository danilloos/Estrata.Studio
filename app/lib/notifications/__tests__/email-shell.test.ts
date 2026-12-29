import { describe, it, expect, vi, afterEach } from "vitest";
import { renderEmailShell as renderizar } from "../email-shell";

// A moldura passou a devolver { html, text } e a exigir pré-cabeçalho e motivo (identidade dos e-mails).
// Estes testes antigos seguem valendo; só mudou a forma da chamada (`.html` e os dois campos novos).
const OBRIGATORIOS = { preheader: "Resumo.", motivo: "Motivo do aviso." };
const renderEmailShell = (p: Omit<Parameters<typeof renderizar>[0], "preheader" | "motivo">) =>
  renderizar({ ...OBRIGATORIOS, ...p }).html;

describe("renderEmailShell", () => {
  it("inclui título, parágrafos e o endosso padrão", () => {
    const html = renderEmailShell({
      titulo: "Título X",
      paragrafos: ["Parágrafo um.", "Parágrafo dois."],
    });
    expect(html).toContain("Título X");
    expect(html).toContain("Parágrafo um.");
    expect(html).toContain("Parágrafo dois.");
    expect(html).toContain("PaviTrack.Studio by vdc.studio");
  });

  it("sem cta não renderiza link de botão", () => {
    const html = renderEmailShell({ titulo: "X", paragrafos: ["Y"] });
    expect(html).not.toContain('<a href="');
  });

  it("com cta renderiza o link e o label", () => {
    const html = renderEmailShell({
      titulo: "X",
      paragrafos: ["Y"],
      cta: { label: "Acessar", href: "https://app-exemplo.onrender.com/login" },
    });
    expect(html).toContain('href="https://app-exemplo.onrender.com/login"');
    expect(html).toContain("Acessar");
  });

  // Mudança de propósito: o rodapé não é mais substituível. A assinatura do produto é fixa, e o que muda por
  // e-mail é o motivo (por que a pessoa recebeu) e o cliente.
  it("o motivo entra no rodapé e a assinatura do produto fica sempre", () => {
    const html = renderizar({ ...OBRIGATORIOS, titulo: "X", paragrafos: ["Y"], motivo: "Rodapé customizado" }).html;
    expect(html).toContain("Rodapé customizado");
    expect(html).toContain("PaviTrack.Studio by vdc.studio");
  });

  it("não usa CSS var — só hex literal (clientes de e-mail não suportam var())", () => {
    const html = renderEmailShell({ titulo: "X", paragrafos: ["Y"] });
    expect(html).not.toMatch(/var\(--/);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("cabeçalho traz a logomarca por URL https absoluta (endereço da instalação), com alt e largura fixa", async () => {
    // O endereço vem de NEXT_PUBLIC_APP_URL no import; em dev/teste o padrão é http://localhost:3000.
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.exemplo.com.br");
    vi.resetModules();
    const { renderEmailShell: renderNovo } = await import("../email-shell");
    const { html } = renderNovo({ ...OBRIGATORIOS, titulo: "X", paragrafos: ["Y"] });
    const img = html.match(/<img [^>]*>/)?.[0] ?? "";
    expect(img).toMatch(/src="https:\/\/[^"]+\/brand\/pavicycle-studio-lockup\.png"/);
    expect(img).toContain('alt="PaviTrack.Studio"');
    expect(img).toMatch(/width="\d+"/);
    expect(html).not.toContain("data:image");
  });

  // B-17: href sem escape deixa aspas fecharem o atributo e injetar HTML.
  it("escapa o href do botão", () => {
    const href = 'https://x.test/a?b=1&c="><script>alert(1)</script>';
    const html = renderEmailShell({ titulo: "X", paragrafos: ["Y"], cta: { label: "Ir", href } });
    expect(html).not.toContain('<script>');
    expect(html).toContain('href="https://x.test/a?b=1&amp;c=&quot;&gt;&lt;script&gt;');
  });

  it("com cta repete o endereço em texto, para quem não consegue usar o botão", () => {
    const href = "https://app-exemplo.onrender.com/convite?token=abc";
    const html = renderEmailShell({ titulo: "X", paragrafos: ["Y"], cta: { label: "Ir", href } });
    expect(html.split(href).length - 1).toBe(2);
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  it("endosso do fabricante: vdc.studio em minúsculas, sem caixa-alta forçada (marca 2026-11-14)", () => {
    const html = renderEmailShell({ titulo: "X", paragrafos: ["Y"] });
    expect(html).not.toMatch(/VDC Engenharia/i);
    const rodape = html.slice(html.lastIndexOf("<p "));
    expect(rodape).toContain("vdc.studio");
    expect(rodape).not.toContain("uppercase");
  });
});
