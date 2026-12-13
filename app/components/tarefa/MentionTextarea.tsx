"use client";

import { useMemo, useRef, useState } from "react";
import clsx from "clsx";

import { semAcento } from "@/lib/domain/format";
import type { MembroObraOption } from "@/lib/tarefa/schema";

/**
 * MentionTextarea — textarea com autocomplete de @menção (rework 0043).
 *
 * Ao digitar "@" seguido de texto, abre dropdown de membros filtrado
 * (molde de navegação ↑↓/Enter/Esc do Combobox). Selecionar insere
 * `@Nome Completo` no texto — o parser server-side (extrairMencoes) casa
 * o nome normalizado (sem acento/espaço/caixa).
 *
 * Helpers puros exportados p/ teste: filtrarMembros e substringDaMencao.
 */

export function normalizarBusca(v: string): string {
  return semAcento(v).replace(/\s+/g, " ").trim();
}

export function filtrarMembros(
  query: string,
  membros: MembroObraOption[]
): MembroObraOption[] {
  const q = normalizarBusca(query);
  if (!q) return membros.slice(0, 8);
  return membros
    .filter((m) => normalizarBusca(m.nome).includes(q) || m.email.toLowerCase().includes(q))
    .slice(0, 8);
}

/** Extrai o texto digitado após o último '@' na posição do cursor. */
export function substringDaMencao(
  texto: string,
  cursorPos: number
): { query: string; start: number } | null {
  const ate = texto.slice(0, cursorPos);
  const m = ate.match(/@([A-Za-zÀ-ÿ0-9_.\-][A-Za-zÀ-ÿ0-9_.\- ]*)$/);
  if (!m) return null;
  return { query: m[1] ?? "", start: cursorPos - (m[1]?.length ?? 0) - 1 };
}

export interface MentionTextareaProps {
  value: string;
  onChange: (v: string) => void;
  membros: MembroObraOption[];
  placeholder?: string;
  ariaLabel?: string;
  rows?: number;
  dataTestId?: string;
}

export function MentionTextarea({
  value,
  onChange,
  membros,
  placeholder,
  ariaLabel,
  rows = 3,
  dataTestId,
}: MentionTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mencao, setMencao] = useState<{ query: string; start: number } | null>(null);
  const [indice, setIndice] = useState(0);

  const opcoes = useMemo(
    () => (mencao ? filtrarMembros(mencao.query, membros) : []),
    [mencao, membros]
  );

  function aplicarSelecao(m: MembroObraOption) {
    if (!mencao) return;
    const antes = value.slice(0, mencao.start);
    const depois = value.slice(mencao.start + 1 + mencao.query.length);
    // nome com espaços vira underline? NÃO — insere o nome com espaços mesmo;
    // o parser casa "@Nome Completo" normalizado.
    const nome = m.nome.replace(/\s+/g, " ").trim();
    const proximo = `${antes}@${nome} ${depois.replace(/^\s?/, "")}`;
    onChange(proximo);
    setMencao(null);
    setIndice(0);
    // devolve o foco posicionando o cursor logo após a menção inserida
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      const pos = (antes + "@" + nome + " ").length;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (mencao && opcoes.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setIndice((i) => (i + 1) % opcoes.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setIndice((i) => (i - 1 + opcoes.length) % opcoes.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        aplicarSelecao(opcoes[indice]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMencao(null);
        return;
      }
    }
  }

  function aoDigitar(e: React.ChangeEvent<HTMLTextAreaElement>) {
    onChange(e.target.value);
    const el = e.target;
    const det = substringDaMencao(el.value, el.selectionStart ?? el.value.length);
    setMencao(det);
    setIndice(0);
  }

  return (
    <div className="relative">
      <textarea
        ref={ref}
        value={value}
        onChange={aoDigitar}
        onKeyDown={onKeyDown}
        rows={rows}
        placeholder={placeholder ?? "Escreva um comentário… use @ para mencionar"}
        aria-label={ariaLabel ?? "Comentário com menção"}
        className="w-full rounded-input border border-data bg-paper px-3 py-2 text-app-body text-forest-ink"
        data-testid={dataTestId ?? "mention-textarea"}
      />
      {mencao && opcoes.length > 0 && (
        <ul
          className="absolute z-20 left-0 right-0 top-full mt-1 overflow-hidden rounded-input border border-data bg-paper elev-lattice"
          role="listbox"
          aria-label="Membros mencionáveis"
          data-testid="mention-opcoes"
        >
          {opcoes.map((m, i) => (
            <li key={m.user_id}>
              <button
                type="button"
                role="option"
                aria-selected={i === indice}
                onMouseDown={(e) => {
                  e.preventDefault(); // não perde o foco do textarea
                  aplicarSelecao(m);
                }}
                onMouseEnter={() => setIndice(i)}
                className={clsx(
                  "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-app-body",
                  i === indice ? "bg-forest-ink/5 text-forest-ink" : "text-forest-ink"
                )}
              >
                <span className="truncate">{m.nome}</span>
                <span className="text-app-label text-mist truncate">{m.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Renderiza o conteúdo do comentário destacando @menções (client). */
export function renderizarConteudoComMencoes(
  conteudo: string,
  membros: MembroObraOption[]
): { texto: string; mencao: boolean }[] {
  const nomesNorm = membros
    .filter((m) => m.nome)
    .map((m) => ({
      norm: m.nome
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, "")
        .toLowerCase(),
      nome: m.nome,
    }))
    .sort((a, b) => b.norm.length - a.norm.length); // nome mais longo primeiro

  const alvoNorm = conteudo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();

  const partes: { texto: string; mencao: boolean }[] = [];
  let restante = conteudo;
  while (restante.length > 0) {
    const idx = restante.indexOf("@");
    if (idx === -1) {
      partes.push({ texto: restante, mencao: false });
      break;
    }
    if (idx > 0) partes.push({ texto: restante.slice(0, idx), mencao: false });
    const apos = restante.slice(idx);
    const nomeNorm = nomesNorm.find((n) => alvoNorm.includes("@" + n.norm));
    if (nomeNorm) {
      // destaca o trecho "@..." até o fim da palavra-seq (heurística do comprimento do nome)
      const tamAprox = nomeNorm.nome.length + (nomeNorm.nome.includes(" ") ? 2 : 1);
      partes.push({ texto: apos.slice(0, tamAprox), mencao: true });
      restante = apos.slice(tamAprox);
    } else {
      partes.push({ texto: "@", mencao: false });
      restante = apos.slice(1);
    }
  }
  return partes;
}
