import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { exigirVerRelatorios, getActiveObraContext, requireUser, resolveUserContext, podeEscrever, ehSoLaboratorio } from "@/lib/auth";
import { listObrasLaboratorio } from "@/lib/ficha/laboratorio";
import { createServerClient } from "@/lib/supabase-server";
import { ehValidadorFicha } from "@/lib/ficha/status";
import { listFichas } from "@/lib/ficha/queries";
import { parseFichaFilters, FICHA_FILTERS_DEFAULT } from "@/lib/ficha/schema";
import { categoriaDaUrl } from "@/lib/ficha/categorias";
import { MoldagensSecao } from "../concreto/MoldagensSecao";
import { FichasListagem } from "./FichasListagem";
import { NovaFichaLink } from "./NovaFichaLink";

/**
 * Tela — Fichas de Ensaios (T-40.0).
 *
 * Server Component que busca listas (RLS filtra por obra ativa do cookie) e
 * passa para os Client Components. Revalidação automática após as Server Actions
 * de ficha (revalidatePath nas actions).
 *
 * Espelha padrão de `(operacao)/ensaios/page.tsx` (T-23):
 * - `getActiveObraContext()` retorna `{ obraId, projetoId }` (obra ativa cookie)
 * - `listFichas(obraId, filters)` retorna `FichaListRow[]`
 * - URL searchParams → `parseFichaFilters()` → filtros server-side
 *
 * Visual: form expansível acima da DataTable. Catálogo FE17 deep-spec
 * alimenta o form dinâmico (campos por spec). Para FEs não catalogados,
 * UI renderiza campos genéricos (jsonb livre).
 *
 * **Categorias:** `?categoria=asfalto|concreto|solos` (Todas é o padrão). Em Concreto a tela mostra antes
 * a seção "Moldagens" (`../concreto/MoldagensSecao`); `/concreto` redireciona para cá.
 *
 * **Filtro de status:** vindo da URL (?status=validado) ou via
 * SegmentedControl client-side (FichasListagem). Quando a URL traz filtro,
 * repassamos para a listagem que mescla com o estado local.
 */
export default async function FichasPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const parsed = searchParams
    ? parseFichaFilters(searchParams)
    : FICHA_FILTERS_DEFAULT;
  // Categoria (`?categoria=`) ou o `?familia=` antigo. A lista vem inteira do banco e a categoria filtra no navegador:
  // trocar de categoria não pode esconder ficha, e "Todas" é o padrão (a fila "Aguardando validação" vê todas).
  const categoriaParam = searchParams?.categoria;
  const { categoria, subgrupo } = categoriaDaUrl(
    (Array.isArray(categoriaParam) ? categoriaParam[0] : categoriaParam) ?? null,
    parsed.familia
  );
  const filters = { ...parsed, familia: null };
  // `?canceladas=1` troca a lista de moldagens pela das canceladas (a lista normal as esconde).
  const verCanceladas = searchParams?.canceladas === "1";
  // Só a categoria Concreto traz as moldagens. A troca de categoria no navegador navega para `/fichas?categoria=...`
  // (router.push): o servidor roda de novo e a seção entra ou sai, sem busca por conta do cliente.
  const verConcreto = categoria === "concreto";

  // 0227: o laboratório cai numa lista só, com todas as fichas da concessão dele (a RLS limita), o nome da obra
  // numa coluna e o filtro por obra. Sem obra ativa; sem fila de validação nem devolução em lote.
  if (await ehSoLaboratorio()) {
    const [fichas, obras, cadastros] = await Promise.all([listFichas(null, filters), listObrasLaboratorio(), cadastrosPendentes(null)]);
    return (
      <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-app-h1 text-forest-ink">Fichas de ensaios</h1>
            <p className="text-app-body text-lichen mt-0.5">Fichas das obras da sua concessão. Abra uma ficha nova ou continue as em preenchimento.</p>
          </div>
          {obras.length > 0 && <NovaFichaLink />}
        </header>
        {/* A entrada do laboratório é esta lista: ele não tem página inicial. */}
        <CadastrosPendentes pendencias={cadastros} obraId={null} titulo="Cadastros que faltam" />
        <FichasListagem rows={fichas} categoria={categoria} subgrupoInicial={subgrupo} initialFilters={filters} obrasLaboratorio={obras}>
          {verConcreto && <MoldagensSecao projetoId={null} soLab canceladas={verCanceladas} />}
        </FichasListagem>
      </div>
    );
  }

  // P-04: fichas são "Ver relatórios" — fiscal da usina e apontador voltam para /home.
  await exigirVerRelatorios();
  const { obraId, projetoId } = await getActiveObraContext();

  // T-234: quem devolve para correção é quem valida (admin ou gestor da obra).
  const user = await requireUser();
  const supabase = await createServerClient();
  const [fichas, userCtx, escreve] = await Promise.all([
    listFichas(obraId, filters),
    resolveUserContext(supabase, user.id, obraId),
    podeEscrever(),
  ]);
  const podeDevolver = escreve && ehValidadorFicha(userCtx);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {/* T-165 f2: gatilho do cadastro no canto superior direito. */}
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">
            Fichas de ensaios
          </h1>
          <p className="text-app-body text-lichen mt-0.5">
            Registros laboratoriais por ensaio normatizado — caracterização,
            dosagem e controle estatístico (CEP).
          </p>
        </div>
        <NovaFichaLink />
      </header>

      <FichasListagem rows={fichas} categoria={categoria} subgrupoInicial={subgrupo} initialFilters={filters} podeDevolver={podeDevolver}>
        {verConcreto && <MoldagensSecao projetoId={projetoId} soLab={false} canceladas={verCanceladas} />}
      </FichasListagem>
    </div>
  );
}
