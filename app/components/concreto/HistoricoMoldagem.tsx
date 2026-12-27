import { descreverMudanca, type RegistroHistorico } from "@/lib/domain/concreto/divergencia";
import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";

const quando = (iso: string) => formatTimestamp(iso, FUSO_PADRAO) ?? iso;
const quem = (nome: string | null) => nome ?? "Usuário não identificado";

/** Histórico da moldagem: quando, quem, o motivo e o que mudou (de → para), do mais novo ao mais antigo. Sem registro, nada. */
export function HistoricoMoldagem({ registros }: { registros: readonly RegistroHistorico[] }) {
  if (registros.length === 0) return null;
  return (
    <section aria-labelledby="titulo-historico" className="space-y-3" data-testid="historico-moldagem">
      <h2 id="titulo-historico" className="font-display text-app-card text-forest-ink">
        Histórico
      </h2>
      <ul className="space-y-3">
        {registros.map((r, i) => (
          <li key={`${r.feito_em}-${i}`} className="bg-paper rounded-md border border-subtle p-4 space-y-1" data-testid="historico-item">
            <p className="text-app-label text-lichen">
              {quando(r.feito_em)} · {quem(r.feito_por)}
            </p>
            <ul className="text-app-body text-forest-ink">
              {descreverMudanca(r).map((linha) => (
                <li key={linha} className="break-words">
                  {linha}
                </li>
              ))}
            </ul>
            <p className="text-app-body text-forest-ink break-words">Motivo: {r.motivo}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Aviso no topo da moldagem cancelada: motivo, quem e quando. */
export function MoldagemCancelada({ motivo, por, em }: { motivo: string; por: string | null; em: string }) {
  return (
    <div role="status" className="rounded-md border border-subtle bg-paper p-4 space-y-1" data-testid="moldagem-cancelada">
      <p className="font-semibold text-forest-ink">Moldagem cancelada</p>
      <p className="text-app-body text-forest-ink break-words">Motivo: {motivo}</p>
      <p className="text-app-label text-lichen">
        {quem(por)} · {quando(em)}. Ela não aparece na lista normal, não recebe correção, ligação nem etiqueta, e o código dela não é usado de novo.
      </p>
    </div>
  );
}
