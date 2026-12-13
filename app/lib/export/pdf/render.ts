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
import { FichaPdfDocument } from "./FichaPdfDocument";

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
    const res = await fetch(logoUrl);
    if (!res.ok) {
      logger.warn({ logoUrl, status: res.status }, "[export.pdf.resolveLogoDataUri] fetch não-ok");
      return undefined;
    }
    const contentType = res.headers.get("content-type");
    if (!contentType?.startsWith("image/")) {
      logger.warn({ logoUrl, contentType }, "[export.pdf.resolveLogoDataUri] content-type não é imagem");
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
  fe02RefCodigo?: string
): Promise<Buffer> {
  const logoDataUri = await resolveLogoDataUri(tenantLogoUrl);
  // `renderToBuffer` espera `ReactElement<DocumentProps>` (o elemento `<Document>`
  // raiz). `FichaPdfDocument` retorna um `<Document>` internamente, mas o
  // TypeScript infere o tipo do elemento como `ReactElement<FichaPdfDocumentProps>`
  // pela assinatura do FC. Cast seguro — o JSX emitido tem Document como root.
  const element = paraElementoDoReactPdf(
    React.createElement(FichaPdfDocument, {
      spec,
      ficha,
      tenantNome,
      tenantLogoUrl: logoDataUri,
      fe02RefCodigo,
    })
  ) as React.ReactElement<DocumentProps>;
  const buffer = await renderToBuffer(element);
  return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
}

const MARCA_REACT_18 = Symbol.for("react.element");

/**
 * Converte a árvore do laudo para elementos que o `@react-pdf/renderer`
 * aceita (T-200).
 *
 * O route handler do App Router roda com o React 19 embutido do Next 15,
 * então `createElement`/JSX produzem elementos `react.transitional.element`.
 * O react-pdf reconcilia com o `react` do `package.json` (18), que os recusa
 * com "Objects are not valid as a React child" (erro #31) — o PDF de TODA
 * ficha devolvia 500, em dev e em produção. No vitest só existe o React 18,
 * por isso os smoke tests de `renderPdf` nunca falharam.
 *
 * Duas coisas, na árvore inteira:
 *   - componentes de função são resolvidos aqui (o reconciliador os chamaria
 *     e receberia elementos do React 19 outra vez) — por isso os componentes
 *     do laudo não podem usar hooks;
 *   - cada elemento é remontado no formato do React 18 (`ref` sai de `props`).
 *
 * **Remover ao subir o projeto para React 19** — o teste de guarda em
 * `__tests__/elemento_react_pdf.test.ts` falha nesse dia.
 */
export function paraElementoDoReactPdf(no: unknown): unknown {
  if (Array.isArray(no)) return no.map(paraElementoDoReactPdf);
  if (!no || typeof no !== "object" || !("$$typeof" in no)) return no;

  const el = no as unknown as { type: unknown; key?: unknown; props?: Record<string, unknown> };
  const props = el.props ?? {};
  if (typeof el.type === "function") {
    return paraElementoDoReactPdf((el.type as (p: unknown) => unknown)(props));
  }

  const { children, ref, ...resto } = props;
  return {
    $$typeof: MARCA_REACT_18,
    type: el.type,
    key: el.key ?? null,
    ref: ref ?? null,
    props: children === undefined ? resto : { ...resto, children: paraElementoDoReactPdf(children) },
    _owner: null,
    // O React 18 em modo dev lê `_store.validated` ao checar chaves.
    _store: {},
  };
}
