import Link from "next/link";
import { getActiveObraContext, podeAbrirLote, podeFiscalizarUsina, podeVerRelatorios } from "@/lib/auth";
import { NovoIcon } from "@/components/icons/acao";
import { listUsinas } from "@/lib/usina/queries";
import { massaDosLotes } from "@/lib/lote/escopo";
import { listLotes } from "@/lib/lote/queries";
import { situacoesLaboratorioDosLotes } from "@/lib/lote/detalhe/media";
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
  const massas = await massaDosLotes(
    obraId,
    lotes.map((l) => l.id)
  );

  // Campo: o fiscal da usina (sem relatórios) vê a situação do laboratório de cada lote da página, em UMA leitura
  // para todos (só a palavra chega ao navegador). Quem vê relatórios não muda; o apontador não recebe nada.
  const verRelatorios = await podeVerRelatorios(obraId);
  const situacoes =
    !verRelatorios && (await podeFiscalizarUsina(obraId))
      ? Object.fromEntries(
          await situacoesLaboratorioDosLotes(
            obraId,
            lotes.map((l) => l.id)
          )
        )
      : undefined;

  // DECISÃO-456: o fiscal da usina não tem Usinas no menu; o caminho para abrir o lote sai daqui.
  const usinas = await listUsinas(obraId);
  const abre = await Promise.all(usinas.map((u) => podeAbrirLote(u.id)));
  const usinasParaAbrir = usinas.filter((_, i) => abre[i]);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
        <h1 className="font-display text-app-h1 text-forest-ink">
          Usinagem
        </h1>
        <p className="text-app-body text-lichen mt-0.5">
          Produção de CBUQ — acompanhamento dos lotes usinados. Para um lote novo, abra o lote na tela da usina.
        </p>
        </div>
        {usinasParaAbrir.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {usinasParaAbrir.map((u) => (
              <Link key={u.id} href={`/usinas/${u.id}`} className="btn btn-sm btn-fill inline-flex min-h-11 items-center gap-2">
                <NovoIcon width={20} height={20} />
                Abrir lote em {u.nome}
              </Link>
            ))}
          </div>
        )}
      </header>

      <LoteListagem rows={lotes} massas={massas} page={page} total={total} filtro={filtro} situacoesLaboratorio={situacoes} />
    </div>
  );
}
