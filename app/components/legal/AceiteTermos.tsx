"use client";

import Link from "next/link";
import { rotaPoliticaCliente } from "@/lib/lgpd/termos";

export interface AceiteEstado {
  politica: boolean;
  maior18: boolean;
}

/** Cliente (controlador) cuja política o usuário aceita. */
export interface ClienteAceite {
  nome: string;
  slug: string;
}

/**
 * As duas caixas do aceite (T-259, D5/D17; T-269): "Li e aceito a Política de Privacidade de <cliente>" e
 * "Declaro ter 18 anos ou mais". Usada no convite e na tela /aceite. O servidor revalida as duas.
 * Sem o cliente (convite ainda não resolvido), o texto fica genérico e o link leva à nota da VDC.
 */
export function AceiteTermos({
  valor,
  onChange,
  cliente,
  disabled,
}: {
  valor: AceiteEstado;
  onChange: (v: AceiteEstado) => void;
  cliente?: ClienteAceite | null;
  disabled?: boolean;
}) {
  const href = cliente ? rotaPoliticaCliente(cliente.slug) : "/privacidade";
  return (
    <fieldset className="mb-4 space-y-2" data-aceite-termos>
      <label className="flex items-start gap-2 text-[12.5px] text-forest-ink">
        <input
          type="checkbox"
          checked={valor.politica}
          disabled={disabled}
          onChange={(e) => onChange({ ...valor, politica: e.target.checked })}
          className="mt-0.5"
        />
        <span>
          Li e aceito a{" "}
          <Link href={href} target="_blank" rel="noopener noreferrer" className="underline">
            Política de Privacidade
          </Link>{" "}
          {cliente ? `de ${cliente.nome}` : "da empresa que me convidou"}
        </span>
      </label>
      <label className="flex items-start gap-2 text-[12.5px] text-forest-ink">
        <input
          type="checkbox"
          checked={valor.maior18}
          disabled={disabled}
          onChange={(e) => onChange({ ...valor, maior18: e.target.checked })}
          className="mt-0.5"
        />
        <span>Declaro ter 18 anos ou mais</span>
      </label>
    </fieldset>
  );
}
