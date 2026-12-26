"use client";

/**
 * Cadastro da moldagem de concreto: painel flutuante (FormPanel). Cada linha de cilindro leva só a idade em dias; nenhuma
 * idade vem preenchida nem sugerida. O código da moldagem (CPC-0001) e o de cada cilindro (CPC-0001-1) nascem no banco.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { NovoIcon, ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { criarMoldagemAction, type MoldagemActionState } from "@/lib/concreto/actions";
import { hojeLocal } from "@/lib/domain/format";
import { MAX_CILINDROS_POR_MOLDAGEM } from "@/lib/domain/concreto/moldagem";

const campo = `${inputCls(false)} min-h-[44px]`;

export function MoldagemFormPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(defaultOpen);
  const [state, setState] = useState<MoldagemActionState>(null);
  const [pending, setPending] = useState(false);
  // Uma chave estável por linha: remover a primeira não pode trocar o valor digitado nas outras.
  const [linhas, setLinhas] = useState<number[]>([0]);
  const [proxima, setProxima] = useState(1);

  const erro = (nome: string) => (state && !state.ok ? state.fieldErrors?.[nome] : undefined);

  const adicionar = () => {
    setLinhas((l) => [...l, proxima]);
    setProxima((n) => n + 1);
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    void (async () => {
      try {
        const r = await criarMoldagemAction(null, fd);
        setState(r);
        if (r.ok) {
          setAberto(false);
          router.push(`/concreto/${r.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <FormPanel
      title="Cadastrar moldagem de concreto"
      ctaLabel="+ Nova moldagem"
      open={aberto}
      onOpenChange={setAberto}
      storageKey="concreto-moldagem-form"
      testId="moldagem-form-panel"
    >
      <form onSubmit={onSubmit} className="space-y-4 pt-1" noValidate data-testid="moldagem-form">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <FieldGroup label="Peça concretada *" htmlFor="moldagem-peca" error={erro("peca")}>
              <input
                id="moldagem-peca"
                name="peca"
                className={campo}
                maxLength={200}
                autoComplete="off"
                placeholder="Ex.: laje do bloco B"
                data-testid="moldagem-peca"
              />
            </FieldGroup>
          </div>
          <FieldGroup label="Data da moldagem *" htmlFor="moldagem-data" error={erro("dataMoldagem")}>
            <input id="moldagem-data" name="dataMoldagem" type="date" defaultValue={hojeLocal()} className={campo} data-testid="moldagem-data" />
          </FieldGroup>
          <FieldGroup label="Hora" htmlFor="moldagem-hora" error={erro("horaMoldagem")}>
            <input id="moldagem-hora" name="horaMoldagem" type="time" className={campo} data-testid="moldagem-hora" />
          </FieldGroup>
          <FieldGroup label="fck (MPa) *" htmlFor="moldagem-fck" error={erro("fckMpa")}>
            <input id="moldagem-fck" name="fckMpa" inputMode="decimal" className={campo} autoComplete="off" data-testid="moldagem-fck" />
          </FieldGroup>
          <FieldGroup label="Nota fiscal ou caminhão" htmlFor="moldagem-nota" error={erro("notaFiscal")}>
            <input id="moldagem-nota" name="notaFiscal" className={campo} maxLength={100} autoComplete="off" data-testid="moldagem-nota" />
          </FieldGroup>
          <div className="sm:col-span-2">
            <FieldGroup label="Observação" htmlFor="moldagem-obs" error={erro("observacao")}>
              <textarea id="moldagem-obs" name="observacao" rows={2} maxLength={2000} className={inputCls(false)} data-testid="moldagem-obs" />
            </FieldGroup>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen mb-1.5">
            Cilindros: idade de rompimento, em dias *
          </legend>
          <p className="text-app-label text-lichen">
            Um cilindro por linha. Cada um recebe seu próprio número e sua própria etiqueta.
          </p>
          {linhas.map((chave, i) => (
            <div key={chave} className="flex items-center gap-2" data-testid="moldagem-linha-cilindro">
              <span className="w-24 shrink-0 text-app-label text-lichen">Cilindro {i + 1}</span>
              <input
                name="idades"
                inputMode="numeric"
                aria-label={`Idade do cilindro ${i + 1}, em dias`}
                placeholder="dias"
                autoComplete="off"
                className={`${campo} max-w-[8rem]`}
                data-testid="moldagem-idade"
              />
              {linhas.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLinhas((l) => l.filter((c) => c !== chave))}
                  aria-label={`Remover o cilindro ${i + 1}`}
                  className="btn btn-outline btn-sm inline-flex items-center justify-center min-h-[44px] min-w-[44px]"
                  data-testid="moldagem-remover-cilindro"
                >
                  <ExcluirIcon aria-hidden />
                </button>
              )}
            </div>
          ))}
          {erro("idades") && (
            <p role="alert" className="text-app-label text-status-block-dot">
              {erro("idades")}
            </p>
          )}
          <button
            type="button"
            onClick={adicionar}
            disabled={linhas.length >= MAX_CILINDROS_POR_MOLDAGEM}
            className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
            data-testid="moldagem-add-cilindro"
          >
            <NovoIcon aria-hidden /> Adicionar cilindro
          </button>
        </fieldset>

        {state && !state.ok && state.error && (
          <p role="alert" className="text-app-body text-status-block-dot" data-testid="moldagem-erro">
            {state.error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={pending}
            className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
            data-testid="moldagem-salvar"
          >
            <SalvarIcon aria-hidden /> {pending ? "Salvando…" : "Cadastrar moldagem"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}
