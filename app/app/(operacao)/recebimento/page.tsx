/**
 * Tela — Recebimento de testemunhos (migration 0245).
 *
 * O laboratório vê os envios destinados ao laboratório dele, de todas as concessões em que atua; o escritório, os da concessão
 * da obra ativa. Quem decide o que cada um lê é o banco.
 */

import Link from "next/link";
import { QuemResolveCadastro } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { ehSoLaboratorio, getActiveObraContext, requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/domain/format";
import type { SituacaoDoEnvio } from "@/lib/domain/testemunho/recebimento";
import { listarEnvios, type EnvioLinha } from "@/lib/testemunho/envio";
import { laboratorioLigado } from "@/lib/testemunho/recebimento";
import { SituacaoEnvio } from "@/components/testemunho/SituacaoEnvio";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

const cartao = "rounded-card bg-section-registry elev-lattice";
/** Envio com peça que não chegou não está encerrado: ela ainda pode ser recebida. */
const GRUPOS: readonly { titulo: string; situacoes: readonly SituacaoDoEnvio[] }[] = [
  { titulo: "A conferir", situacoes: ["despachado", "em_recebimento"] },
  { titulo: "Falta chegar testemunho", situacoes: ["recebido_com_falta", "nao_chegou"] },
  { titulo: "Encerrados", situacoes: ["recebido", "cancelado"] },
];

function Lista({ titulo, envios }: { titulo: string; envios: EnvioLinha[] }) {
  if (envios.length === 0) return null;
  return (
    <section className={`${cartao} p-4 lg:p-5`} aria-label={titulo}>
      <h2 className="font-display text-app-card text-forest-ink">{titulo}</h2>
      <ul className="mt-2 divide-y divide-border-subtle">
        {envios.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div className="min-w-0">
              <Link href={`/recebimento/${e.id}`} className="inline-flex min-h-[44px] items-center text-app-body font-semibold text-forest-ink tnum underline underline-offset-2">
                Envio {e.codigo}
              </Link>
              <p className="text-app-label text-lichen wrap-break-word">
                {formatDate(e.dataEnvio)}. Quem levou: {e.transportadoPor}
                {e.laboratorio && `. Destino: ${e.laboratorio}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {!e.cancelado && (
                <p className="text-app-label text-forest-ink tnum">
                  {e.conferidos} de {e.testemunhos} conferidos
                </p>
              )}
              <SituacaoEnvio situacao={e.situacao} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function RecebimentoPage() {
  const user = await requireUser();
  const soLaboratorio = await ehSoLaboratorio();
  const projetoId = soLaboratorio ? null : (await getActiveObraContext()).projetoId;

  if (!soLaboratorio && !projetoId) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="O recebimento de testemunhos é por concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      </div>
    );
  }

  const lista = await listarEnvios(projetoId);
  const semLaboratorio = soLaboratorio && lista.ok && lista.envios.length === 0 && !(await laboratorioLigado(user.id));
  const cadastros = semLaboratorio ? await cadastrosPendentes(null) : [];

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Recebimento de testemunhos</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">Abra o envio que chegou e confira cada testemunho pelo QR da etiqueta ou pela lista.</p>
      </header>

      {!lista.ok ? (
        <div className={cartao}>
          <ErrorState titulo="Não foi possível carregar os envios" descricao={lista.error} />
        </div>
      ) : semLaboratorio ? (
        <div className={cartao}>
          <EmptyState
            titulo="Seu usuário ainda não tem laboratório"
            descricao="Peça ao administrador para escolher o seu laboratório no cadastro de usuários. Depois disso, os envios destinados a ele aparecem aqui."
            acao={<QuemResolveCadastro pendencias={cadastros} obraId={null} tipo="pessoa_sem_laboratorio" />}
          />
        </div>
      ) : lista.envios.length === 0 ? (
        <div className={cartao}>
          <EmptyState
            titulo="Nenhum envio para receber"
            descricao={soLaboratorio ? "Quando a obra despachar testemunhos para o seu laboratório, o envio aparece aqui." : "Quando a concessão despachar testemunhos, o envio aparece aqui."}
          />
        </div>
      ) : (
        GRUPOS.map((g) => <Lista key={g.titulo} titulo={g.titulo} envios={lista.envios.filter((e) => g.situacoes.includes(e.situacao))} />)
      )}
    </div>
  );
}
