"use client";

import { useState, useTransition, type ReactNode } from "react";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { FormPanel } from "@/components/ui/FormPanel";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputClsPaper } from "@/components/ui/inputCls";
import { MOTIVO_MAX } from "@/lib/ligante_conta/schema";
import type { AcaoLigante } from "./actions";

/** Campo de 56 px e fonte de 16 px: o caminhoneiro e o fiscal digitam de luva, no sol. */
const CAMPO = "min-h-14 text-base";
export const campoCls = (erro?: string) => `${inputClsPaper(!!erro)} ${CAMPO}`;
export const AREA_MOTIVO = `${campoCls()} min-h-24`;

type Erros = Record<string, string>;

interface AcaoPanelProps {
  title: string;
  subtitle?: string;
  ctaLabel: string;
  ctaVariant?: "fill" | "outline";
  /** Texto do botão que grava. */
  enviarLabel: string;
  /** Recebe os campos do formulário (nome do campo = nome no esquema) e grava. */
  executar: (valores: Record<string, string>) => Promise<AcaoLigante>;
  /** Sem nada a gravar (ex.: não há pedido aberto): mostra só o texto, sem botão de gravar. */
  semEnvio?: boolean;
  children: (erros: Erros) => ReactNode;
}

/**
 * Formulário flutuante da conta de ligante. Todos usam o mesmo ciclo: abrir, gravar pela action, mostrar a frase do erro
 * (de campo ou geral) e, gravado, fechar e atualizar a tela. O botão fica fora do alcance de quem não tem papel porque
 * a tela decide por `podeReceberLigante`, `podeMarcarLigante` ou `podeGerirLigante`, as mesmas funções da action.
 */
export function AcaoPanel({ title, subtitle, ctaLabel, ctaVariant = "outline", enviarLabel, executar, semEnvio, children }: AcaoPanelProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Erros>({});
  const [pendente, iniciar] = useTransition();

  const abrir = (v: boolean) => {
    setAberto(v);
    if (v) {
      setErro(null);
      setErros({});
    }
  };

  return (
    <FormPanel title={title} subtitle={subtitle} ctaLabel={ctaLabel} ctaVariant={ctaVariant} open={aberto} onOpenChange={abrir} somenteEscrita={false}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const valores = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
          iniciar(async () => {
            let r: AcaoLigante;
            try {
              r = await executar(valores);
            } catch (e) {
              // Sem isto a queda de sinal troca a página pela tela de erro e apaga o que foi digitado.
              if (isRedirectError(e)) throw e;
              if (!avisarSeSessaoExpirada(e)) setErro("Sem resposta do servidor. Confira a lista antes de tentar de novo.");
              return;
            }
            if (r.ok) {
              setAberto(false);
              router.refresh();
              return;
            }
            setErro(r.error);
            setErros(r.fieldErrors ?? {});
          });
        }}
      >
        {children(erros)}
        {erro && (
          <p role="alert" className="text-app-body text-status-block-text">
            {erro}
          </p>
        )}
        {!semEnvio && (
          <button type="submit" disabled={pendente} className="btn btn-fill w-full min-h-14 text-base disabled:opacity-50">
            {pendente ? "Gravando…" : enviarLabel}
          </button>
        )}
      </form>
    </FormPanel>
  );
}

/** Uma leitura falhou e o botão que dependia dela não aparece: a tela diz, em vez de sumir com ele. */
export function AvisoLeitura({ oQue }: { oQue: string }) {
  return (
    <p role="status" className="text-app-body text-forest-ink">
      Não foi possível ler {oQue}. Atualize a página.
    </p>
  );
}

/** Rótulo, campo e frase de erro; `id` único por painel aberto. */
export function Campo({ id, label, erro, children }: { id: string; label: string; erro?: string; children: ReactNode }) {
  return (
    <FieldGroup htmlFor={id} label={label} error={erro} size="md">
      {children}
    </FieldGroup>
  );
}

/** Escolha única em cartão de 56 px: título e a linha que explica. */
export function OpcaoRadio({ titulo, detalhe, ...input }: { titulo: string; detalhe: string; name: string; value?: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-start gap-3 rounded-md border border-input bg-paper px-3 py-2 has-checked:border-accent-500 has-checked:bg-accent-50">
      <input type="radio" {...input} className="mt-1.5 size-5" />
      <span>
        <span className="block text-base font-semibold text-forest-ink">{titulo}</span>
        <span className="block text-app-label text-lichen">{detalhe}</span>
      </span>
    </label>
  );
}

export function CampoMotivo({ id, label, erro }: { id: string; label: string; erro?: string }) {
  return (
    <Campo id={id} label={label} erro={erro}>
      <textarea id={id} name="motivo" rows={3} maxLength={MOTIVO_MAX} className={AREA_MOTIVO} />
    </Campo>
  );
}

/** Opções de uma lista. */
export function Opcoes({ itens }: { itens: readonly { id: string; nome: string }[] }) {
  return itens.map((i) => (
    <option key={i.id} value={i.id}>
      {i.nome}
    </option>
  ));
}

/** Ação que só pede o motivo: encerrar, cancelar ou anular. `campo`: nome do identificador no esquema. O botão que abre e o que grava dizem o mesmo. */
export function PainelMotivo({ campo, valor, motivoId, rotulo, acao, ...painel }: { campo: string; valor: string; motivoId: string; rotulo: string; acao: string } & Pick<AcaoPanelProps, "title" | "subtitle" | "executar">) {
  return (
    <AcaoPanel {...painel} ctaLabel={acao} enviarLabel={acao}>
      {(erros) => (
        <>
          <input type="hidden" name={campo} value={valor} />
          <CampoMotivo id={motivoId} label={rotulo} erro={erros.motivo ?? erros[campo]} />
        </>
      )}
    </AcaoPanel>
  );
}
