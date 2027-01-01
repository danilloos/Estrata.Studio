import "server-only";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco } from "@/lib/db/erro";
import type { MaterialPetreoCategoria } from "@/lib/insumo/schema";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import type { DensidadeMedida, DensidadeObraValues, EstadoDensidade, MaterialComDensidade } from "./schema";

const numero = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Materiais ativos do catálogo com a densidade da literatura e as medições da obra. Erro de leitura sobe: a tela não pode dizer "sem medição". */
export async function listDensidades(obraId: string): Promise<MaterialComDensidade[]> {
  const supabase = await createServerClient();
  const [materiais, medidas] = await Promise.all([
    supabase
      .from("material_petreo_padrao")
      .select("id, codigo, nome, categoria, densidade_referencia(estado, valor_t_m3, minimo_t_m3, maximo_t_m3, fonte, fonte_url, observacao)")
      .eq("ativo", true)
      .order("nome"),
    supabase
      .from("densidade_obra")
      .select("id, material_id, estado, valor_t_m3, data, metodo, observacao, criado_por, cancelado_em, cancelamento_motivo")
      .eq("obra_id", obraId)
      .order("data", { ascending: false })
      .order("criado_em", { ascending: false }),
  ]);
  const erro = materiais.error ?? medidas.error;
  if (erro) {
    logger.error({ err: erro }, "[densidade.listDensidades]");
    throw new Error("Não foi possível ler as densidades.");
  }

  const porMaterial = new Map<string, DensidadeMedida[]>();
  for (const d of medidas.data ?? []) {
    const lista = porMaterial.get(d.material_id as string) ?? [];
    lista.push({
      id: d.id as string,
      estado: d.estado as EstadoDensidade,
      valor: Number(d.valor_t_m3),
      data: d.data as string,
      metodo: d.metodo as string,
      observacao: d.observacao as string | null,
      criado_por: d.criado_por as string | null,
      cancelado_em: d.cancelado_em as string | null,
      cancelamento_motivo: d.cancelamento_motivo as string | null,
    });
    porMaterial.set(d.material_id as string, lista);
  }

  return (materiais.data ?? []).map((m) => ({
    id: m.id as string,
    codigo: m.codigo as string,
    nome: m.nome as string,
    categoria: m.categoria as MaterialPetreoCategoria,
    referencias: ((m.densidade_referencia ?? []) as Record<string, unknown>[]).map((r) => ({
      estado: r.estado as EstadoDensidade,
      valor: Number(r.valor_t_m3),
      minimo: numero(r.minimo_t_m3),
      maximo: numero(r.maximo_t_m3),
      fonte: r.fonte as string | null,
      fonte_url: r.fonte_url as string | null,
      observacao: r.observacao as string | null,
    })),
    medidas: porMaterial.get(m.id as string) ?? [],
  }));
}

export async function createDensidadeObra(obraId: string, v: DensidadeObraValues): Promise<{ error?: string }> {
  const [supabase, user] = await Promise.all([createServerClient(), requireUser()]);
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  const { error } = await supabase
    .from("densidade_obra")
    .insert({ ...v, observacao: v.observacao || null, tenant_id: tenantId, obra_id: obraId, criado_por: user.id });
  if (!error) return {};
  logger.warn({ err: error }, "[densidade.createDensidadeObra]");
  return {
    error: mensagemErroBanco(error, {
      rls: "Só o administrador do cliente ou o gestor da obra confirma densidade.",
      padrao: "Não foi possível salvar a densidade. Tente de novo.",
    }),
  };
}
