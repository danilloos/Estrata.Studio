"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmarLocalizacaoAction } from "@/lib/admin/trecho/actions";
import { ESTUDO_REF_MAX } from "@/lib/admin/trecho/schema";
import { hojeLocal } from "@/lib/domain/format";

const CAMPO = "mt-0.5 w-full px-2 py-1 rounded-input border border-data text-app-cell";

/**
 * Confirma a localização de um acesso (T-282, DECISÃO-133): data e referência do estudo de tráfego.
 * Quem confirmou e quando o banco grava a partir da sessão; este formulário não envia esses campos.
 */
export function ConfirmarLocalizacao({ acessoId, nome }: { acessoId: string; nome: string }) {
  const router = useRouter();
  const [data, setData] = useState("");
  const [ref, setRef] = useState("");
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setErro(null);
    void (async () => {
      try {
        const r = await confirmarLocalizacaoAction(acessoId, { estudo_data: data, estudo_ref: ref });
        if (!r.ok) setErro(r.error ?? "Não foi possível confirmar agora.");
        else router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <form onSubmit={enviar} aria-label={`Confirmar localização de ${nome}`} className="mt-2 flex flex-col items-start gap-2">
      <label className="block w-full text-app-label text-lichen">
        Data do estudo de tráfego
        <input type="date" required max={hojeLocal()} value={data} onChange={(e) => setData(e.target.value)} className={CAMPO} />
      </label>
      <label className="block w-full text-app-label text-lichen">
        Referência do estudo de tráfego
        <input
          type="text"
          required
          minLength={2}
          maxLength={ESTUDO_REF_MAX}
          placeholder="Ex.: Relatório RT-045, rodada 2"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
          className={CAMPO}
        />
      </label>
      {erro && (
        <p className="text-app-label text-status-block-text" role="alert">
          {erro}
        </p>
      )}
      <button type="submit" className="btn btn-fill btn-sm min-h-[44px]" disabled={pending}>
        {pending ? "Confirmando…" : "Confirmar localização"}
      </button>
    </form>
  );
}
