import "server-only";

import { logger } from "@/lib/logger";
import { adminSql, createAdminClient } from "@/lib/supabase-admin";

/**
 * Apaga do armazenamento as fotos originais sem estampa (T-260, DECISÃO-87 D14 + DECISÃO-94).
 *
 * A migration 0144 tirou a chave das linhas de `saida_carga` e a pôs na fila `foto_original_purga`; o
 * gatilho do banco faz o mesmo com a original que um app/aparelho antigo ainda mande (só se a chave for,
 * com certeza, uma original e não estiver em uso). Aqui: lê SÓ a fila (nunca varre o bucket), apaga o
 * objeto em `campo-fotos` e tira a linha. Idempotente: objeto que já não existe (404) conta como apagado;
 * falha de armazenamento deixa a linha para a próxima vez.
 *
 * Roda a partir do arranque do servidor (`instrumentation.ts`) e tenta de novo sozinha a cada 5 min por até
 * 2 h enquanto houver erro (ex.: o app subiu antes da migration chegar ao banco). Sem cron externo nem
 * Edge/Neon Functions (SEC-3).
 */

const BUCKET = "campo-fotos";
const LOTE_PADRAO = 200;
export const INTERVALO_TENTATIVA_MS = 5 * 60_000;
export const JANELA_TENTATIVAS_MS = 2 * 60 * 60_000;
/** Mesmo padrão do CHECK da fila (0144): o nome que o app dava à original, na pasta de saída de um cliente. */
const CHAVE_ORIGINAL = /^[0-9a-f-]{36}\/saida\/[0-9a-f-]{36}\/caminhao-original-[0-9]+\.(jpg|png|webp)$/;
const VARIAVEIS_STORAGE = [
  "STORAGE_S3_ENDPOINT",
  "STORAGE_S3_BUCKET",
  "STORAGE_S3_ACCESS_KEY_ID",
  "STORAGE_S3_SECRET_ACCESS_KEY",
] as const;

export interface ResultadoPurga {
  apagadas: number;
  falhas: number;
}

async function apagarUma(chave: string): Promise<boolean> {
  if (!CHAVE_ORIGINAL.test(chave)) return false;
  const { error } = await createAdminClient().storage.from(BUCKET).remove([chave]);
  if (error) {
    logger.warn({ err: error }, "[lgpd.purga] objeto não apagado; fica na fila");
    return false;
  }
  await adminSql()`delete from public.foto_original_purga where chave = ${chave}`;
  return true;
}

export async function purgarFotosOriginais(lote: number = LOTE_PADRAO): Promise<ResultadoPurga> {
  const total: ResultadoPurga = { apagadas: 0, falhas: 0 };
  const falharam = new Set<string>();
  for (;;) {
    const linhas = await adminSql()<{ chave: string }[]>`select chave from public.foto_original_purga order by criado_em, chave limit ${lote + falharam.size}`;
    const novas = linhas.map((l) => l.chave).filter((k) => !falharam.has(k));
    if (novas.length === 0) break;
    for (const chave of novas) {
      if (await apagarUma(chave)) total.apagadas += 1;
      else {
        falharam.add(chave);
        total.falhas += 1;
      }
    }
  }
  return total;
}

/**
 * Só no servidor de verdade (nunca no `next build`) e com TODA a configuração presente: as 4 variáveis do
 * armazenamento e a URL do banco. Faltou uma → não roda (nem tenta de novo).
 */
export function deveRodarPurga(env: Readonly<Record<string, string | undefined>>): boolean {
  return (
    env.NEXT_PHASE !== "phase-production-build" &&
    VARIAVEIS_STORAGE.every((k) => Boolean(env[k])) &&
    Boolean(env.DATABASE_URL_ADMIN || env.NEON_DATABASE_URL)
  );
}

/**
 * Chamado no arranque: nunca derruba o servidor; registra só a contagem (sem as chaves). Erro ou objeto
 * recusado → nova tentativa em 5 min, até completar 2 h desde o arranque; fila vazia sem falha → para.
 */
export async function purgarFotosOriginaisNoArranque(inicio: number = Date.now()): Promise<void> {
  let terminou = false;
  try {
    const r = await purgarFotosOriginais();
    if (r.apagadas > 0 || r.falhas > 0) logger.info(r, "[lgpd.purga] fotos originais sem estampa apagadas");
    terminou = r.falhas === 0;
  } catch (err) {
    logger.warn({ err }, "[lgpd.purga] não rodou; tenta de novo em 5 min");
  }
  if (!terminou && Date.now() + INTERVALO_TENTATIVA_MS - inicio <= JANELA_TENTATIVAS_MS) {
    setTimeout(() => void purgarFotosOriginaisNoArranque(inicio), INTERVALO_TENTATIVA_MS);
  }
}
