/** Contas de ligante da usina: saldo, situação e o caminho para o extrato. `contas` nulo = não foi possível ler. */

import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { ContaResumo } from "@/lib/ligante_conta/resumo";
import { ROTULO_CONTA, STATUS_CONTA, textoT } from "@/lib/ligante_conta/status";

export function LigantesDaUsina({ contas }: { contas: readonly ContaResumo[] | null }) {
  return (
    <section className="space-y-3" data-testid="usina-ligantes">
      <h2 className="font-sans font-bold text-forest-ink text-base">Contas de ligante</h2>
      {contas === null || contas.length === 0 ? (
        <p className="text-app-body text-lichen">
          {contas === null
            ? "Não foi possível ler as contas de ligante. Atualize a página."
            : "Esta usina ainda não tem conta de ligante. O gestor abre a conta em Ligantes, com ou sem pedido."}
        </p>
      ) : (
        <ul className="bg-paper border border-subtle rounded-lg divide-y divide-subtle">
          {contas.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 px-4 py-1.5">
              <Link href={`/ligantes/${c.id}`} className="flex min-h-11 min-w-0 flex-1 basis-40 items-center font-semibold text-forest-ink hover:underline">
                {c.liganteNome}
              </Link>
              <span className="font-mono tabular-nums text-app-body text-forest-ink">{c.saldoT === null ? "Sem saldo" : textoT(c.saldoT)}</span>
              <StatusBadge status={STATUS_CONTA[c.situacao]} label={ROTULO_CONTA[c.situacao]} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
