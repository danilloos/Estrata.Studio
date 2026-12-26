/**
 * Route handler `/api/fichas/[id]/export?format=xlsx|pdf` (T-40.C).
 *
 * **Fluxo:**
 *   1. Auth check (sem redirect — retorna 401/403 para chamadas não-autenticadas,
 *      já que `<a href>` download links precisam de HTTP status claro).
 *   2. Valida obra cookie ativa (400 se ausente).
 *   3. Busca ficha via `getFichaById(id, obraId)` — RLS filtra por tenant/obra.
 *   4. Dispacha por `format`:
 *      - `xlsx`: usa `EXPORTERS[fe_code]` (Wave 1). 501 se FE não suportada.
 *      - `pdf`: usa `renderPdf(spec, ficha)`. 501 se spec não catalogada.
 *   5. Retorna Response com Content-Type + Content-Disposition (attachment).
 *
 * **Auth em API routes vs pages:**
 * Pages usam `requireUser()` (redirect para /login). API routes retornam 401
 * para que o cliente (fetch programático ou `<a>` click) possa tratar o erro.
 *
 * **Rate limiting (T-137):** 10 exports/min por usuário — xlsx/pdf são
 * gerados em processo, síncronos, na instância `free` do Render (1 worker).
 * Bulk export via `.zip` é slice futuro (limite 100 fichas).
 *
 * **T-40.C (2026-08-05).**
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { getFichaById } from "@/lib/ficha/queries";
import { brutoDeProjeto, resolverFe02Ref, valoresDeProjeto } from "@/lib/ficha/valores_projeto";
import { calcularFicha } from "@/lib/ficha/calculo";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { EXPORTERS } from "@/lib/export/excel";
import { renderPdf } from "@/lib/export/pdf/render";
import { ACTIVE_OBRA_COOKIE, ehSoLaboratorio, podeVerRelatorios, SEM_ACESSO_RELATORIOS } from "@/lib/auth";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Magic bytes para validação rápida em testes (não usado no route, mas
 * documentado para futuras checagens server-side se necessário).
 */
const CONTENT_TYPES = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

type ExportFormat = keyof typeof CONTENT_TYPES;

/**
 * Sanitiza filename para header Content-Disposition (RFC 6266).
 *
 * Remove caracteres não-ASCII e path separators — evita header injection.
 * Fallback para `ficha.<ext>` se ID/unique_id tiver apenas caracteres inválidos.
 */
function sanitizeFilename(input: string, ext: string): string {
  const cleaned = input
    .replace(/[^\w\d\-._]/g, "_") // não-word vira _
    .replace(/_+/g, "_") // collapse ___
    .replace(/^[._]+|[._]+$/g, ""); // trim leading/trailing ._
  const safe = cleaned || `ficha`;
  return `${safe}.${ext}`;
}

/**
 * Ficha sem resultado gravado (criação engoliu erro de cálculo, ou linha antiga):
 * calcula pelo mesmo caminho da tela, com os limites da obra, para o arquivo sair
 * igual ao que a tela mostra. Falha de cálculo não derruba o export.
 */
async function comCalculo(ficha: FichaDetalheRow, obraId: string): Promise<FichaDetalheRow> {
  if (ficha.resultado_calc && Object.keys(ficha.resultado_calc).length > 0) return ficha;
  try {
    const c = await calcularFicha({
      feCode: ficha.fe_code,
      variante: ficha.variante,
      obraId,
      atributos: ficha.atributos,
      resultadoBruto: ficha.resultado_bruto,
      valoresProjeto: await valoresDeProjeto(ficha.fe_code, ficha.projeto_dosagem_id),
      brutoProjeto: await brutoDeProjeto(ficha.fe_code, ficha.projeto_dosagem_id),
    });
    return { ...ficha, resultado_calc: c.resultadoCalc, limites_aplicados: c.limites };
  } catch (err) {
    logger.warn({ err, fichaId: ficha.id }, "[api/fichas/export] cálculo ausente");
    return ficha;
  }
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  // --------------------------------------------------------------------------
  // 1. Auth check (sem redirect — API route retorna 401/403 explícito).
  // --------------------------------------------------------------------------
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Não autenticado" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (estourouLimite(`fichas-export:${user.id}`, 10, 60_000)) {
    return respostaRateLimit();
  }

  // --------------------------------------------------------------------------
  // 2. Obra ativa (cookie). 400 se ausente.
  // --------------------------------------------------------------------------
  const obraId = (await cookies()).get(ACTIVE_OBRA_COOKIE)?.value;
  if (!obraId) {
    // O laboratório não tem obra ativa: a recusa é de permissão (a exportação segue fechada para ele), não de obra.
    if (await ehSoLaboratorio()) {
      return NextResponse.json(
        { error: SEM_ACESSO_RELATORIOS },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Obra ativa não selecionada" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // P-04: exportar ficha é "Ver relatórios" (fiscal da usina e apontador não). 403 antes de ler a ficha.
  if (!(await podeVerRelatorios(obraId))) {
    return NextResponse.json(
      { error: SEM_ACESSO_RELATORIOS },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // --------------------------------------------------------------------------
  // 3. Busca ficha — RLS filtra acesso.
  // --------------------------------------------------------------------------
  const { id: fichaId } = params;
  if (!fichaId) {
    return NextResponse.json(
      { error: "ID da ficha ausente" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const fichaLida = await getFichaById(fichaId, obraId);
  const ficha = fichaLida ? await comCalculo(fichaLida, obraId) : null;
  if (!ficha) {
    return NextResponse.json(
      { error: "Ficha não encontrada" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  // --------------------------------------------------------------------------
  // 4. Dispacha por format.
  // --------------------------------------------------------------------------
  const format = req.nextUrl.searchParams.get("format") as ExportFormat | null;
  if (!format || !(format in CONTENT_TYPES)) {
    return NextResponse.json(
      {
        error: `Formato inválido: ${format ?? "(ausente)"}. Use ?format=xlsx ou ?format=pdf`,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const baseName = ficha.codigo_exibicao ?? ficha.unique_id ?? `ficha-${ficha.id}`;

  try {
    if (format === "xlsx") {
      const exporter = EXPORTERS[ficha.fe_code];
      if (!exporter) {
        return NextResponse.json(
          {
            error: `Export Excel não implementado para ${ficha.fe_code}. FEs Wave 1 suportadas: ${Object.keys(EXPORTERS).join(", ")}.`,
          },
          { status: 501, headers: { "Cache-Control": "no-store" } }
        );
      }
      const buf = await exporter(ficha);
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": CONTENT_TYPES.xlsx,
          "Content-Disposition": `attachment; filename="${sanitizeFilename(baseName, "xlsx")}"`,
          "Content-Length": String(buf.length),
          "Cache-Control": "no-store",
        },
      });
    }

    // format === "pdf"
    const spec = getSpec(ficha.fe_code, ficha.variante ?? undefined);
    if (!spec) {
      return NextResponse.json(
        {
          error: `Spec não catalogada para ${ficha.fe_code}${ficha.variante ? ` (variante ${ficha.variante})` : ""}.`,
        },
        { status: 501, headers: { "Cache-Control": "no-store" } }
      );
    }
    // Nome + logo do cliente no cabeçalho do laudo (T-100) — RLS já limita
    // `tenant` ao tenant efetivo do caller, então `maybeSingle()` devolve o certo.
    const { data: tenant } = await supabase
      .from("tenant")
      .select("nome, logo_url")
      .maybeSingle();
    // FE04: o laudo mostra o código da FE02 de referência, nunca o UUID (DECISÃO-58).
    // Mesmas regras de validade da grade: FE02 inválida não imprime referência.
    const fe02Ref = await resolverFe02Ref(ficha.fe_code, ficha.atributos?.fe02_ref_id, obraId);
    const buf = await renderPdf(
      spec,
      ficha,
      (tenant?.nome as string | undefined) ?? undefined,
      (tenant?.logo_url as string | null) ?? null,
      fe02Ref.invalida ? undefined : fe02Ref.codigo
    );
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPES.pdf,
        "Content-Disposition": `attachment; filename="${sanitizeFilename(baseName, "pdf")}"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    logger.error({ err }, "[api/fichas/export]");
    // S-84: o detalhe do erro fica só no log, nunca no corpo da resposta.
    return NextResponse.json(
      { error: `Falha ao gerar ${format.toUpperCase()}. Tente novamente.` },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
