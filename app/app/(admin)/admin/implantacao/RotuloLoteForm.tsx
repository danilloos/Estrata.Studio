"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { salvarRotuloLoteAction } from "@/lib/admin/lote/actions";
import { ROTULO_LOTE_MAX } from "@/lib/admin/trecho/schema";
import { inputClsData } from "@/components/ui/inputCls";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * T-281 (DECISÃO-124) — "Como o cliente chama os lotes": a palavra que aparece
 * no primeiro nível da escolha de obra ("Zona" para a Concessionária Exemplo).
 */
export function RotuloLoteForm({ projetoId, rotulo }: { projetoId: string; rotulo: string }) {
  const router = useRouter();
  const [valor, setValor] = useState(rotulo);
  const [pending, setPending] = useState(false);
  const [retorno, setRetorno] = useState<{ ok: boolean; erro?: string } | null>(null);

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setRetorno(null);
    void (async () => {
      try {
        const r = await salvarRotuloLoteAction(projetoId, valor);
        setRetorno({ ok: r.ok, erro: r.fieldErrors?.rotulo_lote ?? r.error });
        if (r.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <form onSubmit={salvar} className="mt-4 flex flex-wrap items-end gap-3">
      <label className="block">
        <span className="text-app-label font-medium text-lichen">Como o cliente chama os lotes</span>
        <input
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          placeholder="Zona"
          maxLength={ROTULO_LOTE_MAX}
          className={`${inputClsData} max-w-xs`}
        />
      </label>
      <button type="submit" className="btn btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
        <SalvarIcon width={20} height={20} />
        {pending ? "Salvando…" : "Salvar"}
      </button>
      {retorno?.ok && <span className="text-app-label text-status-ok-text" role="status">Salvo.</span>}
      {retorno && !retorno.ok && (
        <span className="text-app-label text-status-block-text" role="alert">{retorno.erro}</span>
      )}
    </form>
  );
}
