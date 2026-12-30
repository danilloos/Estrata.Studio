"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SeloAmostra } from "@/components/amostra/SeloAmostra";
import { SalvarIcon } from "@/components/icons/acao";
import type { AmostraNaFicha } from "@/lib/amostra_campo/queries";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { updateFichaAmostraAction } from "./grade/actions";

const CAMPO = "max-w-full border border-subtle rounded-md px-3 py-2 min-h-11 bg-paper text-forest-ink text-app-body";

/** Amostra ensaiada (0254). Na ficha que a exige, validar sem amostra recebida é recusado no banco. */
export function AmostraDaFicha({ fichaId, dados, opcoes, editavel }: { fichaId: string; dados: AmostraNaFicha; opcoes: { id: string; rotulo: string }[]; editavel: boolean }) {
  const router = useRouter();
  const ligada = dados.amostra;
  const [escolhida, setEscolhida] = useState(ligada?.id ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  // A ligada pode ter saído da lista (cancelada ou trocada): continua como opção para a tela não mostrar outra no lugar.
  const lista = ligada && !opcoes.some((o) => o.id === ligada.id) ? [{ id: ligada.id, rotulo: `${ligada.codigo}, ${ligada.local}` }, ...opcoes] : opcoes;

  function salvar() {
    setErro(null);
    iniciar(async () => {
      const r = await updateFichaAmostraAction(fichaId, escolhida || null).catch(() => ({ ok: false as const, error: "Sem resposta do servidor. Atualize a página e confira." }));
      if (!r.ok) return setErro(r.error);
      router.refresh();
    });
  }

  return (
    <div className="p-6 max-w-[1400px] mx-auto">
      <section className="bg-paper border border-subtle rounded-lg p-5 space-y-3" aria-label="Amostra" data-testid="ficha-amostra">
        <h2 className="font-sans font-bold text-forest-ink text-lg">Amostra</h2>
        {ligada ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-4">
              <Link href={`/amostras/${ligada.id}`} className="inline-flex min-h-[44px] items-center text-app-body font-semibold text-forest-ink tnum underline underline-offset-2">
                {ligada.codigo}
              </Link>
              <SeloAmostra situacao={ligada.situacao} />
            </div>
            <p className="text-app-body text-lichen wrap-break-word">
              {ligada.origem}: {ligada.local}. Colhida em {dataHora(ligada.colhidaEm)}
            </p>
            {ligada.tardio && <p className="text-app-body text-lichen">Registrada depois de aberta a ficha. O laudo mostra.</p>}
          </div>
        ) : (
          <p className="text-app-body text-lichen">Nenhuma amostra ligada a esta ficha.</p>
        )}
        {editavel && dados.exige && ligada?.situacao !== "recebida" && (
          <p className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text">
            {ligada
              ? "A ficha só pode ser validada depois que o laboratório registrar a chegada desta amostra e, se houver problema, o gestor decidir ensaiar."
              : "A ficha só pode ser validada com a amostra ensaiada. Se ela não foi registrada na coleta, registre em Amostras com a data real."}
          </p>
        )}
        {editavel && lista.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <select value={escolhida} onChange={(e) => setEscolhida(e.target.value)} disabled={pendente} className={CAMPO} aria-label="Amostra ensaiada">
              <option value="">Sem amostra</option>
              {lista.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </select>
            <button type="button" onClick={salvar} disabled={pendente || escolhida === (ligada?.id ?? "")} className="btn btn-fill inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50">
              <SalvarIcon aria-hidden="true" />
              {pendente ? "Salvando" : "Salvar amostra"}
            </button>
          </div>
        )}
        {editavel && lista.length === 0 && (
          <Link href="/amostras" className="inline-flex min-h-[44px] items-center text-app-body text-forest-ink underline underline-offset-2">
            Ver amostras
          </Link>
        )}
        {erro && (
          <p role="alert" className="text-app-body text-status-block-text">
            {erro}
          </p>
        )}
      </section>
    </div>
  );
}
