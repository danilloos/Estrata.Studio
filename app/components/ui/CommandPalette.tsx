"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as RadixDialog from "@radix-ui/react-dialog";
import clsx from "clsx";

/**
 * CommandPalette (T-87b) — DS §10.3 "CommandPalette · ⌘K".
 *
 * "Resultado carrega o pastel da seção de origem" (DS) — cada item tem uma
 * `secaoPastel` que vira a cor de fundo do ícone/badge no resultado.
 */
export interface CommandItem {
  id: string;
  label: string;
  /** Rota de destino, ex.: `/lotes/481`. */
  href: string;
  grupo: "IR PARA" | "AÇÕES";
  secaoPastel?: "overview" | "chain" | "lab" | "registry";
}

const PASTEL_CLASS: Record<NonNullable<CommandItem["secaoPastel"]>, string> = {
  overview: "bg-section-overview",
  chain: "bg-section-chain",
  lab: "bg-section-lab",
  registry: "bg-section-registry",
};

export function CommandPalette({ items }: { items: CommandItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [termo, setTermo] = useState("");
  const [destaque, setDestaque] = useState(0);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // T-159 fatia 3: gatilho por botão (Topbar ⌕) — teclado físico ⌘K/Ctrl+K
  // não existe em mobile; o botão dispara este evento e a palette abre pela
  // mesma porta.
  useEffect(() => {
    function onOpenRequest() {
      setOpen(true);
    }
    window.addEventListener("pavicycle:open-command-palette", onOpenRequest);
    return () =>
      window.removeEventListener("pavicycle:open-command-palette", onOpenRequest);
  }, []);

  const filtrados = useMemo(() => {
    const t = termo.trim().toLowerCase();
    if (!t) return items;
    return items.filter((i) => i.label.toLowerCase().includes(t));
  }, [items, termo]);

  function escolher(item: CommandItem) {
    setOpen(false);
    setTermo("");
    router.push(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setDestaque((d) => Math.min(filtrados.length - 1, d + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setDestaque((d) => Math.max(0, d - 1));
    } else if (e.key === "Enter") {
      const item = filtrados[destaque];
      if (item) escolher(item);
    }
  }

  const grupos = useMemo(() => {
    const irPara = filtrados.filter((i) => i.grupo === "IR PARA");
    const acoes = filtrados.filter((i) => i.grupo === "AÇÕES");
    return [
      { titulo: "IR PARA", itens: irPara },
      { titulo: "AÇÕES", itens: acoes },
    ].filter((g) => g.itens.length > 0);
  }, [filtrados]);

  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setTermo("");
      }}
    >
      <RadixDialog.Portal>
        {/* T-159: mesma coreografia lattice dos demais dialogs (f2). */}
        <RadixDialog.Overlay className="fixed inset-0 bg-forest-ink/40 z-[90] animate-overlay-enter" />
        <RadixDialog.Content
          className="fixed left-1/2 top-[18vh] -translate-x-1/2 z-[91] w-[560px] max-w-[92vw] rounded-card bg-paper elev-lattice overflow-hidden animate-panel-enter"
          data-command-palette
        >
          <RadixDialog.Title className="sr-only">
            Paleta de comandos
          </RadixDialog.Title>
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-data">
            <span aria-hidden className="text-lichen">
              ⌕
            </span>
            <input
              autoFocus
              value={termo}
              onChange={(e) => {
                setTermo(e.target.value);
                setDestaque(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Ir para lote, ficha, ação…"
              className="flex-1 bg-transparent text-app-body focus:outline-none"
            />
            <kbd className="font-mono text-app-eyebrow text-mist">ESC</kbd>
          </div>

          <div className="max-h-80 overflow-y-auto py-2">
            {grupos.length === 0 && (
              <p className="px-4 py-6 text-center text-app-body text-lichen">
                Nada encontrado.
              </p>
            )}
            {grupos.map((g) => (
              <div key={g.titulo} className="mb-1">
                <p className="px-4 py-1 font-mono text-app-eyebrow uppercase text-mist">
                  {g.titulo}
                </p>
                {g.itens.map((item) => {
                  const idxGlobal = filtrados.indexOf(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        escolher(item);
                      }}
                      className={clsx(
                        "w-full flex items-center gap-2.5 px-4 py-2 text-left text-app-body",
                        idxGlobal === destaque
                          ? "bg-accent-50"
                          : "hover:bg-hover-row"
                      )}
                    >
                      {item.secaoPastel && (
                        <span
                          aria-hidden
                          className={clsx(
                            "w-2 h-2 rounded-full flex-none",
                            PASTEL_CLASS[item.secaoPastel]
                          )}
                        />
                      )}
                      <span className="flex-1 text-forest-ink">{item.label}</span>
                      <span className="font-mono text-app-eyebrow text-mist">
                        {item.href}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
