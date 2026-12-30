"use client";

import { AlertaIcon, ErroIcon } from "@/components/icons/sinais";
import { forwardRef, useId, useState, type InputHTMLAttributes } from "react";
import clsx from "clsx";
import { formatNumeroPtBr, parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { avaliarNumero, type AvaliacaoFaixa, type LimitesNumero } from "@/lib/domain/ficha_catalogo/_faixas";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "inputMode"
> & {
  value: number | null | undefined;
  /** Chamado só com valor válido (`null` = célula apagada). */
  onValor: (valor: number | null) => void;
  /**
   * Casas para EXIBIR o valor (T-248): usado nos campos travados, cujo valor vem de outro módulo com
   * precisão cheia (ex.: 1,859587559942536). Só vale enquanto não há rascunho; quem edita vê o valor inteiro.
   */
  casas?: number;
  /**
   * Faixa do campo (`limitesDe`/`limitesDaCelula`/`limitesDaColuna`). Valor impossível aparece como erro
   * (`role="alert"`, `aria-invalid`); fora do usual aparece como atenção (`role="status"`), sem impedir salvar.
   */
  limites?: LimitesNumero | null;
};

/**
 * Mensagem de faixa ao lado do campo: ícone + texto (nunca só cor). Cores e ícones seguem o
 * StatusBadge: bloqueado = octógono, atenção = triângulo.
 */
export function MensagemFaixa({
  id,
  avaliacao,
}: {
  id: string;
  avaliacao: Exclude<AvaliacaoFaixa, { estado: "ok" }>;
}) {
  const erro = avaliacao.estado === "bloqueio";
  return (
    <span
      id={id}
      role={erro ? "alert" : "status"}
      data-estado={avaliacao.estado}
      className={clsx(
        "mt-0.5 flex w-full items-start gap-1 text-left text-[12px] leading-snug",
        erro ? "text-status-block-text" : "text-status-warn-text"
      )}
    >
      <span aria-hidden="true" data-icone={erro ? "erro" : "atencao"} className="flex-none">
        {erro ? <ErroIcon width={14} height={14} /> : <AlertaIcon width={14} height={14} />}
      </span>
      <span>{avaliacao.mensagem}</span>
    </span>
  );
}

/**
 * Campo numérico pt-BR das fichas (T-197).
 *
 * Texto + `inputMode="decimal"` em vez de `type="number"`: no navegador em
 * pt-BR o `type="number"` transformava "1.234,5" em 1,2345. E guarda o que
 * está sendo digitado num rascunho — o input controlado direto pelo número
 * reescrevia "3," como "3" a cada tecla e o decimal se perdia.
 *
 * Texto inválido não chega ao pai: o valor anterior fica, o campo é marcado
 * (`aria-invalid`) e o texto permanece para o usuário corrigir.
 */
export const NumeroInput = forwardRef<HTMLInputElement, Props>(function NumeroInput(
  { value, onValor, onBlur, casas, limites, ...rest },
  ref
) {
  const msgId = useId();
  const [rascunho, setRascunho] = useState<string | null>(null);
  const invalido = rascunho !== null && Number.isNaN(parseNumeroPtBr(rascunho));
  const exibido =
    rascunho ??
    (value === null || value === undefined
      ? ""
      : casas !== undefined && Number.isFinite(value)
        ? value.toFixed(casas).replace(".", ",")
        : formatNumeroPtBr(value));

  // Texto que não é número (ex.: "1e+23"): o valor não chega ao pai, mas a pessoa lê por quê.
  const faixa: AvaliacaoFaixa = invalido
    ? { estado: "bloqueio", mensagem: "Número inválido. Use só dígitos e vírgula." }
    : limites
      ? avaliarNumero(value, limites)
      : { estado: "ok" };
  const bloqueado = faixa.estado === "bloqueio";
  const describedby =
    faixa.estado === "ok"
      ? rest["aria-describedby"]
      : [rest["aria-describedby"], msgId].filter(Boolean).join(" ");

  return (
    <>
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      value={exibido}
      aria-invalid={invalido || bloqueado || undefined}
      aria-describedby={describedby}
      title={invalido ? "Número inválido. Use vírgula para decimais, ex.: 1234,5" : rest.title}
      onChange={(e) => {
        const texto = e.target.value;
        setRascunho(texto);
        const n = parseNumeroPtBr(texto);
        if (n === null || !Number.isNaN(n)) onValor(n);
      }}
      onBlur={(e) => {
        if (!invalido) setRascunho(null);
        onBlur?.(e);
      }}
    />
    {faixa.estado !== "ok" && <MensagemFaixa id={msgId} avaliacao={faixa} />}
    </>
  );
});
