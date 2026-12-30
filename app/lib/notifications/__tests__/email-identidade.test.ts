import { describe, it, expect, vi, afterEach } from "vitest";
import { NOME_PRODUTO, ENDOSSO_FABRICANTE } from "@/lib/brand";
import { APP_URL } from "@/lib/app-url";
import { renderEmailShell, assuntoEmail } from "../email-shell";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { MARCA_AZUL } from "@/lib/marca_desenho";

const INK = CHART_COLORS.forestInk;
const PARCHMENT = CHART_COLORS.parchment;

/**
 * Identidade visual dos e-mails: logomarca, tokens do DESIGN.md, HTML seguro para clientes de e-mail,
 * alternativa em texto puro e escape. Valores de cor vêm de DESIGN.md (tabela de cores).
 */

const BASE = {
  preheader: "Resumo curto que aparece na lista de e-mails.",
  titulo: "Título do aviso",
  paragrafos: ["Primeiro parágrafo.", "Segundo parágrafo."],
  motivo: "Você recebeu este aviso porque o teste pediu.",
};

const COM_BOTAO = {
  ...BASE,
  cta: { label: "Definir senha", href: `${APP_URL}/convite?token=abc` },
  depois: ["O link vale por 24 horas e só funciona uma vez.", "Se você não pediu isto, ignore este e-mail."],
};

function render(extra: Record<string, unknown> = {}) {
  return renderEmailShell({ ...COM_BOTAO, ...extra } as Parameters<typeof renderEmailShell>[0]);
}

describe("logomarca no cabeçalho", () => {
  it("usa o lockup por URL absoluta da instalação, com tamanho explícito e alt igual ao nome do produto", () => {
    const { html } = render();
    const imgs = html.match(/<img\b[^>]*>/g) ?? [];
    expect(imgs).toHaveLength(2); // logomarca e grafismo do pé
    const img = imgs[0];
    expect(img).toContain(`src="${APP_URL}/brand/pavicycle-studio-lockup.png"`);
    expect(img).toMatch(/\swidth="216"/);
    expect(img).toMatch(/\sheight="48"/);
    expect(img).toContain(`alt="${NOME_PRODUTO}"`);
  });

  it("com imagens bloqueadas o alt ainda parece a marca: fonte de marca, tinta Forest Ink, negrito", () => {
    const img = render().html.match(/<img\b[^>]*>/)![0];
    expect(img).toMatch(/font-family:[^;"]*Overpass/);
    expect(img).toContain(`color:${INK}`);
    expect(img).toMatch(/font-weight:\s*[5-7]00/);
  });

  it("não usa SVG, data: nem imagem de rastreio", () => {
    const { html } = render();
    expect(html).not.toMatch(/<svg|data:image|\.svg/i);
    expect(html.match(/<img\b/g)).toHaveLength(2);
  });

  it("a logomarca transparente fica sobre branco, sem caixa de outra cor", () => {
    const { html } = render();
    expect(html).toMatch(/<td[^>]*bgcolor="#ffffff"[^>]*>\s*<img/);
  });
});

describe("tokens do design system", () => {
  it("canvas parchment, cartão branco, texto Forest Ink, secundário lichen, borda fina", () => {
    const { html } = render();
    expect(html).toMatch(new RegExp(`<body[^>]*background(-color)?:${PARCHMENT}`));
    expect(html).toContain("#ffffff");
    expect(html).toContain(`color:${INK}`);
    expect(html).toContain(CHART_COLORS.lichen);
    expect(html).toContain(CHART_COLORS.dataBorder);
    expect([...new Set(html.match(/border-radius:[^;"]+/g))]).toEqual(["border-radius:4px", "border-radius:4px 4px 0 0"]);
  });

  it("botão no azul da placa com canto de 4px, bulletproof: bgcolor na célula e padding no <a>", () => {
    const { html } = render();
    expect(html).toMatch(new RegExp(`<td[^>]*bgcolor="${MARCA_AZUL}"[^>]*border-radius:4px`));
    const a = html.match(/<a\b[^>]*>/)![0];
    expect(a).toContain(`href="${APP_URL}/convite?token=abc"`);
    expect(a).toMatch(/padding:\d+px \d+px/);
    expect(a).toContain("color:#ffffff");
    expect(a).toContain("display:inline-block");
    expect(html).toContain(">Definir senha</a>");
  });

  it("o botão nunca usa o acento (ciano) nem âmbar como fundo", () => {
    const { html } = render();
    const celula = html.match(new RegExp(`<td[^>]*bgcolor="${MARCA_AZUL}"[^>]*>`))![0];
    expect(celula).not.toMatch(/22b8b5|0b6f6c|d7a84a/i);
  });

  it("pilhas de fonte começam pela família do design system e caem para fontes do sistema, sem arquivo de fonte", () => {
    const { html } = render({ dados: [{ rotulo: "Código", valor: "NC-2026-0007" }] });
    expect(html).toMatch(/font-family:[^;"]*Overpass[^;"]*Helvetica[^;"]*sans-serif/);
    expect(html).not.toMatch(/monospace/); // uma família só; número alinha por algarismo de largura fixa
    expect(html).not.toMatch(/@font-face|@import|fonts\.googleapis|\.woff|\.ttf/i);
  });

  it("valores técnicos saem em peso 600, com algarismo de largura fixa", () => {
    const { html } = render({ dados: [{ rotulo: "Número", valor: "NC-2026-0007" }] });
    expect(html).toMatch(/<td[^>]*font-weight:600;font-variant-numeric:tabular-nums[^"]*"[^>]*>NC-2026-0007<\/td>/);
    expect(html).toContain("Número");
  });

  it("status leva a amostra das telas e a palavra na cor dele, sem etiqueta em volta, depois do título", () => {
    const bloq = render({ status: { tom: "bloqueado", texto: "Acesso bloqueado" } }).html;
    expect(bloq).toContain("Acesso bloqueado");
    expect(bloq).toContain(CHART_COLORS.blockDark);
    expect(bloq).toMatch(new RegExp(`<img src="${APP_URL}/brand/situacao/reprovado\\.png" width="12" height="12" alt=""`));
    expect(bloq.indexOf("</h1>")).toBeLessThan(bloq.indexOf("Acesso bloqueado"));
    expect(bloq).not.toMatch(/[▲✓✕●]/);
    const ok = render({ status: { tom: "ok", texto: "Acesso restaurado" } }).html;
    expect(ok).toContain(CHART_COLORS.okText);
    expect(ok).toContain("/brand/situacao/provado.png");
    const atencao = render({ status: { tom: "atencao", texto: "Pendência" } }).html;
    expect(atencao).toContain("/brand/situacao/andamento.png");
    expect(atencao).toMatch(new RegExp(`color:${CHART_COLORS.warnText}">Pendência`));
    expect(render({ status: { tom: "neutro", texto: "x" } }).html).toContain("/brand/situacao/previsto.png");
  });

  it("contraste de texto mínimo 4,5:1 nos pares usados", () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const razao = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    const corDoSelo = (tom: "atencao" | "neutro") =>
      render({ status: { tom, texto: "x" } }).html.match(/color:(#[0-9a-f]{6})">x<\/td>/i)![1];
    const pares: [string, string][] = [
      [INK, "#ffffff"],
      [CHART_COLORS.lichen, "#ffffff"],
      ["#ffffff", MARCA_AZUL],
      [INK, PARCHMENT],
      [CHART_COLORS.blockDark, "#ffffff"],
      [CHART_COLORS.okText, "#ffffff"],
      [corDoSelo("atencao"), "#ffffff"],
      [corDoSelo("neutro"), "#ffffff"],
    ];
    for (const [a, b] of pares) expect(razao(a, b), `${a} sobre ${b}`).toBeGreaterThanOrEqual(4.5);
    const { html } = render({ status: { tom: "ok", texto: "x" } });
    // texto fraco (mist) não é usado como cor de texto
    expect(html).not.toContain(`;color:${CHART_COLORS.mist}`);
    expect(html).not.toContain(`"color:${CHART_COLORS.mist}`);
  });
});

describe("citação", () => {
  it("fica em bloco de concreto, sem faixa colorida na lateral", () => {
    const { html } = render({ citacao: "Texto citado" });
    expect(html).toMatch(new RegExp(`<td bgcolor="${PARCHMENT}"[^>]*>Texto citado</td>`));
    expect(html).not.toContain("border-left");
  });
});

describe("HTML seguro para clientes de e-mail", () => {
  it("documento em pt-BR, com charset, viewport e esquema de cor claro declarado", () => {
    const { html } = render();
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('<html lang="pt-BR"');
    expect(html).toContain('<meta charset="utf-8"');
    expect(html).toContain('name="viewport"');
    expect(html).toContain('name="color-scheme" content="light"');
    expect(html).toContain('name="supported-color-schemes" content="light"');
    expect(html).toContain("color-scheme:light");
    expect(html).toContain("<title>Título do aviso</title>");
  });

  it("layout em tabelas com role=presentation, largura máxima de 600px e fluido", () => {
    const { html } = render();
    const tabelas = html.match(/<table\b[^>]*>/g) ?? [];
    expect(tabelas.length).toBeGreaterThan(2);
    for (const t of tabelas) expect(t).toContain('role="presentation"');
    expect(html).toMatch(/<table[^>]*width="600"[^>]*max-width:600px/);
    expect(html).toMatch(/<table[^>]*width="600"[^>]*width:100%/);
  });

  it("sem script, CSS externo, flex, grid, var() nem url()", () => {
    const { html } = render();
    expect(html).not.toMatch(/<script|<link|<style|<iframe|<form|<video|<object/i);
    expect(html).not.toMatch(/display:\s*(flex|grid)|var\(--|url\(/i);
  });

  it("todo src/href aponta para a própria instalação; sem http cru fora do endereço da instalação", () => {
    const { html } = render();
    const alvos = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    expect(alvos.length).toBeGreaterThanOrEqual(2);
    for (const alvo of alvos) expect(alvo.startsWith(APP_URL), alvo).toBe(true);
    for (const m of html.matchAll(/http:\/\/[^\s"<]+/g)) expect(m[0].startsWith(APP_URL), m[0]).toBe(true);
  });

  it("pré-cabeçalho escondido, repetindo o resumo, vem logo no começo do corpo", () => {
    const { html } = render();
    const corpo = html.slice(html.indexOf("<body"));
    const pre = corpo.match(/<div[^>]*display:none[^>]*>([\s\S]*?)<\/div>/);
    expect(pre).not.toBeNull();
    expect(pre![0]).toContain("max-height:0");
    expect(pre![0]).toContain("mso-hide:all");
    expect(pre![1]).toContain(BASE.preheader);
    expect(corpo.indexOf(pre![0])).toBeLessThan(corpo.indexOf("<img"));
  });

  it("o endereço do botão aparece uma vez em texto e uma vez no <a>", () => {
    const { html } = render();
    expect(html.split(COM_BOTAO.cta.href).length - 1).toBe(2);
    expect(html.match(/<a\b/g)).toHaveLength(1);
  });

  it("sem botão não há <a>", () => {
    expect(renderEmailShell(BASE).html).not.toMatch(/<a\b/);
  });
});

describe("escape", () => {
  const ATAQUE = `<script>alert("x")</script>'"&`;

  it("nome, título, parágrafos, dados, status, citação, cliente e motivo saem como texto", () => {
    const { html, text } = renderEmailShell({
      preheader: ATAQUE,
      titulo: ATAQUE,
      nome: ATAQUE,
      paragrafos: [`**${ATAQUE}** e ${ATAQUE}`],
      dados: [{ rotulo: ATAQUE, valor: ATAQUE }],
      status: { tom: "bloqueado", texto: ATAQUE },
      citacao: ATAQUE,
      cta: { label: ATAQUE, href: `${APP_URL}/x?a="><script>` },
      depois: [ATAQUE],
      cliente: ATAQUE,
      motivo: ATAQUE,
    });
    expect(html).not.toContain("<script");
    expect(html).not.toContain('"><script');
    expect(html).toContain("&lt;script&gt;");
    // o texto puro não é HTML: leva o valor como veio
    expect(text).toContain(ATAQUE);
  });

  it("**negrito** vira <strong> e não deixa marcador no texto puro", () => {
    const { html, text } = renderEmailShell({ ...BASE, paragrafos: ["**Cliente Teste** convidou você."] });
    expect(html).toContain("<strong>Cliente Teste</strong> convidou você.");
    expect(text).toContain("Cliente Teste convidou você.");
    expect(text).not.toContain("**");
  });
});

describe("assunto", () => {
  it("tira quebra de linha e controle, junta espaços e limita o tamanho", () => {
    expect(assuntoEmail("Linha 1\r\nBcc: x@y.z\t  fim")).toBe("Linha 1 Bcc: x@y.z fim");
    expect(assuntoEmail("a".repeat(300)).length).toBeLessThanOrEqual(120);
    expect(assuntoEmail("a".repeat(300)).endsWith("…")).toBe(true);
  });
});

describe("rodapé", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("traz motivo, cliente (se houver) e a assinatura do produto", () => {
    const { html, text } = render({ cliente: "Cliente Teste" });
    const rodape = html.slice(html.lastIndexOf("<!--rodape-->"));
    expect(rodape).toContain(BASE.motivo);
    expect(rodape).toContain("Cliente Teste");
    expect(rodape).toContain(ENDOSSO_FABRICANTE);
    expect(text).toContain(ENDOSSO_FABRICANTE);
    expect(text).toContain("Cliente: Cliente Teste");
  });

  it("fecha com o grafismo da marca: enfeite sem alt, depois de todo o texto, também com a marca do cliente", () => {
    const marca = { nome: "Cliente Teste", cor: "#123456", logo: null };
    for (const html of [render().html, render({ marca }).html]) {
      const ultima = html.match(/<img\b[^>]*>/g)!.at(-1)!;
      expect(ultima).toContain(`src="${APP_URL}/brand/grafismo-email.png"`);
      expect(ultima).toContain('alt=""');
      expect(html.lastIndexOf("</p>")).toBeLessThan(html.indexOf(ultima));
    }
  });

  it("sem cliente, não imprime a linha de cliente", () => {
    expect(render().html).not.toContain("Cliente:");
  });

  it("sem EMAIL_RESPONDER_PARA o rodapé diz que o endereço não recebe respostas", () => {
    vi.stubEnv("EMAIL_RESPONDER_PARA", "");
    const { html, text } = render();
    expect(html).toContain("Não responda a este e-mail");
    expect(text).toContain("Não responda a este e-mail");
  });

  it("com EMAIL_RESPONDER_PARA válido o rodapé diz que a resposta chega à equipe, sem repetir o endereço", () => {
    vi.stubEnv("EMAIL_RESPONDER_PARA", "contato@exemplo.com.br");
    const { html } = render();
    expect(html).toContain("Para falar com a equipe, responda a este e-mail");
    expect(html).not.toContain("contato@exemplo.com.br");
  });

  it("EMAIL_RESPONDER_PARA inválido cai no texto de não responder", () => {
    vi.stubEnv("EMAIL_RESPONDER_PARA", "isto-nao-e-email");
    expect(render().html).toContain("Não responda a este e-mail");
  });

  it("sem rastreio: nenhum pixel, nenhum link de redirecionamento", () => {
    const { html } = render();
    // O nome do produto tem "Track"; o que não pode haver é endereço de rastreio.
    expect(html.replaceAll(NOME_PRODUTO, "")).not.toMatch(/utm_|track|pixel|\/r\/|click\./i);
  });
});

describe("alternativa em texto puro", () => {
  it("leva os mesmos fatos: saudação, parágrafos, dados, botão com o endereço por extenso, prazo e rodapé", () => {
    const { text } = render({
      nome: "Ana Souza",
      dados: [{ rotulo: "Número", valor: "NC-2026-0007" }],
      status: { tom: "atencao", texto: "Pendência de conferência" },
      citacao: "Texto citado",
    });
    expect(text).not.toMatch(/<[a-z!/][^>]*>/i);
    expect(text).toContain(NOME_PRODUTO);
    expect(text).toContain("Olá, Ana Souza.");
    expect(text).toContain("Título do aviso");
    expect(text).toContain("Primeiro parágrafo.");
    expect(text).toContain("Número: NC-2026-0007");
    expect(text).toContain("Pendência de conferência");
    expect(text).toContain("> Texto citado");
    expect(text).toContain(`Definir senha: ${COM_BOTAO.cta.href}`);
    expect(text).toContain("O link vale por 24 horas e só funciona uma vez.");
    expect(text).toContain("Se você não pediu isto, ignore este e-mail.");
    expect(text).toContain(BASE.motivo);
    expect(text).not.toContain(BASE.preheader);
  });

  it("saudação no HTML também usa o nome", () => {
    expect(render({ nome: "Ana Souza" }).html).toContain("Olá, Ana Souza.");
  });
});
