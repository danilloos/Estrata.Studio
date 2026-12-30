import "server-only";

import { logger } from "@/lib/logger";
import { notificarPrazoNc } from "@/lib/notifications/templates";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Aviso por e-mail no dia em que o prazo da NC vence (migration 0238). O aplicativo pergunta ao subir e a cada hora; quem
 * decide quem avisar, a partir de que hora e uma vez só por pessoa e prazo é o BANCO (`nc_avisos_prazo_reservar`).
 *
 * O envio só é confirmado depois que o provedor aceita: o que falhou volta na hora seguinte. Se o processo cair entre o
 * aceite e a confirmação, a pessoa pode receber o mesmo aviso duas vezes; o contrário (não receber) seria pior.
 *
 * O carimbo da volta completa alimenta o alarme de `/api/rotinas`. Nunca lança; registra só contagens.
 */

type Aviso = {
  tarefa_id: string;
  user_id: string;
  prazo: string;
  vence_hoje: boolean;
  numero: string | null;
  titulo: string;
  nome: string | null;
  email: string;
  responsavel: boolean;
};

const INTERVALO_MS = 60 * 60 * 1000;

let temporizador: ReturnType<typeof setInterval> | null = null;
let rodando = false;

/** Só em produção (cópia de desenvolvimento não manda e-mail a ninguém), fora do `next build` e com banco configurado. */
export function deveRodarAvisoPrazo(env: Readonly<Record<string, string | undefined>>): boolean {
  return (
    env.NODE_ENV === "production" &&
    env.NEXT_PHASE !== "phase-production-build" &&
    Boolean(env.DATABASE_URL_ADMIN || env.NEON_DATABASE_URL)
  );
}

export async function avisarPrazosNc(): Promise<{ enviados: number; falhas: number } | null> {
  if (rodando) return null;
  rodando = true;
  try {
    const sql = adminSql();
    const avisos = (await sql`
      select tarefa_id, user_id, prazo::text as prazo, vence_hoje, numero, titulo, nome, email, responsavel
        from public.nc_avisos_prazo_reservar()`) as unknown as Aviso[];
    let enviados = 0;
    let falhas = 0;
    for (const a of avisos) {
      try {
        const aceito = await notificarPrazoNc({
          email: a.email,
          nome: a.nome ?? "",
          numero: a.numero ?? "sem número",
          titulo: a.titulo,
          prazo: a.prazo,
          venceHoje: a.vence_hoje,
          responsavel: a.responsavel,
          tarefaId: a.tarefa_id,
        });
        if (!aceito) {
          falhas += 1;
          continue;
        }
        await sql`select public.nc_aviso_prazo_confirmar(${a.tarefa_id}::uuid, ${a.user_id}::uuid, ${a.prazo}::date)`;
        enviados += 1;
      } catch (err) {
        falhas += 1;
        logger.warn({ err }, "[nc] aviso de prazo não saiu; tenta de novo na próxima hora");
      }
    }
    await sql`select public.nc_aviso_prazo_concluir(${enviados}::int, ${falhas}::int)`;
    if (falhas > 0) logger.error({ enviados, falhas }, "[nc] avisos de prazo com falha de envio");
    else if (enviados > 0) logger.info({ enviados }, "[nc] avisos de prazo enviados");
    return { enviados, falhas };
  } catch (err) {
    logger.error({ err }, "[nc] rotina do aviso de prazo não rodou; tenta de novo na próxima hora");
    return null;
  } finally {
    rodando = false;
  }
}

/** Chamado no arranque: dispara agora e a cada hora. Chamar de novo não cria outro temporizador. */
export function iniciarAvisoPrazo(): void {
  if (temporizador) return;
  void avisarPrazosNc();
  temporizador = setInterval(() => void avisarPrazosNc(), INTERVALO_MS);
  (temporizador as { unref?: () => void }).unref?.();
}

/** Só para testes. */
export function reiniciarAvisoPrazoParaTeste(): void {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
  rodando = false;
}
