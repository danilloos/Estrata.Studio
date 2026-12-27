/**
 * Renderer — produz Buffer PDF a partir de FichaSpec + FichaDetalheRow.
 *
 * Server-only — usa `@react-pdf/renderer.renderToBuffer` que precisa de
 * Node.js (não roda no browser). Route handler `/api/fichas/[id]/export`
 * chama este helper quando `?format=pdf`.
 *
 * **T-40.C (2026-08-05).**
 */

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import React from "react";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import { logger } from "@/lib/logger";
import { APP_URL } from "@/lib/app-url";
import { IMAGEM_PUBLICA_EXT, lerPublico } from "@/lib/neon/storage";
import type { MarcaNaoValidado } from "@/lib/ficha/emissao";
import { FichaPdfDocument } from "./FichaPdfDocument";

const PREFIXO_PUBLICO = "/api/arquivos/publico/";

/**
 * `tenant.logo_url` vem do banco: só vale o caminho da rota pública do próprio app (relativo ou
 * absoluto na origem de `APP_URL`). Devolve bucket e caminho para ler pelo armazenamento, sem
 * requisição de rede (D-01). Qualquer outro endereço (host de terceiros, IP interno) dá `null`.
 */
function alvoDoLogo(logoUrl: string): { bucket: string; path: string } | null {
  let pathname: string;
  if (logoUrl.startsWith("/") && !logoUrl.startsWith("//")) {
    pathname = logoUrl.split(/[?#]/)[0];
  } else {
    const u = new URL(logoUrl);
    if (!APP_URL || u.origin !== new URL(APP_URL).origin) return null;
    pathname = u.pathname;
  }
  if (!pathname.startsWith(PREFIXO_PUBLICO)) return null;
  const [bucket, ...resto] = pathname.slice(PREFIXO_PUBLICO.length).split("/").map(decodeURIComponent);
  if (!bucket || resto.length === 0) return null;
  return { bucket, path: resto.join("/") };
}

/**
 * Busca os bytes da logo do tenant e devolve como data URI (T-100).
 *
 * Nunca lança — uma logo fora do ar, URL inválida ou tipo inesperado só
 * omite a imagem (o resto do laudo é o que importa; a logo é adorno).
 * Data URI em vez de repassar a URL remota pro `<Image>` do react-pdf:
 * `renderToBuffer` falha o documento INTEIRO se a URL não responder
 * durante a renderização — resolver antes isola essa falha de rede.
 */
export async function resolveLogoDataUri(
  logoUrl: string | null | undefined
): Promise<string | undefined> {
  if (!logoUrl) return undefined;
  try {
    const alvo = alvoDoLogo(logoUrl);
    if (!alvo) {
      logger.warn({ logoUrl }, "[export.pdf.resolveLogoDataUri] endereço do logo não é da rota pública do app");
      return undefined;
    }
    const res = await lerPublico(alvo.bucket, alvo.path);
    if (!res) {
      logger.warn({ logoUrl }, "[export.pdf.resolveLogoDataUri] arquivo não encontrado no armazenamento");
      return undefined;
    }
    const contentType = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!contentType || !(contentType in IMAGEM_PUBLICA_EXT)) {
      logger.warn({ logoUrl, contentType }, "[export.pdf.resolveLogoDataUri] tipo não é imagem raster");
      return undefined;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType};base64,${buf.toString("base64")}`;
  } catch (err) {
    logger.warn({ err, logoUrl }, "[export.pdf.resolveLogoDataUri]");
    return undefined;
  }
}

export async function renderPdf(
  spec: FichaSpec,
  ficha: FichaDetalheRow,
  tenantNome?: string,
  tenantLogoUrl?: string | null,
  fe02RefCodigo?: string,
  marca?: MarcaNaoValidado,
  corAcento?: string | null
): Promise<Buffer> {
  const logoDataUri = await resolveLogoDataUri(tenantLogoUrl);
  // `renderToBuffer` espera `ReactElement<DocumentProps>` (o elemento `<Document>`
  // raiz). `FichaPdfDocument` retorna um `<Document>` internamente, mas o
  // TypeScript infere o tipo do elemento como `ReactElement<FichaPdfDocumentProps>`
  // pela assinatura do FC. Cast seguro — o JSX emitido tem Document como root.
  const element = React.createElement(FichaPdfDocument, {
    spec,
    ficha,
    tenantNome,
    tenantLogoUrl: logoDataUri,
    fe02RefCodigo,
    marca,
    corAcento,
  }) as unknown as React.ReactElement<DocumentProps>;
  const buffer = await renderToBuffer(element);
  return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
}
