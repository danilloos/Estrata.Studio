import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { camadaSubleito, cbrDoSubleito, dataDoFuro, resumoNa, type CbrSubleito } from "@/lib/domain/sondagem/resumo";
import { carregarFurosPerfil } from "./perfil_queries";
import { listEnsaiosPorCamadas } from "./ensaios";
import { numerificar } from "./queries";
import type { ResumoFuro } from "./schema";

/**
 * Leitura do balão do furo no mapa (DECISÃO-128, T-281): cabeçalho, perfil compacto,
 * nível d'água e CBR do subleito. Pelo client RLS; `null` = furo inexistente ou
 * invisível ao usuário. Falha na leitura dos ensaios vira `cbr: { estado: "falhou" }`
 * e não derruba o resumo.
 */

const COLUNAS = "projeto_id, codigo, tipo, rodovia, km, prof_final_m, data_fim, data_inicio, data_documento, executora";

async function cbrDaCamada(camadaId: string): Promise<CbrSubleito> {
  const { porCamada, falhou } = await listEnsaiosPorCamadas([camadaId]);
  if (falhou) return { estado: "falhou" };
  const e = cbrDoSubleito(porCamada.get(camadaId) ?? []);
  if (!e) return { estado: "sem_ensaio" };
  return {
    estado: "ok",
    valor: e.resultado_valor as number | string,
    unidade: e.resultado_unidade ?? "%",
    data: e.data,
    camada: camadaId,
  };
}

export async function carregarResumoFuro(id: string): Promise<ResumoFuro | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("sondagem").select(COLUNAS).eq("id", id).is("excluido_em", null).maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[sondagem.carregarResumoFuro]");
    return null;
  }
  const s = numerificar(data as Record<string, unknown>);

  const perfil = await carregarFurosPerfil(s.projeto_id as string, { ids: [id] });
  const furo = perfil.furos.find((f) => f.id === id);
  const detalhe = perfil.detalhes[id];
  if (!furo || !detalhe) return null;

  const camada = camadaSubleito(detalhe.camadas);
  const cbr: CbrSubleito = camada ? await cbrDaCamada(camada.id as string) : { estado: "sem_subleito" };

  return {
    codigo: s.codigo as string,
    tipo: s.tipo as ResumoFuro["tipo"],
    rodovia: (s.rodovia as string | null) ?? null,
    km: typeof s.km === "number" ? s.km : null,
    profundidadeM: s.prof_final_m as number,
    data: dataDoFuro({
      data_fim: (s.data_fim as string | null) ?? null,
      data_inicio: (s.data_inicio as string | null) ?? null,
      data_documento: (s.data_documento as string | null) ?? null,
    }),
    executora: (s.executora as string | null) ?? null,
    nCamadas: detalhe.camadas.length,
    na: resumoNa(furo.naProf, detalhe.na),
    cbr,
    detalhe,
    unidades: perfil.unidades,
  };
}
