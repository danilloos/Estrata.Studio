"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { aceitarTermosAction } from "@/lib/lgpd/actions";
import { MSG_ACEITE_OBRIGATORIO } from "@/lib/lgpd/termos";
import { AceiteTermos, type AceiteEstado, type ClienteAceite } from "@/components/legal/AceiteTermos";

/** Aceite de quem já tem conta e ainda não aceitou a política vigente do cliente (T-259, T-269). */
export function AceiteForm({ cliente }: { cliente: ClienteAceite | null }) {
  const router = useRouter();
  const [aceite, setAceite] = useState<AceiteEstado>({ politica: false, maior18: false });
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);
    if (!aceite.politica || !aceite.maior18) return setErro(MSG_ACEITE_OBRIGATORIO);
    setPending(true);
    try {
      const r = await aceitarTermosAction(aceite);
      if (!r.ok) return setErro(r.error);
      router.push("/");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div data-aceite-form>
      <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-[3px]">Política de privacidade</h2>
      <p className="text-[12.5px] text-lichen mb-5">
        {cliente ? `${cliente.nome} é a responsável pelos seus dados. ` : ""}
        Para continuar, leia e aceite a política vigente.
      </p>
      <form onSubmit={enviar} noValidate>
        <AceiteTermos valor={aceite} onChange={setAceite} cliente={cliente} disabled={pending} />
        {erro && <p role="alert" data-error className="text-[12.5px] text-status-block-dot mb-3">{erro}</p>}
        <button
          type="submit"
          disabled={pending}
          className="w-full py-3 rounded-[7px] bg-forest-ink text-white text-[14px] font-bold disabled:opacity-70"
        >
          {pending ? "Salvando…" : "Continuar"}
        </button>
      </form>
    </div>
  );
}
