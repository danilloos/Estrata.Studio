/**
 * Tela — Reserva de códigos e etiquetas de testemunho (migration 0231, DECISÃO-365).
 *
 * O escritório reserva um bloco de códigos, imprime as etiquetas e leva para o campo. Quem reserva: quem escreve na
 * concessão. A lista de "sem uso há mais de 30 dias" e a anulação são só do gestor e do administrador.
 */

import Link from "next/link";
import { ImprimirIcon } from "@/components/icons/acao";
import { getActiveObraContext, podeAnularCodigoTestemunho, podeEscreverConcessao } from "@/lib/auth";
import { DIAS_SEM_USO, agruparLotes, type LoteReserva, type ReservaLinha } from "@/lib/domain/testemunho/reserva";
import { formatDate } from "@/lib/domain/format";
import { listarReservas, listarSemUso } from "@/lib/testemunho/queries";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { AnularCodigo } from "./AnularCodigo";
import { ReservaForm } from "./ReservaForm";

const linkImprimir = "btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]";

function colunasLotes(): DataTableColumn<LoteReserva>[] {
  return [
    { key: "data", header: "Reservado em", accessor: (l) => formatDate(l.reservadoEm) },
    { key: "codigos", header: "Códigos", accessor: (l) => (l.total === 1 ? l.de : `${l.de} a ${l.ate}`) },
    { key: "livres", header: "Livres", align: "right", accessor: (l) => l.livres },
    { key: "usados", header: "Usados", align: "right", accessor: (l) => l.usados },
    { key: "anulados", header: "Anulados", align: "right", accessor: (l) => l.anulados },
    {
      key: "imprimir",
      header: "Etiquetas",
      render: (l) => (
        <Link href={`/etiquetas/testemunho?lote=${l.loteId}`} className={linkImprimir}>
          <ImprimirIcon aria-hidden="true" />
          Imprimir
        </Link>
      ),
    },
  ];
}

function colunasSemUso(): DataTableColumn<ReservaLinha>[] {
  return [
    { key: "codigo", header: "Código", accessor: (r) => r.codigo },
    { key: "data", header: "Reservado em", accessor: (r) => formatDate(r.reservado_em) },
    {
      key: "acoes",
      header: "Ações",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/etiquetas/testemunho?reserva=${r.id}`} className={linkImprimir}>
            <ImprimirIcon aria-hidden="true" />
            Imprimir
          </Link>
          <AnularCodigo reservaId={r.id} codigo={r.codigo} />
        </div>
      ),
    },
  ];
}

export default async function EtiquetasTestemunhoPage() {
  const { projetoId } = await getActiveObraContext();

  if (!projetoId) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="Os códigos de testemunho são por concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      </div>
    );
  }

  const [reserva, anula] = await Promise.all([podeEscreverConcessao(projetoId), podeAnularCodigoTestemunho(projetoId)]);
  const [lotes, semUso] = await Promise.all([listarReservas(projetoId), anula ? listarSemUso(projetoId) : null]);

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header>
        <div className="pill-category inline-block">Testemunho</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Códigos e etiquetas</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Reserve os códigos antes de ir a campo e imprima as etiquetas de 60 × 40 mm. Km, sentido, faixa e data
          se escrevem à mão.
        </p>
      </header>

      {reserva && (
        <section className="rounded-card bg-section-registry elev-lattice p-4 lg:p-5" aria-label="Reservar códigos">
          <ReservaForm />
        </section>
      )}

      <section className="space-y-2" aria-label="Códigos reservados">
        <h2 className="font-display text-app-card text-forest-ink">Reservas</h2>
        {!lotes.ok ? (
          <div className="rounded-card bg-section-registry elev-lattice">
            <ErrorState titulo="Não foi possível carregar as reservas" descricao={lotes.error} />
          </div>
        ) : lotes.linhas.length === 0 ? (
          <div className="rounded-card bg-section-registry elev-lattice">
            <EmptyState
              titulo="Nenhum código reservado ainda"
              descricao={reserva ? "Informe a quantidade acima para reservar e imprimir as primeiras etiquetas." : "Quem reserva é o operador, o gestor ou o administrador."}
            />
          </div>
        ) : (
          <DataTable
            columns={colunasLotes()}
            rows={agruparLotes(lotes.linhas)}
            rowKey={(l) => l.loteId}
            testId="lotes-reserva"
            ariaLabel="Lotes de códigos reservados, com rolagem lateral"
          />
        )}
      </section>

      {semUso && (
        <section className="space-y-2" aria-label="Códigos sem uso">
          <h2 className="font-display text-app-card text-forest-ink">Reservados e sem uso há mais de {DIAS_SEM_USO} dias</h2>
          <p className="text-app-body text-lichen max-w-2xl">
            Confira se a etiqueta foi perdida ou se a peça ainda vai ser marcada. Código anulado nunca é reaproveitado.
          </p>
          {!semUso.ok ? (
            <div className="rounded-card bg-section-registry elev-lattice">
              <ErrorState titulo="Não foi possível carregar a lista" descricao={semUso.error} />
            </div>
          ) : (
            <DataTable
              columns={colunasSemUso()}
              rows={semUso.linhas}
              rowKey={(r) => r.id}
              emptyMessage="Nenhum código parado há mais de 30 dias."
              testId="sem-uso"
              ariaLabel="Códigos reservados sem uso, com rolagem lateral"
            />
          )}
        </section>
      )}
    </div>
  );
}
