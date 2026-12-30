"use client";

/**
 * Corrigir o cadastro da moldagem: o mesmo formulário do cadastro (`MoldagemCampos`), já com os valores de hoje, a idade de
 * cada cilindro que existe (não se acrescenta nem se tira cilindro) e o motivo, que fica no histórico. Quem decide se o botão
 * existe é a página, pela mesma função da action (`podeEscreverConcessao`).
 */

import { startTransition, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { SalvarIcon } from "@/components/icons/acao";
import { corrigirMoldagemAction, type LigacaoActionState } from "@/lib/concreto/actions";
import { MOTIVO_MAX } from "@/lib/domain/concreto/moldagem";
import { MoldagemCampos, campoMoldagem, type ValoresMoldagem } from "./MoldagemCampos";

export interface CorrigirMoldagemProps {
  moldagem: ValoresMoldagem & { id: string };
  cilindros: { numero: number; codigo: string; idade: number }[];
  defaultOpen?: boolean;
}

export function CorrigirMoldagem({ moldagem, cilindros, defaultOpen = false }: CorrigirMoldagemProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(defaultOpen);
  const [state, setState] = useState<LigacaoActionState>(null);
  const [pending, setPending] = useState(false);
  const [corrigida, setCorrigida] = useState(false);

  const erro = (nome: string) => (state && !state.ok ? state.fieldErrors?.[nome] : undefined);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    void (async () => {
      try {
        const r = await corrigirMoldagemAction(null, fd);
        setState(r);
        if (r.ok) {
          setAberto(false);
          // Na mesma transição: o aviso só aparece junto com os valores novos, não antes deles.
          startTransition(() => {
            router.refresh();
            setCorrigida(true);
          });
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <>
      <FormPanel
        title="Corrigir cadastro da moldagem"
        ctaLabel="Corrigir cadastro"
        ctaVariant="outline"
        open={aberto}
        onOpenChange={setAberto}
        storageKey="concreto-moldagem-corrigir"
        testId="corrigir-form-panel"
        className="[&>button]:min-h-[44px]"
      >
        <form onSubmit={onSubmit} className="space-y-4 pt-1" noValidate data-testid="corrigir-form">
          <input type="hidden" name="moldagemId" value={moldagem.id} />
          <MoldagemCampos erro={erro} inicial={moldagem} />

          <fieldset className="space-y-2">
            <legend className="text-label-sm font-semibold text-lichen mb-1.5">Cilindros: idade de rompimento, em dias *</legend>
            {cilindros.map((c) => (
              <div key={c.numero} className="flex items-center gap-2">
                <label htmlFor={`corrigir-idade-${c.numero}`} className="w-32 shrink-0 font-mono text-app-label text-lichen">
                  {c.codigo}
                </label>
                <input
                  id={`corrigir-idade-${c.numero}`}
                  name={`idade_${c.numero}`}
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue={c.idade}
                  className={`${campoMoldagem} max-w-[8rem]`}
                  data-testid="corrigir-idade"
                />
                {erro(`idades.${c.numero}`) && (
                  <span role="alert" className="text-app-label text-status-block-dot">
                    {erro(`idades.${c.numero}`)}
                  </span>
                )}
              </div>
            ))}
            {erro("idades") && (
              <p role="alert" className="text-app-label text-status-block-dot">
                {erro("idades")}
              </p>
            )}
          </fieldset>

          <FieldGroup label="Motivo da correção *" htmlFor="corrigir-motivo" error={erro("motivo")}>
            <textarea
              id="corrigir-motivo"
              name="motivo"
              rows={2}
              maxLength={MOTIVO_MAX}
              className={inputCls(false)}
              data-testid="corrigir-motivo"
            />
          </FieldGroup>

          {state && !state.ok && state.error && (
            <p role="alert" className="text-app-body text-status-block-dot" data-testid="corrigir-erro">
              {state.error}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pending}
              className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
              data-testid="corrigir-salvar"
            >
              <SalvarIcon aria-hidden /> {pending ? "Salvando…" : "Salvar correção"}
            </button>
          </div>
        </form>
      </FormPanel>

      {corrigida && (
        <p role="status" className="order-last basis-full text-app-body text-forest-ink" data-testid="corrigir-lembrete">
          Cadastro corrigido. Imprima as etiquetas de novo: as impressas antes têm os dados antigos.{" "}
          <Link href={`/etiquetas/concreto?moldagem=${moldagem.id}`} className="underline font-semibold">
            Imprimir etiquetas
          </Link>
        </p>
      )}
    </>
  );
}
