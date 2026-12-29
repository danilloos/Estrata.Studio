/**
 * Tela — Conferência de um envio no laboratório (migration 0245). Fica em `(concessao)`: quem só é laboratório não tem obra
 * ativa. Quem não recebe (papel de consulta) vai para a página do envio.
 */

import { notFound, redirect } from "next/navigation";
import { podeReceberRemessa, requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/domain/format";
import { contagemDoRecebimento, situacaoDoEnvio } from "@/lib/domain/testemunho/recebimento";
import { lerRecebimento } from "@/lib/testemunho/recebimento";
import { SituacaoEnvio } from "@/components/testemunho/SituacaoEnvio";
import { BackLink } from "@/components/ui/BackLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { ConferirPecas } from "./ConferirPecas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ReceberEnvioPage(props: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const r = await lerRecebimento(id);
  if (!r.ok) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <ErrorState titulo="Não foi possível carregar o envio" descricao={r.error} />
      </div>
    );
  }
  const e = r.envio;
  if (!e) notFound();
  if (!(await podeReceberRemessa(e.projetoId))) redirect(`/sondagens/testemunho/envios/${e.id}`);
  const c = contagemDoRecebimento(e.pecas.map((p) => p.registros[0]?.situacao));

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/recebimento" label="Recebimento de testemunhos" />
      <header className="space-y-1">
        <h1 className="font-display text-app-h1 text-forest-ink">Conferir envio {e.codigo}</h1>
        <SituacaoEnvio situacao={situacaoDoEnvio(e.cancelado, c)} />
        <p className="text-app-body text-lichen wrap-break-word">
          Enviado em {formatDate(e.dataEnvio)}. Quem levou: {e.transportadoPor}
        </p>
        {e.observacao && <p className="text-app-body text-forest-ink wrap-break-word">Observação do envio: {e.observacao}</p>}
      </header>

      {e.cancelado ? (
        <p role="status" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text">
          Este envio foi cancelado pela obra. Não confira as peças dele. Se elas chegaram, avise a obra.
        </p>
      ) : (
        <>
          <p className="text-app-body font-semibold text-forest-ink tnum">
            {c.conferidos} de {c.total} testemunhos conferidos
            {c.naoChegaram > 0 && `. Não chegaram: ${c.naoChegaram}`}
          </p>
          <ConferirPecas envioId={e.id} pecas={e.pecas} />
        </>
      )}
    </div>
  );
}
