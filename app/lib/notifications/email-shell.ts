import "server-only";
import { APP_URL } from "@/lib/app-url";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
import { paletaDoAcento } from "@/lib/theme/acento";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { z } from "@/lib/zod";
import type { MarcaEmail } from "./marca";

/**
 * Moldura HTML compartilhada de TODOS os e-mails do sistema (DESIGN.md: parchment, cartão branco, Forest Ink,
 * botão pílula, lichen, borda fina, raios 14 e 29 px, mono para dado técnico).
 *
 * Hex literal, não CSS var: clientes de e-mail têm suporte inconsistente a `var()` (mesma restrição de
 * `lib/theme/chart-colors.ts`). Layout em tabela, estilo inline, 600 px no máximo e fluido no celular; sem
 * script, sem CSS externo, sem pixel de rastreio. Só uma imagem, por URL absoluta da instalação: a logo do cliente
 * (`marca`) ou, sem cliente, o lockup do produto. Cliente sem logo em PNG sai com o nome escrito.
 *
 * Fontes: a pilha começa pela família do design system (Overpass) e cai para fontes do
 * sistema. Não há arquivo de fonte no e-mail: Gmail e Outlook ignoram `@font-face`, e um link externo seria um
 * recurso remoto a mais. Quem tem a fonte instalada vê a família; os demais veem Helvetica/Arial.
 *
 * Tema: só claro, como o DESIGN.md. O PNG do lockup é opaco, com fundo parchment: se um cliente forçar modo
 * escuro, o logo continua um bloco claro legível (um PNG transparente com tinta Forest Ink sumiria).
 *
 * `renderEmailShell` devolve `{ html, text }` do MESMO conteúdo; o texto puro é a alternativa `multipart`.
 */

/**
 * Escapa texto vindo do usuário antes de entrar no HTML do e-mail (T-177) —
 * nome, título, comentário. Sem isso um `<a href>` num comentário vira
 * phishing assinado pelo remetente oficial.
 */
export function esc(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Assunto de uma linha: sem quebra nem caractere de controle (impede cabeçalho extra), espaços juntos, no máximo
 * 120 caracteres. Assunto é texto puro: aqui não se escapa HTML.
 */
export function assuntoEmail(texto: string): string {
  // eslint-disable-next-line no-control-regex
  const limpo = texto.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return limpo.length > 120 ? `${limpo.slice(0, 119)}…` : limpo;
}

/**
 * Logomarca por URL pública (sem anexo nem base64: Outlook e Gmail bloqueiam `data:`). 900 x 200 px gerados por
 * `scripts/gen-brand-icons.mjs`, mostrados em 216 x 48 (densidade 4x, nítido em tela retina).
 */
const LOGO_URL = `${APP_URL}/brand/pavicycle-studio-lockup.png`;
const LOGO_LARGURA = 216;
const LOGO_ALTURA = 48;

const C = {
  ink: CHART_COLORS.forestInk,
  lichen: CHART_COLORS.lichen,
  parchment: CHART_COLORS.parchment,
  paper: "#ffffff",
  hairline: CHART_COLORS.dataBorder,
} as const;

const FONTE_DISPLAY = "Overpass,'Helvetica Neue',Helvetica,Arial,sans-serif";
const FONTE_CORPO = "Overpass,'Helvetica Neue',Helvetica,Arial,sans-serif";
const FONTE_MONO = "Menlo,Consolas,'Courier New',monospace";

export type TomStatus = "ok" | "atencao" | "bloqueado" | "neutro";

/** Cor do texto, cor do ponto e ícone de cada status (DESIGN.md). O status sempre sai com ícone E palavra. */
const STATUS: Record<TomStatus, { texto: string; borda: string; icone: string }> = {
  ok: { texto: CHART_COLORS.okText, borda: CHART_COLORS.okDot, icone: "✓" },
  atencao: { texto: CHART_COLORS.warnText, borda: CHART_COLORS.warnDot, icone: "▲" },
  bloqueado: { texto: CHART_COLORS.blockDark, borda: CHART_COLORS.blockDot, icone: "✕" },
  neutro: { texto: "#4a5257", borda: CHART_COLORS.mist, icone: "●" },
};

export interface EmailShellProps {
  /** Resumo que a lista de e-mails mostra ao lado do assunto. Texto puro. */
  preheader: string;
  /** Título grande no topo do corpo. Texto puro. */
  titulo: string;
  /** Nome de quem recebe, quando se sabe: vira "Olá, Nome." Texto puro. */
  nome?: string;
  /** Status do assunto (palavra + ícone + cor). */
  status?: { tom: TomStatus; texto: string };
  /** Parágrafos em texto puro; `**trecho**` vira negrito. Tudo é escapado aqui. */
  paragrafos: string[];
  /** Pares rótulo/valor; o valor sai em fonte mono (código, data, número). */
  dados?: { rotulo: string; valor: string }[];
  /** Trecho citado (comentário de outra pessoa). */
  citacao?: string;
  /** Ação única: botão pílula Forest Ink. */
  cta?: { label: string; href: string };
  /** Parágrafos depois do botão: prazo do link e o que fazer se a pessoa não esperava o e-mail. */
  depois?: string[];
  /** Nome do cliente (tenant), quando o e-mail é sobre um cliente. */
  cliente?: string;
  /** Logo e cor do cliente (`marcaDoDestinatario`/`marcaDoCliente`). Nulo: marca do produto. */
  marca?: MarcaEmail | null;
  /** Por que a pessoa recebeu este e-mail (uma frase). */
  motivo: string;
}

export interface EmailRenderizado {
  html: string;
  text: string;
}

/** Texto puro vira HTML seguro; `**x**` vira negrito. */
function inline(texto: string): string {
  return esc(texto).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

/** `**x**` perde os marcadores no texto puro. */
function semMarcas(texto: string): string {
  return texto.replace(/\*\*(.+?)\*\*/g, "$1");
}

/** Negrito seguro para valor do usuário: tira os asteriscos do valor, para não abrir marcador falso. */
export function neg(valor: string): string {
  return `**${valor.replace(/\*+/g, "")}**`;
}

/**
 * O rodapé diz o que acontece com a resposta, igual ao que `enviar.ts` faz: com `EMAIL_RESPONDER_PARA` válido a
 * resposta chega à equipe; sem ele, ao remetente (endereço de "não responda"). O endereço não é repetido.
 */
function linhaResposta(): string {
  const valor = process.env.EMAIL_RESPONDER_PARA?.trim();
  return valor && z.string().email().safeParse(valor).success
    ? "Para falar com a equipe, responda a este e-mail."
    : "Não responda a este e-mail: este endereço não recebe respostas.";
}

const P_CORPO = `margin:0 0 14px;font-family:${FONTE_CORPO};font-size:15px;line-height:1.6;color:${C.ink}`;
const P_DEPOIS = `margin:0 0 10px;font-family:${FONTE_CORPO};font-size:14px;line-height:1.6;color:${C.lichen}`;
const P_RODAPE = `margin:0 0 6px;font-family:${FONTE_CORPO};font-size:12px;line-height:1.5;color:${C.lichen}`;

export function renderEmailShell(p: EmailShellProps): EmailRenderizado {
  const { preheader, titulo, nome, status, paragrafos, dados, citacao, cta, depois = [], cliente, marca, motivo } = p;
  const resposta = linhaResposta();
  const acento = paletaDoAcento(marca?.cor)?.[700];
  const corBotao = acento ? `#${[acento.r, acento.g, acento.b].map((c) => c.toString(16).padStart(2, "0")).join("")}` : C.ink;
  const estiloAlt = (altura: number) =>
    `font-family:${FONTE_DISPLAY};font-size:20px;line-height:${altura}px;font-weight:700;color:${C.ink}`;
  const imagem = (url: string, largura: number, altura: number, alt: string) =>
    `<img src="${esc(url)}" width="${largura}" height="${altura}" alt="${esc(alt)}" style="display:block;border:0;outline:none;text-decoration:none;${estiloAlt(altura)}">`;
  // A logo do cliente vai sobre branco, o fundo para o qual ela é cadastrada; o lockup do produto é opaco, em parchment.
  const fundoTopo = marca ? C.paper : C.parchment;
  const topo = !marca
    ? imagem(LOGO_URL, LOGO_LARGURA, LOGO_ALTURA, NOME_PRODUTO)
    : marca.logo
      ? imagem(marca.logo.url, marca.logo.largura, marca.logo.altura, marca.nome)
      : `<p style="margin:0;${estiloAlt(28)}">${esc(marca.nome)}</p>`;

  const selo = status
    ? (() => {
        const s = STATUS[status.tom];
        return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px"><tr><td style="padding:4px 12px;border:1px solid ${s.borda};border-radius:22px;background-color:${C.paper};font-family:${FONTE_CORPO};font-size:13px;font-weight:600;line-height:1.3;color:${s.texto}"><span aria-hidden="true">${s.icone}</span> ${esc(status.texto)}</td></tr></table>`;
      })()
    : "";

  const saudacao = nome ? `<p style="${P_CORPO}">Olá, ${esc(nome)}.</p>` : "";
  const corpo = paragrafos.map((t) => `<p style="${P_CORPO}">${inline(t)}</p>`).join("");

  const tabelaDados =
    dados && dados.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:6px 0 16px;border-top:1px solid ${C.hairline}">${dados
          .map(
            (d) =>
              `<tr><td valign="top" style="padding:8px 12px 8px 0;border-bottom:1px solid ${C.hairline};font-family:${FONTE_CORPO};font-size:13px;line-height:1.5;color:${C.lichen}">${esc(d.rotulo)}</td><td valign="top" style="padding:8px 0;border-bottom:1px solid ${C.hairline};font-family:${FONTE_MONO};font-size:13px;line-height:1.5;color:${C.ink}">${esc(d.valor)}</td></tr>`
          )
          .join("")}</table>`
      : "";

  const blocoCitacao = citacao
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 16px"><tr><td bgcolor="${C.parchment}" style="padding:10px 14px;border-left:3px solid ${C.ink};background-color:${C.parchment};font-family:${FONTE_CORPO};font-size:14px;line-height:1.6;color:${C.ink}">${esc(citacao)}</td></tr></table>`
    : "";

  // O endereço repetido em texto serve a quem não consegue usar o botão e deixa o destino do link à vista.
  // Bulletproof: cor de fundo no <td bgcolor> e o preenchimento no <a> (o Outlook de mesa respeita os dois).
  const botao = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 14px"><tr><td align="center" bgcolor="${corBotao}" style="border-radius:29px;background-color:${corBotao}"><a href="${esc(cta.href)}" style="display:inline-block;padding:14px 28px;font-family:${FONTE_CORPO};font-size:15px;font-weight:600;line-height:1.2;color:${C.parchment};text-decoration:none;border-radius:29px">${esc(cta.label)}</a></td></tr></table>
            <p style="margin:0 0 16px;font-family:${FONTE_CORPO};font-size:12px;line-height:1.5;color:${C.lichen}">Se o botão não abrir, copie este endereço no navegador:<br/><span style="font-family:${FONTE_MONO};word-break:break-all">${esc(cta.href)}</span></p>`
    : "";

  const aposBotao = depois.map((t) => `<p style="${P_DEPOIS}">${inline(t)}</p>`).join("");

  const preenchimento = "&nbsp;&zwnj;".repeat(60);

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="x-ua-compatible" content="ie=edge">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(titulo)}</title>
</head>
<body style="margin:0;padding:0;background-color:${C.parchment};color:${C.ink};color-scheme:light">
<div style="display:none;font-size:1px;color:${C.parchment};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${esc(preheader)}${preenchimento}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.parchment}" style="width:100%;background-color:${C.parchment}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.paper}" style="width:100%;max-width:600px;background-color:${C.paper};border:1px solid ${C.hairline};border-radius:14px">
<tr><td bgcolor="${fundoTopo}" style="padding:20px 28px;background-color:${fundoTopo};border-bottom:2px solid ${C.ink};border-radius:14px 14px 0 0">
${topo}
</td></tr>
<tr><td style="padding:28px 28px 12px">
${selo}<h1 style="margin:0 0 16px;font-family:${FONTE_DISPLAY};font-size:22px;line-height:1.3;font-weight:500;color:${C.ink}">${esc(titulo)}</h1>
${saudacao}${corpo}${tabelaDados}${blocoCitacao}${botao}${aposBotao}
</td></tr>
<!--rodape-->
<tr><td style="padding:16px 28px 22px;border-top:1px solid ${C.hairline}">
<p style="${P_RODAPE}">${esc(motivo)}</p>
${cliente ? `<p style="${P_RODAPE}">Cliente: ${esc(cliente)}</p>\n` : ""}<p style="${P_RODAPE}">${esc(resposta)}</p>
<p style="margin:0;font-family:${FONTE_CORPO};font-size:12px;line-height:1.5;color:${C.lichen}">${esc(ENDOSSO_FABRICANTE)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const linhas: string[] = [marca?.nome ?? NOME_PRODUTO, "", titulo, ""];
  if (status) linhas.push(`Situação: ${status.texto}`, "");
  if (nome) linhas.push(`Olá, ${nome}.`, "");
  for (const t of paragrafos) linhas.push(semMarcas(t), "");
  if (dados && dados.length > 0) linhas.push(...dados.map((d) => `${d.rotulo}: ${d.valor}`), "");
  if (citacao) linhas.push(...citacao.split(/\r?\n/).map((l) => `> ${l}`), "");
  if (cta) linhas.push(`${cta.label}: ${cta.href}`, "");
  for (const t of depois) linhas.push(semMarcas(t), "");
  linhas.push("--", motivo);
  if (cliente) linhas.push(`Cliente: ${cliente}`);
  linhas.push(resposta, ENDOSSO_FABRICANTE, "");

  return { html, text: linhas.join("\n") };
}
