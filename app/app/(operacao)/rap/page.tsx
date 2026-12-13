import { redirect } from "next/navigation";
import { getActiveObraId } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { listPilhas } from "@/lib/pilha/queries";
import { listUsinas } from "@/lib/usina/queries";
import { PilhaWorkspace } from "./PilhaWorkspace";

/**
 * Tela 8 — RAP Mapa (T-19).
 *
 * Server Component. Busca obra ativa + label e lista de pilhas (RLS
 * filtra por tenant+obra). Delega para `<PilhaWorkspace>` que orquestra
 * mapa + lista + form client-side.
 *
 * Revalidação automática após `createPilhaAction` (revalidatePath("/rap")
 * na action) — novo submit refaz a página no servidor.
 *
 * Visual canônico: spec interna (sem `.dc.html` separado para esta tela);
 * layout segue o padrão de NFE/page.tsx adaptado.
 */
export default async function RapPage() {
  const obraId = await getActiveObraId();
  if (!obraId) {
    redirect("/obras");
  }

  // Busca paralela: pilhas (já com join+status) + label da obra + usinas (T-97)
  const [pilhas, obraLabel, usinas] = await Promise.all([
    listPilhas(obraId),
    fetchObraLabel(obraId),
    listUsinas(obraId),
  ]);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <PilhaWorkspace pilhasIniciais={pilhas} obraLabel={obraLabel} usinas={usinas} />
    </div>
  );
}

/**
 * Busca nome da obra para exibição no header.
 *
 * Falha graciosa — se a obra sumir entre o cookie e a query, retornamos
 * o ID truncado como fallback. RLS garante que só vemos obras acessíveis.
 */
async function fetchObraLabel(obraId: string): Promise<string> {
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("obra")
    .select("nome, codigo")
    .eq("id", obraId)
    .maybeSingle();
  if (!data) return obraId.slice(0, 8);
  return data.codigo ? `${data.codigo} — ${data.nome}` : data.nome;
}
