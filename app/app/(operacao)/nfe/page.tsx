import { getActiveObraId, podeEscrever } from "@/lib/auth";
import {
  listNfes,
  listLigantes,
  listFornecedores,
  listLocaisEntrega,
  countAnexosByNf,
} from "@/lib/nfe/queries";
import { isNfeFilterValue } from "@/lib/nfe/schema";
import { parsePageParam } from "@/lib/domain/pagination";
import { listUsinas } from "@/lib/usina/queries";
import { listTanquesForSelect } from "@/lib/tanque_ligante/queries";
import { NfeListagem } from "./NfeListagem";
import { NfeFormPanel } from "./NfeFormPanel";

/**
 * Tela 4 — NF-e Listagem + Cadastro (T-11 / T-O0).
 *
 * Server Component que busca listas (RLS filtra por obra ativa do cookie)
 * e passa para os Client Components. Revalidação automática após Server
 * Action (revalidatePath no actions.ts).
 *
 * Visual: tela de listagem (ver `DESIGN.md`).
 */
export default async function NfePage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const obraId = await getActiveObraId();
  const page = parsePageParam(searchParams);
  const statusRaw = typeof searchParams.status === "string" ? searchParams.status : "todos";
  const filtro = isNfeFilterValue(statusRaw) ? statusRaw : "todos";
  const status = filtro === "todos" ? undefined : filtro;

  // Busca paralela (cada query usa seu próprio supabase client; sem ganho
  // real com Promise.all, mas fica legível).
  const [{ rows: nfes, total }, ligantes, fornecedores, locais, usinas, tanques] = await Promise.all([
    listNfes(obraId!, { page, status }),
    listLigantes(),
    listFornecedores(),
    listLocaisEntrega(obraId!),
    listUsinas(obraId!),
    listTanquesForSelect(obraId!),
  ]);

  const anexoCount = await countAnexosByNf(nfes.map((n) => n.id));
  const pode = await podeEscrever(obraId);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {/* T-165 f2: gatilho do cadastro no canto superior direito. */}
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">
            Recebimento de Notas Fiscais — Ligantes
          </h1>
          <p className="text-body-sm text-lichen mt-0.5">
            Cadastro e acompanhamento das NF-es de ligantes asfálticos.
          </p>
        </div>
        <NfeFormPanel
          ligantes={ligantes}
          fornecedores={fornecedores}
          locais={locais}
          usinas={usinas}
          tanques={tanques}
        />
      </header>

      <NfeListagem rows={nfes} anexoCount={anexoCount} podeEscrever={pode} page={page} total={total} filtro={filtro} />
    </div>
  );
}
