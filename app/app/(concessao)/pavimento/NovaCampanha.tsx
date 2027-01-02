"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SalvarIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputCls } from "@/components/ui/inputCls";
import { criarCampanhaAction, type CampanhaState } from "@/lib/pavimento/monitoracao/actions";

/**
 * Cadastro da campanha, flutuante sobre a lista. A página só monta este painel para quem escreve na concessão
 * (`podeEscreverConcessao`, a mesma função da action); por isso o painel não consulta o papel da obra.
 */
export function NovaCampanha() {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [estado, setEstado] = useState<CampanhaState | null>(null);
  const [pendente, setPendente] = useState(false);

  const erroDe = (campo: string) => (estado && !estado.ok ? estado.fieldErrors?.[campo] : undefined);

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPendente(true);
    void (async () => {
      try {
        const r = await criarCampanhaAction(fd);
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
      title="Nova campanha"
      subtitle="Uma campanha reúne as leituras de uma mesma medição contratada. Depois de criar, importe a planilha dentro dela."
      ctaLabel="+ Nova campanha"
      open={aberto}
      onOpenChange={setAberto}
      somenteEscrita={false}
      testId="pavimento-nova-campanha"
    >
      <form onSubmit={enviar} className="max-w-2xl space-y-4" noValidate>
        <FieldGroup label="Nome da campanha" htmlFor="campanha-nome" error={erroDe("nome")} size="md">
          <input id="campanha-nome" name="nome" required maxLength={200} className={inputCls(!!erroDe("nome"))} />
        </FieldGroup>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldGroup label="Executora" htmlFor="campanha-executora" error={erroDe("executora")} size="md">
            <input id="campanha-executora" name="executora" maxLength={200} className={inputCls(!!erroDe("executora"))} />
          </FieldGroup>
          <FieldGroup label="Número do contrato" htmlFor="campanha-contrato" error={erroDe("contrato_numero")} size="md">
            <input id="campanha-contrato" name="contrato_numero" maxLength={100} className={inputCls(!!erroDe("contrato_numero"))} />
          </FieldGroup>
          <FieldGroup label="Início" htmlFor="campanha-ini" error={erroDe("data_ini")} size="md">
            <input id="campanha-ini" name="data_ini" type="date" className={inputCls(!!erroDe("data_ini"))} />
          </FieldGroup>
          <FieldGroup label="Fim" htmlFor="campanha-fim" error={erroDe("data_fim")} size="md">
            <input id="campanha-fim" name="data_fim" type="date" className={inputCls(!!erroDe("data_fim"))} />
          </FieldGroup>
        </div>
        <FieldGroup label="Observação" htmlFor="campanha-obs" error={erroDe("observacao")} size="md">
          <textarea id="campanha-obs" name="observacao" rows={3} maxLength={1000} className={inputCls(!!erroDe("observacao"))} />
        </FieldGroup>

        {estado && !estado.ok && estado.error && (
          <p role="alert" className="text-app-body text-status-block-text">
            {estado.error}
          </p>
        )}

        <button type="submit" disabled={pendente} className="btn btn-fill min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60">
          <SalvarIcon width={20} height={20} />
          {pendente ? "Criando…" : "Criar campanha"}
        </button>
      </form>
    </FormPanel>
  );
}
