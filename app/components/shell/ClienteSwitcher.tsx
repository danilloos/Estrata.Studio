"use client";

import { SetaIcon } from "@/components/icons/sinais";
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
    <div ref={raiz} className="relative flex min-w-11 items-center gap-2 sm:min-w-[3.5rem] sm:gap-3">
      <button
        ref={botaoRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={aberto}
        disabled={pending}
        onClick={() => setAberto((v) => !v)}
        title={`Cliente: ${ativo.nome}`}
        aria-label={`Cliente: ${ativo.nome}`}
        className={`min-h-11 min-w-11 max-w-full truncate font-mono text-[13px] text-forest-ink border rounded-sm px-2.5 py-1 hover:bg-parchment sm:min-h-0 sm:min-w-0 ${
          assumindo ? "border-saffron sm:border-data" : "border-data"
        }`}
      >
        {/* Abaixo de sm cabe só a sigla (o nome inteiro está no title, no nome acessível e no menu); de sm para cima, como sempre. */}
        <span className="hidden sm:inline">Cliente: {ativo.nome} <SetaIcon para="baixo" className="inline" /></span>
        <span data-cliente-curto aria-hidden className="sm:hidden">
          {ativo.nome.trim().slice(0, 2).toUpperCase()} <SetaIcon para="baixo" className="inline" />
        </span>
      </button>

      {aberto && (
        <ul
          ref={menuRef}
          role="menu"
          className="fixed inset-x-2 top-14 z-50 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:min-w-[220px] mt-1 list-none rounded-sm border border-data bg-paper p-1 shadow-md"
        >
          {assumindo && (
            <li data-voltar-celular className="px-3 py-2 sm:hidden">
              <p className="text-app-label font-medium text-forest-ink">Você está operando no cliente {ativo.nome}</p>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setAberto(false);
                  trocar(origem.id, origem.nome);
                }}
                className="mt-1 flex min-h-11 items-center font-mono text-[13px] text-saffron underline"
              >
                Voltar para {origem.nome}
              </button>
            </li>
          )}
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
                  <span aria-hidden className="text-[13px] text-lichen">
                    origem
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {assumindo && (
        <div className="hidden items-center gap-3 sm:flex">
          <span className="text-app-label font-medium text-forest-ink">
            Você está operando no cliente {ativo.nome}
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={() => trocar(origem.id, origem.nome)}
            className="font-mono text-[13px] text-saffron underline"
          >
            Voltar para {origem.nome}
          </button>
        </div>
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
