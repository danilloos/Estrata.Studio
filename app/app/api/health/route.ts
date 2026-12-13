/**
 * Route handler `GET /api/health` (T-115).
 *
 * Health check do Render. Substitui `/login` como `healthCheckPath`: aquela
 * rota renderiza a página inteira (React + bundle) e — o que importa de fato
 * — **passa mesmo com o banco fora do ar**, então um Postgres indisponível
 * ficava invisível para o orquestrador.
 *
 * Aqui o critério é o oposto: só responde 200 se conseguir falar com o banco.
 *
 * Decisões deliberadas:
 *
 * - **Sem autenticação.** A sonda do Render é anônima. Não vaza nada além de
 *   "o banco responde ou não" — que é exatamente o propósito.
 * - **Sem rate limit.** Health check é sondado de propósito, em intervalo
 *   curto; limitar geraria falha falsa e derrubaria o serviço sozinho.
 * - **Conexão direta (papel dono), não Data API.** §Migracao-Neon, risco R3:
 *   o Data API do Neon exige JWT em TODA requisição (sem caminho anônimo —
 *   medido em 2026-10-04: 400 "missing authentication credentials"), e a
 *   sonda do Render não tem sessão. Vai por conexão Postgres direta com a
 *   mesma URL do dono usada pelo /admin (T-214 C-11: conexão PRÓPRIA, não o
 *   pool compartilhado); `health_ping()` não lê dado nenhum, então o
 *   privilégio não muda a superfície exposta.
 * - **RPC dedicada, não `select` numa tabela.** A primeira versão consultava
 *   `tenant` supondo que "a RLS devolve zero linhas para anon". **Errado**: a
 *   policy chama `current_tenant_id()`, que o T-139 revogou de `anon`, então
 *   o retorno é `42501 permission denied` e o health reprovava SEMPRE.
 *   Pego no passe de navegador (`{"ok":false,"db":"down"}` com o Postgres
 *   saudável). Ver migration 0077 para o racional completo.
 *
 * O middleware não redireciona `/api/*` e o gate de inatividade devolve
 * `false` quando não há cookie de carimbo (request anônimo), então a sonda
 * passa limpa.
 */

import postgres from "postgres";
import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { APP_URL } from "@/lib/app-url";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * T-214 C-11 — a rota é anônima e sem limite, então:
 *
 * - **Cache de 15 s no módulo** (a promessa em voo também é compartilhada):
 *   rajada de chamadas vira no máximo 1 consulta a cada 15 s por instância.
 *   Custo: o Render enxerga uma queda/volta do banco com até 15 s de atraso.
 * - **Conexão própria, de 1 slot e vida curta**, nunca o pool admin
 *   (`lib/supabase-admin`, máx. 5, que serve /admin e as rotas de conta).
 *   Mesmo no pior caso (cache vencendo sem parar) a sonda ocupa 1 conexão
 *   por vez e a abre/fecha a cada checagem.
 */
const TTL_MS = 15_000;

type Resultado = { status: 200 | 503; body: Record<string, unknown> };
let cache: { em: number; promessa: Promise<Resultado> } | null = null;

async function checarBanco(): Promise<Resultado> {
  const inicio = Date.now();
  let sql: ReturnType<typeof postgres> | null = null;
  try {
    const url = process.env.DATABASE_URL_ADMIN || process.env.NEON_DATABASE_URL;
    if (!url) throw new Error("[health] DATABASE_URL_ADMIN/NEON_DATABASE_URL não configurada");
    // `prepare: false` — compatível com o pooler (PgBouncer em modo transação).
    sql = postgres(url, { max: 1, prepare: false, connect_timeout: 5, idle_timeout: 1, onnotice: () => {} });
    await sql`select public.health_ping()`;
    return { status: 200, body: { ok: true, db: "up", latenciaMs: Date.now() - inicio } };
  } catch (err) {
    logger.error({ err }, "[health] banco inacessível");
    // 503, não 500: é indisponibilidade temporária de dependência — o
    // orquestrador deve tirar a instância de rotação e tentar de novo.
    // `unreachable` = falha antes da query (env ausente, DNS); `down` = o
    // banco recusou ou deu erro.
    const semUrl = err instanceof Error && err.message.startsWith("[health] DATABASE_URL");
    return { status: 503, body: { ok: false, db: semUrl ? "unreachable" : "down" } };
  } finally {
    await sql?.end({ timeout: 1 }).catch(() => {});
  }
}

export async function GET() {
  // Sem o endereço público, QR e links de e-mail sairiam sem domínio. Reprovar aqui faz a
  // hospedagem recusar a versão mal configurada e manter a anterior no ar.
  if (process.env.NODE_ENV === "production" && !APP_URL) {
    return NextResponse.json(
      { ok: false, config: "NEXT_PUBLIC_APP_URL" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const agora = Date.now();
  if (!cache || agora - cache.em >= TTL_MS) {
    cache = { em: agora, promessa: checarBanco() };
  }
  const { status, body } = await cache.promessa;
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
