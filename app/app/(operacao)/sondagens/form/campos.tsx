"use client";

import type { ReactNode } from "react";
import clsx from "clsx";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";

/**
 * Peças de formulário do cadastro de sondagem. Alvo de toque ≥ 44 px
 * (DS §9.4 — técnico de campo usa tablet) somado ao `inputCls` compartilhado;
 * número/km em algarismos de largura fixa.
 */

export const ALVO_TOQUE = "min-h-[44px]";

export function campoCls(erro: boolean, numerico = false): string {
  return clsx(inputCls(erro), ALVO_TOQUE, numerico && "font-mono tnum");
}

/** Célula de tabela editável: mais estreita, mesma altura de toque. */
export function celulaCls(erro: boolean, numerico = false): string {
  return clsx(
    "w-full px-2 py-1.5 border rounded-md text-app-cell text-forest-ink bg-paper",
    "focus:outline-hidden focus:ring-1 focus:ring-accent-500 focus:border-accent-500",
    ALVO_TOQUE,
    numerico && "font-mono tnum text-right",
    erro ? "border-status-block-dot" : "border-subtle"
  );
}

export type Opcao = { valor: string; rotulo: string };

interface CampoProps {
  id: string;
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  erro?: string;
  numerico?: boolean;
  placeholder?: string;
  type?: "text" | "date";
  /** Com `opcoes`, vira select; a primeira opção vazia é "—". */
  opcoes?: Opcao[];
  /** Texto da opção vazia do select (padrão "—"). */
  vazio?: string;
  somenteLeitura?: boolean;
  dica?: ReactNode;
}

export function Campo({ id, rotulo, valor, onChange, erro, numerico, placeholder, type = "text", opcoes, vazio = "—", somenteLeitura, dica }: CampoProps) {
  const comum = {
    id,
    value: valor,
    "aria-invalid": erro ? true : undefined,
    className: campoCls(!!erro, numerico),
  };
  return (
    <FieldGroup label={rotulo} htmlFor={id} error={erro}>
      {opcoes ? (
        <select {...comum} onChange={(e) => onChange(e.target.value)}>
          <option value="">{vazio}</option>
          {opcoes.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...comum}
          type={type}
          readOnly={somenteLeitura}
          inputMode={numerico ? "decimal" : undefined}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {dica && !erro && <p className="mt-1 text-app-label text-stone">{dica}</p>}
    </FieldGroup>
  );
}

/** Caixa de marcar com alvo de toque de 44 px. */
export function Marca({ marcado, onChange, children, ...resto }: { marcado: boolean; onChange: (v: boolean) => void; children: ReactNode; "aria-label"?: string }) {
  return (
    <label className={clsx("flex items-center gap-2 text-app-body text-forest-ink", ALVO_TOQUE)}>
      <input type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-forest-ink" {...resto} />
      {children}
    </label>
  );
}

/** Marca ou desmarca um item da lista. O item `exclusivo` ("Sem defeito", "Sem alteração visível") nunca fica junto com outro. */
export function alternar(lista: readonly string[], codigo: string, marcar: boolean, exclusivo: string): string[] {
  if (!marcar) return lista.filter((c) => c !== codigo);
  return codigo === exclusivo ? [codigo] : [...lista.filter((c) => c !== exclusivo && c !== codigo), codigo];
}

/** Lista de erros de linha embaixo da tabela — "Linha 2 · Até: …". */
export function ErrosDeLinhas({ erros, prefixo, rotulos }: { erros: Record<string, string>; prefixo: string; rotulos: Record<string, string> }) {
  const itens = Object.entries(erros)
    .filter(([k]) => k.startsWith(`${prefixo}.`))
    .map(([k, msg]) => {
      const [, i, campo] = k.split(".");
      return { k, texto: `Linha ${Number(i) + 1}${campo ? ` · ${rotulos[campo] ?? campo}` : ""}: ${msg}` };
    });
  if (itens.length === 0) return null;
  return (
    <ul role="alert" className="mt-2 space-y-0.5 text-app-label text-status-block-text">
      {itens.map((i) => (
        <li key={i.k}>{i.texto}</li>
      ))}
    </ul>
  );
}

/** Rodapé de tabela editável: o "+ linha" com alvo de toque e o texto de apoio. */
export function BotaoLinha({ rotulo, onClick }: { rotulo: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={clsx("btn btn-outline btn-sm mt-3", ALVO_TOQUE)}>
      {rotulo}
    </button>
  );
}

export function BotaoRemover({ rotulo, onClick }: { rotulo: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={rotulo}
      title={rotulo}
      className={clsx("w-11 rounded-md text-lichen hover:text-status-block-text hover:bg-status-block-bg", ALVO_TOQUE)}
    >
      <svg aria-hidden viewBox="0 0 16 16" className="mx-auto h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export function cabecalhoCls(alinhamento: "left" | "right" = "left") {
  return clsx(
    "px-1.5 pb-1.5 text-label-sm font-semibold text-lichen whitespace-nowrap",
    alinhamento === "right" ? "text-right" : "text-left"
  );
}
