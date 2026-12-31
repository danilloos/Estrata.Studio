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
import { alvoDoLogo } from "@/lib/logo_publica";
import { IMAGEM_PUBLICA_EXT, lerPublico } from "@/lib/neon/storage";
import type { BlocoAssinatura } from "@/lib/ficha/assinatura";
import type { MarcaNaoValidado } from "@/lib/ficha/emissao";
import { FichaPdfDocument } from "./FichaPdfDocument";
import { LaudoTestemunhoPdf, type LaudoTestemunhoProps } from "./LaudoTestemunhoPdf";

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
  tenantNome: string,
  tenantLogoUrl?: string | null,
  fe02RefCodigo?: string,
  marca?: MarcaNaoValidado,
  corAcento?: string | null,
  origemGmm?: string,
  assinatura?: BlocoAssinatura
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
    origemGmm,
    assinatura,
  }) as unknown as React.ReactElement<DocumentProps>;
  const buffer = await renderToBuffer(element);
  return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
}

/** Laudo do testemunho (0246). O logo entra como data URI pelo mesmo motivo da ficha. */
export async function renderLaudoTestemunho(props: Omit<LaudoTestemunhoProps, "tenantLogoUrl">, logoUrl: string | null | undefined): Promise<Buffer> {
  const tenantLogoUrl = await resolveLogoDataUri(logoUrl);
  const element = React.createElement(LaudoTestemunhoPdf, { ...props, tenantLogoUrl }) as unknown as React.ReactElement<DocumentProps>;
  const buffer = await renderToBuffer(element);
  return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
}
