"use client";

import { useEffect, useRef, useState } from "react";
import { useTrocarCliente } from "@/lib/hooks/useTrocarCliente";
import { useMenuTeclado } from "@/lib/hooks/useMenuTeclado";
import { MotivoAssuncaoDialog } from "@/components/platform/MotivoAssuncaoDialog";

export interface ClienteSwitcherOpcao {
  id: string;
  nome: string;
}

export interface ClienteSwitcherProps {
  origem: ClienteSwitcherOpcao;
  ativo: ClienteSwitcherOpcao;
  assumindo: boolean;
  clientes: ClienteSwitcherOpcao[];
}

/**
 * T-209 (D3) — seletor de cliente do Master Admin, montado na barra da
 * operação e na faixa do `/admin`. Mostra o cliente ativo, lista os clientes
 * ativos para trocar e, quando há cliente assumido, o aviso fixo com o botão
 * de voltar ao cliente de origem. Só é montado para Master Admin.
 */
export function ClienteSwitcher({ origem, ativo, assumindo, clientes }: ClienteSwitcherProps) {
  const { trocar, pending, erro, alvo, confirmarMotivo, cancelarMotivo } = useTrocarCliente(origem.id);
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);
  useMenuTeclado({ aberto, fechar: () => setAberto(false), menuRef, botaoRef });

  function escolher(id: string, nome: string) {
    setAberto(false);
    trocar(id, nome);
  }

  return (
    <div ref={raiz} className="relative flex min-w-[3.5rem] items-center gap-3">
      <button
        ref={botaoRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={aberto}
        disabled={pending}
        onClick={() => setAberto((v) => !v)}
        title={`Cliente: ${ativo.nome}`}
        className="min-h-11 min-w-0 max-w-full truncate font-mono text-[11px] uppercase tracking-[0.06em] text-forest-ink border border-data rounded-sm px-2.5 py-1 hover:bg-parchment sm:min-h-0"
      >
        Cliente: {ativo.nome} ▾
      </button>

      {aberto && (
        <ul
          ref={menuRef}
          role="menu"
          className="fixed inset-x-2 top-14 z-50 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:min-w-[220px] mt-1 list-none rounded-sm border border-data bg-paper p-1 shadow-md"
        >
          {clientes.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="menuitem"
                aria-label={c.nome}
                aria-current={c.id === ativo.id ? "true" : undefined}
                onClick={() => escolher(c.id, c.nome)}
                className="flex w-full items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-app-body text-forest-ink hover:bg-parchment"
              >
                <span>{c.nome}</span>
                {c.id === origem.id && (
                  <span aria-hidden className="text-[10px] uppercase tracking-[0.06em] text-lichen">
                    origem
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {assumindo && (
        <>
          <span className="text-app-label font-medium text-forest-ink">
            Você está operando no cliente {ativo.nome}
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={() => trocar(origem.id, origem.nome)}
            className="font-mono text-[11px] uppercase tracking-[0.06em] text-saffron underline"
          >
            Voltar para {origem.nome}
          </button>
        </>
      )}

      {alvo && (
        <MotivoAssuncaoDialog
          clienteNome={alvo.nome}
          pending={pending}
          erro={erro}
          onConfirmar={confirmarMotivo}
          onCancelar={cancelarMotivo}
        />
      )}

      {erro && !alvo && (
        <p role="alert" className="text-app-label text-forest-ink">
          {erro}
        </p>
      )}
    </div>
  );
}
