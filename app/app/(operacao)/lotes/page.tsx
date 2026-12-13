import { getActiveObraContext } from "@/lib/auth";
import { listLotes } from "@/lib/lote/queries";
import { isLoteFilterValue } from "@/lib/lote/schema";
import { parsePageParam } from "@/lib/domain/pagination";
import { LoteListagem } from "./LoteListagem";

/**
 * Tela 6 — Usinagem Listagem + Cadastro (T-15 / T-O0).
 *
 * Server Component que busca listas (RLS filtra por obra ativa do cookie)
 * e passa para os Client Components. Revalidação automática após Server
 * Action (revalidatePath no actions.ts).
 *
 * Visual: ver `DESIGN.md`
 * (tela de listagem — "Mesma estrutura de header/formulário/tabela
 * do NF-e, adaptada: colunas Lote, Data, Dosagem, Teor proj./afer., % RAP
 * (tooltip), Massa, Status").
 *
 * Cadeia de rastreabilidade: NF-e origem → Lote (nó atual) → Aplicação →
 * Medição. T-15 cobre a listagem + cadastro; T-16 cobre o detalhe denso
 * (memória de cálculo T-14 + balanço de massa + cadeia horizontal +
 * painel de justificativa).
 *
 * **Misto de escopos:** `lote_usinagem` e `nota_fiscal` filtram por
 * `obra_id` (obra ativa), mas `projeto_dosagem` PERMANECE com `project_id`
 * (catálogo no nível concessão). Por isso `getActiveObraContext()` devolve
 * ambos os IDs.
 *
 * **T-250 4a-b (DECISÃO-80):** o cadastro antigo (ticket digitado, `LoteFormPanel`) saiu:
 * o lote nasce na usina (`/usinas/[id]`, abrir lote) e as saídas (`/saidas`) somam a
 * quantidade. Lotes antigos continuam listados.
 */
export default async function LotesPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const { obraId } = await getActiveObraContext();
  const page = parsePageParam(searchParams);
  const statusRaw = typeof searchParams.status === "string" ? searchParams.status : "todos";
  const filtro = isLoteFilterValue(statusRaw) ? statusRaw : "todos";
  const status = filtro === "todos" ? undefined : filtro;

  const { rows: lotes, total } = await listLotes(obraId, { page, status });

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header>
        <h1 className="font-sans font-bold text-forest-ink text-xl">
          Usinagem
        </h1>
        <p className="text-app-body text-lichen mt-0.5">
          Produção de CBUQ — acompanhamento dos lotes usinados. Para um lote novo, abra o lote na tela da usina.
        </p>
      </header>

      <LoteListagem rows={lotes} page={page} total={total} filtro={filtro} />
    </div>
  );
}
