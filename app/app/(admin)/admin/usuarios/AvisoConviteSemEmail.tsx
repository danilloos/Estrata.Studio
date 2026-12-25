"use client";

import { useState } from "react";
import { CopiarIcon } from "@/components/icons/acao";

/**
 * Convite criado, mas o e-mail não saiu (T-214 D1): mostra a falha ao admin e
 * deixa copiar o link para mandar por outro canal. O link nunca é registrado
 * em log — só vive na resposta da action e na área de transferência.
 */
const TEXTO_CONVITE =
  "O convite foi criado, mas o e-mail não foi enviado. Copie o link e envie por outro canal. O link vale por 24 horas e só pode ser usado uma vez.";

/**
 * `texto` troca a frase do aviso e `rotulo` o nome do campo de cópia: o link de nova senha (0181) reusa este
 * bloco. O texto padrão é o do convite sem e-mail.
 */
export function AvisoConviteSemEmail({
  link,
  texto = TEXTO_CONVITE,
  rotulo = "Link do convite",
}: {
  link: string;
  texto?: string;
  rotulo?: string;
}) {
  const [copiado, setCopiado] = useState(false);
  const [erroCopia, setErroCopia] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setErroCopia(false);
    } catch {
      setCopiado(false);
      setErroCopia(true);
    }
  }

  return (
    <div role="alert" className="space-y-2">
      <p className="text-app-label text-status-warn-text">{texto}</p>
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" onClick={() => void copiar()} className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <CopiarIcon width={20} height={20} />
          Copiar link
        </button>
        {copiado && (
          <span role="status" className="text-app-label text-status-ok-text">
            Link copiado.
          </span>
        )}
        {erroCopia && (
          <span className="text-app-label text-status-block-text">
            Não foi possível copiar. Selecione o link abaixo e copie à mão.
          </span>
        )}
      </div>
      {erroCopia && (
        <input
          readOnly
          value={link}
          aria-label={rotulo}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full px-3 py-2 rounded-input border border-data text-app-cell"
        />
      )}
    </div>
  );
}
