import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { ensaiosDaAmostra } from "@/lib/domain/sondagem/laboratorio";
import { rotuloCamada } from "./ensaios";
import type { LabForm } from "./schema";

/**
 * Aba LAB da importação → ensaios comuns ligados à camada (SPECS §Sondagens §3.7, §11, T-195).
 * O ensaio é da concessão: `obra_id` só registra a obra de lançamento (RLS do ensaio =
 * membro do projeto, `user_has_obra`). Idempotente por (camada, tipo): reimportar não duplica
 * nem sobrescreve o que já foi lançado — corrigir um resultado é pela tela de ensaios.
 * Tudo pelo client RLS: a camada e a sondagem precisam estar visíveis ao usuário.
 */

export type ResultadoLab = { ok: true; criados: number; existentes: number } | { ok: false; error: string };

const FALHA = "Falha ao gravar os ensaios de laboratório do furo.";

/** `ensaio.data` é timestamptz: data pura vira meio-dia de Brasília (00:00 UTC cairia no dia anterior). */
const comoInstante = (dia: string) => `${dia}T12:00:00-03:00`;

interface Camada {
  id: string;
  amostra_codigo: string | null;
  prof_de_m: number | string;
  prof_ate_m: number | string;
  descricao: string | null;
}

export async function gravarLabDoFuro(sondagemId: string, obraId: string, lab: LabForm[]): Promise<ResultadoLab> {
  if (lab.length === 0) return { ok: true, criados: 0, existentes: 0 };
  const supabase = await createServerClient();
  const user = await requireUser();

  const { data: s } = await supabase
    .from("sondagem")
    .select("tenant_id, codigo, data_inicio, data_documento")
    .eq("id", sondagemId)
    .maybeSingle();
  if (!s) return { ok: false, error: "Sondagem não encontrada ou sem permissão." };

  const rc = await supabase
    .from("sondagem_camada")
    .select("id, amostra_codigo, prof_de_m, prof_ate_m, descricao")
    .eq("sondagem_id", sondagemId);
  if (rc.error) {
    logger.warn({ err: rc.error }, "[sondagem.gravarLabDoFuro] camadas");
    return { ok: false, error: FALHA };
  }
  const camadas = (rc.data ?? []) as Camada[];
  const porAmostra = new Map(camadas.filter((c) => c.amostra_codigo).map((c) => [c.amostra_codigo!, c]));
  const semCamada = lab.find((l) => !porAmostra.has(l.amostra_codigo));
  if (semCamada) return { ok: false, error: `Amostra "${semCamada.amostra_codigo}" sem camada gravada no furo ${s.codigo}.` };

  const re = await supabase
    .from("ensaio")
    .select("ref_id, tipo")
    .eq("ref_tipo", "sondagem_camada")
    .in("ref_id", [...new Set(lab.map((l) => porAmostra.get(l.amostra_codigo)!.id))]);
  if (re.error) {
    logger.warn({ err: re.error }, "[sondagem.gravarLabDoFuro] ensaios existentes");
    return { ok: false, error: FALHA };
  }
  const ja = new Set(((re.data ?? []) as { ref_id: string; tipo: string }[]).map((e) => `${e.ref_id}|${e.tipo}`));

  let existentes = 0;
  const novos = lab.flatMap((l) => {
    const c = porAmostra.get(l.amostra_codigo)!;
    const rotulo = rotuloCamada({
      codigo: s.codigo as string,
      prof_de_m: Number(c.prof_de_m),
      prof_ate_m: Number(c.prof_ate_m),
      descricao: c.descricao,
    });
    return ensaiosDaAmostra(l).flatMap((e) => {
      const chave = `${c.id}|${e.tipo}`;
      if (ja.has(chave)) {
        existentes++;
        return [];
      }
      ja.add(chave);
      const dia = (l.data_ensaio ?? s.data_inicio ?? s.data_documento) as string | null;
      return [{
        tenant_id: s.tenant_id,
        obra_id: obraId,
        familia: e.familia,
        etapa: e.etapa,
        ref_tipo: "sondagem_camada",
        ref_id: c.id,
        ref_label: rotulo,
        tipo: e.tipo,
        norma: e.norma ?? null,
        resultado: e.resultado,
        laboratorio: l.laboratorio ?? null,
        data: dia ? comoInstante(dia) : new Date().toISOString(),
        criado_por: user.id,
      }];
    });
  });
  if (novos.length === 0) return { ok: true, criados: 0, existentes };

  const { error } = await supabase.from("ensaio").insert(novos);
  if (error) {
    logger.warn({ err: error, sondagemId }, "[sondagem.gravarLabDoFuro] insert");
    return { ok: false, error: mensagemErroBanco(error, { padrao: FALHA }) };
  }
  return { ok: true, criados: novos.length, existentes };
}
