"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SalvarIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputCls } from "@/components/ui/inputCls";
import { salvarLimiteAction, type LimiteState } from "@/lib/pavimento/monitoracao/actions";
import { PARAMETROS, PISTAS } from "@/lib/pavimento/monitoracao/schema";
import type { LimitePavimento } from "@/lib/pavimento/monitoracao/queries";
import { ROTULO_PARAMETRO, ROTULO_PISTA } from "../rotulos";

/**
 * Cadastro e edição de limite, flutuante sobre a lista. A página só monta este painel para o administrador do cliente
 * (`podeAdministrarCliente`, a mesma função da action); o banco confere de novo.
 */
export function LimitePanel({ limite }: { limite?: LimitePavimento }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [estado, setEstado] = useState<LimiteState | null>(null);
  const [pendente, setPendente] = useState(false);
  const sufixo = limite?.id ?? "novo";

  const erroDe = (campo: string) => (estado && !estado.ok ? estado.fieldErrors?.[campo] : undefined);

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPendente(true);
    void (async () => {
      try {
        const r = await salvarLimiteAction(fd);
        setEstado(r);
        if (r.ok) {
          setAberto(false);
          router.refresh();
        }
      } catch {
        setEstado({ ok: false, error: "Sem conexão com o servidor. Tente de novo." });
      } finally {
        setPendente(false);
      }
    })();
  }

  return (
    <FormPanel
      title={limite ? "Editar limite" : "Novo limite"}
      subtitle="O limite vale para a concessão, por parâmetro e pista, dentro do período de vigência."
      ctaLabel={limite ? "Editar" : "+ Novo limite"}
      ctaVariant={limite ? "outline" : "fill"}
      open={aberto}
      onOpenChange={setAberto}
      somenteEscrita={false}
      storageKey={`pavimento-limite-${sufixo}`}
      testId={`pavimento-limite-${sufixo}`}
    >
      <form onSubmit={enviar} className="max-w-2xl space-y-4" noValidate>
        {limite && <input type="hidden" name="id" value={limite.id} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Parâmetro" htmlFor={`lim-parametro-${sufixo}`} error={erroDe("parametro")} size="md">
            <select id={`lim-parametro-${sufixo}`} name="parametro" defaultValue={limite?.parametro ?? "IRI"} className={inputCls(!!erroDe("parametro"))}>
              {PARAMETROS.map((p) => (
                <option key={p} value={p}>
                  {ROTULO_PARAMETRO[p]}
                </option>
              ))}
            </select>
          </FieldGroup>
          <FieldGroup label="Pista" htmlFor={`lim-pista-${sufixo}`} error={erroDe("pista")} size="md">
            <select id={`lim-pista-${sufixo}`} name="pista" defaultValue={limite?.pista ?? "principal"} className={inputCls(!!erroDe("pista"))}>
              {PISTAS.map((p) => (
                <option key={p} value={p}>
                  {ROTULO_PISTA[p]}
                </option>
              ))}
            </select>
          </FieldGroup>
          <FieldGroup label="Valor do limite" htmlFor={`lim-valor-${sufixo}`} error={erroDe("valor")} size="md">
            <input
              id={`lim-valor-${sufixo}`}
              name="valor"
              inputMode="decimal"
              defaultValue={limite ? String(limite.valor).replace(".", ",") : ""}
              className={inputCls(!!erroDe("valor"))}
            />
          </FieldGroup>
          <FieldGroup label="Sentido do limite" htmlFor={`lim-sentido-${sufixo}`} error={erroDe("sentido_limite")} size="md">
            <select
              id={`lim-sentido-${sufixo}`}
              name="sentido_limite"
              defaultValue={limite?.sentido_limite ?? "maximo"}
              className={inputCls(!!erroDe("sentido_limite"))}
            >
              <option value="maximo">Máximo: o valor lido não pode passar</option>
              <option value="minimo">Mínimo: o valor lido não pode ficar abaixo</option>
            </select>
          </FieldGroup>
          <FieldGroup label="Base do segmento" htmlFor={`lim-base-${sufixo}`} error={erroDe("base_m")} size="md">
            <select id={`lim-base-${sufixo}`} name="base_m" defaultValue={String(limite?.base_m ?? 200)} className={inputCls(!!erroDe("base_m"))}>
              <option value="200">200 m</option>
              <option value="1000">1.000 m</option>
            </select>
          </FieldGroup>
          <FieldGroup label="Extensão mínima que precisa atender (%)" htmlFor={`lim-ext-${sufixo}`} error={erroDe("extensao_minima_pct")} size="md">
            <input
              id={`lim-ext-${sufixo}`}
              name="extensao_minima_pct"
              inputMode="decimal"
              defaultValue={limite?.extensao_minima_pct === null || limite?.extensao_minima_pct === undefined ? "" : String(limite.extensao_minima_pct).replace(".", ",")}
              className={inputCls(!!erroDe("extensao_minima_pct"))}
            />
          </FieldGroup>
          <FieldGroup label="Papel do limite" htmlFor={`lim-papel-${sufixo}`} error={erroDe("papel")} size="md">
            <select id={`lim-papel-${sufixo}`} name="papel" defaultValue={limite?.papel ?? "contratual"} className={inputCls(!!erroDe("papel"))}>
              <option value="contratual">Contratual: define se atende</option>
              <option value="alerta">Alerta: só informa</option>
            </select>
          </FieldGroup>
          <div aria-hidden className="hidden sm:block" />
          <FieldGroup label="Início da vigência" htmlFor={`lim-ini-${sufixo}`} error={erroDe("vig_ini")} size="md">
            <input id={`lim-ini-${sufixo}`} name="vig_ini" type="date" defaultValue={limite?.vig_ini ?? ""} className={inputCls(!!erroDe("vig_ini"))} />
          </FieldGroup>
          <FieldGroup label="Fim da vigência" htmlFor={`lim-fim-${sufixo}`} error={erroDe("vig_fim")} size="md">
            <input id={`lim-fim-${sufixo}`} name="vig_fim" type="date" defaultValue={limite?.vig_fim ?? ""} className={inputCls(!!erroDe("vig_fim"))} />
          </FieldGroup>
        </div>
        <FieldGroup label="Fonte (contrato, anexo ou aditivo)" htmlFor={`lim-fonte-${sufixo}`} error={erroDe("fonte")} size="md">
          <input id={`lim-fonte-${sufixo}`} name="fonte" maxLength={300} defaultValue={limite?.fonte ?? ""} className={inputCls(!!erroDe("fonte"))} />
        </FieldGroup>

        {estado && !estado.ok && estado.error && (
          <p role="alert" className="text-app-body text-status-block-text">
            {estado.error}
          </p>
        )}

        <button type="submit" disabled={pendente} className="btn btn-fill min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60">
          <SalvarIcon width={20} height={20} />
          {pendente ? "Salvando…" : "Salvar limite"}
        </button>
      </form>
    </FormPanel>
  );
}
