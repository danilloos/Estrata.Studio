/**
 * Tela — Amostras (migration 0254): do registro na coleta à chegada no laboratório.
 *
 * O laboratório vê as destinadas a ele, de todas as concessões em que atua; os outros, as da concessão da obra ativa.
 */

import Link from "next/link";
import { QuemResolveCadastro } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { ehSoLaboratorio, getActiveObraContext, podeRegistrarAmostra, requireUser } from "@/lib/auth";
import { listarAmostras, type AmostraLinha } from "@/lib/amostra_campo/queries";
import { MATERIAL_ROTULO, rotuloOrigem, type SituacaoAmostra } from "@/lib/domain/amostra/amostra";
import { semAcento } from "@/lib/domain/format";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { laboratorioLigado } from "@/lib/testemunho/recebimento";
import { SeloAmostra } from "@/components/amostra/SeloAmostra";
import { EnviarArquivoIcon, NovoIcon } from "@/components/icons/acao";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { inputCls } from "@/components/ui/inputCls";
import { LerQrAmostra } from "./LerQrAmostra";

const cartao = "rounded-card bg-section-registry elev-lattice";
const botao = "btn btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]";
/** As listas de amostra já recebida ou encerrada só crescem: a busca acha as antigas. */
const POR_GRUPO = 50;

const GRUPOS: readonly { titulo: string; situacoes: readonly SituacaoAmostra[] }[] = [
  { titulo: "Esperam decisão do gestor", situacoes: ["aguarda_decisao"] },
  { titulo: "Esperam envio", situacoes: ["registrada"] },
  { titulo: "A caminho do laboratório", situacoes: ["enviada"] },
  { titulo: "Recebidas", situacoes: ["recebida"] },
  { titulo: "Encerradas", situacoes: ["nova_amostra", "cancelada"] },
];

function Lista({ titulo, amostras }: { titulo: string; amostras: AmostraLinha[] }) {
  if (amostras.length === 0) return null;
  return (
    <section className={`${cartao} p-4 lg:p-5`} aria-label={titulo}>
      <h2 className="font-display text-app-card text-forest-ink">
        {titulo} ({amostras.length})
      </h2>
      <ul className="mt-2 divide-y divide-border-subtle">
        {amostras.slice(0, POR_GRUPO).map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div className="min-w-0">
              <Link href={`/amostras/${a.id}`} className="inline-flex min-h-[44px] items-center text-app-body font-semibold text-forest-ink tnum underline underline-offset-2">
                {a.codigo}
              </Link>
              <p className="text-app-label text-lichen wrap-break-word">
                {MATERIAL_ROTULO[a.material]}. {rotuloOrigem(a.material, a.origem)}: {a.local}. Colhida em {dataHora(a.colhidaEm)}
              </p>
              <p className="text-app-label text-lichen wrap-break-word">{[a.obra, a.laboratorio && `Destino: ${a.laboratorio}`, a.envioCodigo && `Envio ${a.envioCodigo}`].filter(Boolean).join(". ")}</p>
            </div>
            <SeloAmostra situacao={a.situacao} />
          </li>
        ))}
      </ul>
      {amostras.length > POR_GRUPO && <p className="mt-2 text-app-label text-lichen">Aparecem as {POR_GRUPO} mais novas. Use a busca para achar as outras.</p>}
    </section>
  );
}

export default async function AmostrasPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const { busca } = await props.searchParams;
  const texto = typeof busca === "string" ? busca.trim() : "";
  const soLaboratorio = await ehSoLaboratorio();
  const contexto = soLaboratorio ? null : await getActiveObraContext();

  if (contexto && !contexto.projetoId) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="As amostras são por concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      </div>
    );
  }

  const [lista, registra] = await Promise.all([
    listarAmostras(contexto?.projetoId ?? null),
    contexto ? podeRegistrarAmostra(contexto.obraId) : laboratorioLigado(user.id).then(Boolean),
  ]);
  const cadastros = soLaboratorio && !registra ? await cadastrosPendentes(null) : [];
  const todas = lista.ok ? lista.amostras : [];
  const termo = semAcento(texto);
  const achadas = termo ? todas.filter((a) => semAcento(`${a.codigo} ${a.local} ${a.obra ?? ""} ${a.envioCodigo ?? ""}`).includes(termo)) : todas;

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Amostras</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            {soLaboratorio ? "Abra a amostra que chegou, registre como ela chegou e abra a ficha de cada ensaio." : "Registre a amostra na coleta, cole a etiqueta e envie ao laboratório com a guia."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LerQrAmostra amostras={todas.map((a) => ({ id: a.id, codigo: a.codigo }))} />
          {registra && !soLaboratorio && todas.some((a) => a.situacao === "registrada") && (
            <Link href="/amostras/envios/nova" className={`${botao} btn-outline`}>
              <EnviarArquivoIcon aria-hidden="true" />
              Enviar ao laboratório
            </Link>
          )}
          {registra && (
            <Link href="/amostras/nova" className={`${botao} btn-fill`}>
              <NovoIcon aria-hidden="true" />
              Registrar amostra
            </Link>
          )}
        </div>
      </header>

      {!lista.ok ? (
        <div className={cartao}>
          <ErrorState titulo="Não foi possível carregar as amostras" descricao={lista.error} />
        </div>
      ) : todas.length === 0 ? (
        <div className={cartao}>
          {soLaboratorio && !registra ? (
            <EmptyState
              titulo="Seu usuário ainda não tem laboratório"
              descricao="Peça ao administrador para escolher o seu laboratório no cadastro de usuários. Depois disso, as amostras destinadas a ele aparecem aqui."
              acao={<QuemResolveCadastro pendencias={cadastros} obraId={null} tipo="pessoa_sem_laboratorio" />}
            />
          ) : (
            <EmptyState
              titulo="Nenhuma amostra registrada"
              descricao={soLaboratorio ? "As amostras destinadas ao seu laboratório aparecem aqui assim que a obra registra a coleta." : "A primeira amostra registrada nesta concessão aparece aqui."}
            />
          )}
        </div>
      ) : (
        <>
          <form role="search" className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-60 max-w-md">
              <label htmlFor="busca" className="block text-app-label font-semibold text-lichen mb-1.5">
                Buscar por código, local, obra ou envio
              </label>
              <input id="busca" name="busca" type="search" defaultValue={texto} className={`${inputCls(false)} min-h-[44px]`} />
            </div>
            <button type="submit" className={`${botao} btn-outline`}>
              Buscar
            </button>
          </form>
          {achadas.length === 0 && <p className="text-app-body text-lichen">Nenhuma amostra com esse texto.</p>}
          {GRUPOS.map((g) => (
            <Lista key={g.titulo} titulo={g.titulo} amostras={achadas.filter((a) => g.situacoes.includes(a.situacao))} />
          ))}
        </>
      )}
    </div>
  );
}
