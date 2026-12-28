import "server-only";

import { logger } from "@/lib/logger";
import { notificarResumoSemanalNc, type ItemResumoNc } from "@/lib/notifications/templates";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Resumo semanal de NC por e-mail para quem só acompanha a obra (migration 0243). Mesmo desenho de `aviso_prazo.ts`: o
 * aplicativo pergunta ao subir e a cada hora, e o BANCO decide quem recebe, a partir de quando e uma vez por semana
 * (`nc_resumos_semanais_reservar`). Só confirma depois que o provedor aceita; o que falhou volta na hora seguinte.
 * Nunca lança; registra só contagens.
 */

type Resumo = { user_id: string; semana: string; nome: string | null; email: string; itens: ItemResumoNc[] };

const INTERVALO_MS = 60 * 60 * 1000;

let temporizador: ReturnType<typeof setInterval> | null = null;
let rodando = false;

export async function enviarResumosSemanaisNc(): Promise<{ enviados: number; falhas: number } | null> {
  if (rodando) return null;
  rodando = true;
  try {
    const sql = adminSql();
    const resumos = (await sql`
      select user_id, semana::text as semana, nome, email, itens
        from public.nc_resumos_semanais_reservar()`) as unknown as Resumo[];
    let enviados = 0;
    let falhas = 0;
    for (const r of resumos) {
      try {
        const aceito = await notificarResumoSemanalNc({ email: r.email, nome: r.nome ?? "", semana: r.semana, itens: r.itens });
        if (!aceito) {
          falhas += 1;
          continue;
        }
        await sql`select public.nc_resumo_semanal_confirmar(${r.user_id}::uuid, ${r.semana}::date)`;
        enviados += 1;
      } catch (err) {
        falhas += 1;
        logger.warn({ err }, "[nc] resumo semanal não saiu; tenta de novo na próxima hora");
      }
    }
    await sql`select public.nc_resumo_semanal_concluir(${enviados}::int, ${falhas}::int)`;
    if (falhas > 0) logger.error({ enviados, falhas }, "[nc] resumos semanais com falha de envio");
    else if (enviados > 0) logger.info({ enviados }, "[nc] resumos semanais enviados");
    return { enviados, falhas };
  } catch (err) {
    logger.error({ err }, "[nc] rotina do resumo semanal não rodou; tenta de novo na próxima hora");
    return null;
  } finally {
    rodando = false;
  }
}

/** Chamado no arranque: dispara agora e a cada hora. Chamar de novo não cria outro temporizador. */
export function iniciarResumoSemanal(): void {
  if (temporizador) return;
  void enviarResumosSemanaisNc();
  temporizador = setInterval(() => void enviarResumosSemanaisNc(), INTERVALO_MS);
  (temporizador as { unref?: () => void }).unref?.();
}

/** Só para testes. */
export function reiniciarResumoSemanalParaTeste(): void {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
  rodando = false;
}
