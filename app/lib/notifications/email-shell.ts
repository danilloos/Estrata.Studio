import "server-only";
import { APP_URL } from "@/lib/app-url";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

/**
 * Moldura HTML compartilhada dos e-mails transacionais do PaviCycle.Studio.
 *
 * Hex literal, não CSS var — clientes de e-mail (Outlook/Gmail/Apple Mail)
 * têm suporte inconsistente a `var()` em CSS inline, a mesma restrição já
 * documentada em `lib/theme/chart-colors.ts` pra Recharts/MapLibre/react-pdf.
 * Layout em tabela (não flex/grid) — é o único subset de CSS que sobrevive
 * de forma previsível nos principais webmails.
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
 * Logomarca por URL pública (sem anexo nem base64 — Outlook e Gmail bloqueiam
 * `data:`). O `alt` estilizado mantém a marca legível com imagens bloqueadas.
 */
const LOGO_URL = `${APP_URL}/brand/pavicycle-studio-lockup.png`;

export interface EmailShellProps {
  /** Título grande no topo do corpo (H2). Texto puro — escapado aqui. */
  titulo: string;
  /** Parágrafos do corpo — cada string vira um `<p>`. */
  paragrafos: string[];
  /** CTA opcional — pílula Forest Ink. */
  cta?: { label: string; href: string };
  /** Rodapé institucional. Default: endosso padrão do produto. */
  rodape?: string;
}

export function renderEmailShell({
  titulo,
  paragrafos,
  cta,
  rodape = ENDOSSO_FABRICANTE,
}: EmailShellProps): string {
  const corpo = paragrafos
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:${CHART_COLORS.lichen}">${p}</p>`
    )
    .join("");

  // O endereço repetido em texto serve a quem não consegue usar o botão e
  // deixa o destino do link à vista (texto visível = href).
  const botao = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0">
        <tr><td style="border-radius:29px;background:${CHART_COLORS.forestInk}">
          <a href="${esc(cta.href)}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:${CHART_COLORS.parchment};text-decoration:none;border-radius:29px">${cta.label}</a>
        </td></tr>
      </table>
      <p style="margin:0;font-size:12px;line-height:1.5;color:${CHART_COLORS.mist}">Se o botão não abrir, copie este endereço no navegador:<br/><span style="word-break:break-all">${esc(cta.href)}</span></p>`
    : "";

  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:32px 16px;background:${CHART_COLORS.parchment};font-family:Helvetica,Arial,sans-serif">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:14px;overflow:hidden">
          <tr><td style="padding:20px 32px;background:${CHART_COLORS.parchment};border-bottom:2px solid ${CHART_COLORS.forestInk}">
            <img src="${LOGO_URL}" width="216" height="48" alt="${NOME_PRODUTO}" style="display:block;border:0;outline:none;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;color:${CHART_COLORS.forestInk}" />
          </td></tr>
          <tr><td style="padding:28px 32px">
            <h2 style="margin:0 0 14px;font-size:18px;font-weight:700;color:${CHART_COLORS.forestInk}">${esc(titulo)}</h2>
            ${corpo}
            ${botao}
          </td></tr>
          <tr><td style="padding:16px 32px 24px;border-top:1px solid ${CHART_COLORS.dataBorder}">
            <p style="margin:0;font-size:12px;line-height:1.5;color:${CHART_COLORS.lichen}">${rodape}</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}
