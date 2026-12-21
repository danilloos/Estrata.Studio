import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { ObraDeArteLinha } from "./schema";

export type ListaObrasDeArte = { ok: true; obras: ObraDeArteLinha[] } | { ok: false };

interface LinhaBanco {
  id: string;
  rodovia: string;
  uf: string;
  tipo: string;
  nome: string | null;
  km_inicial: number | string;
  km_final: number | string;
  extensao_m: number | string | null;
}

/** Obras de arte da concessão, por rodovia, UF e km inicial. Leitura direta pela RLS: o banco decide o que o usuário vê. */
export async function listarObrasDeArte(projetoId: string): Promise<ListaObrasDeArte> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra_arte")
    .select("id, rodovia, uf, tipo, nome, km_inicial, km_final, extensao_m")
    .eq("projeto_id", projetoId)
    .order("rodovia")
    .order("uf")
    .order("km_inicial");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[cadastro.listarObrasDeArte]");
    return { ok: false };
  }
  return {
    ok: true,
    obras: (data as unknown as LinhaBanco[]).map((o) => ({
      id: o.id,
      rodovia: o.rodovia,
      uf: o.uf,
      tipo: o.tipo,
      nome: o.nome,
      kmInicial: Number(o.km_inicial),
      kmFinal: Number(o.km_final),
      extensaoM: o.extensao_m == null ? null : Number(o.extensao_m),
    })),
  };
}
