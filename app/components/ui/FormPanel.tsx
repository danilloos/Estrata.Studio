"use client";

import { useState, type ReactNode } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import clsx from "clsx";
import { usePainelFlutuante } from "@/lib/hooks/usePainelFlutuante";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { EditarIcon, FecharIcon, NovoIcon } from "@/components/icons/acao";

/**
 * FormPanel (T-06 · flutuante desde 2026-09-07)
 * Fonte canônica: `DESIGN.md` (componentes e formulários).
 *
 * O cadastro é uma **camada flutuante sobre o banco de informações já
 * cadastradas**, não um acordeão inline que empurra a listagem pra baixo:
 * quem cadastra continua vendo o que já existe. Isso vale para todo módulo —
 * é por isso que a mudança mora aqui, no componente compartilhado, e não
 * tela a tela.
 *
 * Estrutura:
 *   - Barra fixa no fluxo (título + chevron + `actions`) = gatilho.
 *   - Corpo (children) sai num dialog centrado sobre um overlay.
 *
 * Radix (`react-dialog`) em vez de overlay na mão: focus trap, Escape,
 * `aria-modal` e devolução de foco ao gatilho já vêm prontos — mesma decisão
 * já tomada em `Dialog.tsx` e nas Tabs do FE02.
 *
 * Sem `Portal` de propósito: o corpo fica na mesma subárvore da barra, então
 * quem consulta o painel por `container` (testes, wrappers) continua achando
 * tudo. `position: fixed` já tira do fluxo — portal não acrescentaria nada
 * aqui e custaria compatibilidade.
 *
 * Estado: controlado via `open`/`onOpenChange` OU uncontrolled via
 * `defaultOpen` (idêntico ao comportamento anterior).
 */
export interface FormPanelProps {
  /** Título do painel (h3 visual). */
  title: string;
  /** Subtítulo/legenda opcional, abaixo do título. */
  subtitle?: string;
  /** Estado controlado. Se indefinido, componente é uncontrolled. */
  open?: boolean;
  /** Callback de mudança de estado (modo controlado). */
  onOpenChange?: (open: boolean) => void;
  /** Estado inicial (modo uncontrolled). Default: false. */
  defaultOpen?: boolean;
  /**
   * Texto da pílula que abre o cadastro (T-165 f2). Default: `title`.
   * Prefira um rótulo curto de ação — "+ Novo lote" —, não a frase inteira
   * do título do painel, que continua aparecendo dentro do dialog.
   */
  ctaLabel?: string;
  /**
   * Estilo da pílula: `fill` (padrão) ou `outline` quando o cadastro é ação
   * secundária ao lado de outra pílula cheia (par D20, ex.: "Editar" no detalhe).
   */
  ctaVariant?: "fill" | "outline";
  children: ReactNode;
  className?: string;
  /**
   * Testid da `<section>` raiz. Forward explícito — `data-testid` passado
   * direto como prop era silenciosamente descartado (bug latente herdado
   * do AjusteEstoqueFormPanel de /estoque-ligante, pego no passe T-98 item 4).
   */
  testId?: string;
  /**
   * Chave de persistência da geometria (posição/tamanho que o usuário
   * ajustou). Default: slug do `title` — títulos distintos já dão chaves
   * distintas. Informar explicitamente quando dois painéis diferentes
   * compartilham o mesmo título e não devem compartilhar geometria.
   */
  storageKey?: string;
  /**
   * Painel de escrita: some para o `leitor` (T-214 D2). Passe `false` so em
   * painel que nao grava dado da obra (ex.: trocar a propria senha).
   */
  somenteEscrita?: boolean;
}

export function FormPanel({
  title,
  subtitle,
  open: openProp,
  onOpenChange,
  defaultOpen = false,
  ctaLabel,
  ctaVariant = "fill",
  children,
  className,
  testId,
  storageKey,
  somenteEscrita = true,
}: FormPanelProps) {
  const podeEscrever = usePodeEscrever();
  const [openState, setOpenState] = useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : openState;

  const slug = title.toLowerCase().replace(/\s+/g, "-");
  const { painelRef, geometria, ajustado, restaurarPadrao, alcaProps } =
    usePainelFlutuante(storageKey ?? slug, open);

  const handleOpenChange = (next: boolean) => {
    if (!isControlled) setOpenState(next);
    onOpenChange?.(next);
  };

  const headerId = `formpanel-${title.toLowerCase().replace(/\s+/g, "-")}`;
  const rotuloCta = ctaLabel ?? title;
  const iconeCta = rotuloCta.startsWith("+ ") ? "novo" : /^Editar( |$)/.test(rotuloCta) ? "editar" : null;

  // T-214 D2: cadastro/edicao e escrita; o leitor nao ve o gatilho.
  if (somenteEscrita && !podeEscrever) return null;

  return (
    <RadixDialog.Root open={open} onOpenChange={handleOpenChange}>
      {/* T-165 f2: o gatilho é uma PÍLULA (btn-fill = Forest Ink), não mais um
          card com barra e chevron. As telas de rota `/novo` já usavam esse
          padrão — quem destoava era justamente o cadastro flutuante, e a
          experiência mudava conforme o módulo. O wrapper é inline para a
          página poder colocá-lo no canto superior direito do header. */}
      <span
        className={clsx("inline-flex", className)}
        data-form-panel
        data-testid={testId}
        data-open={open ? "true" : "false"}
      >
        <RadixDialog.Trigger asChild>
          <button
            type="button"
            id={`${headerId}-header`}
            // O "+ " do rótulo vira o ícone Novo; `aria-label` mantém o nome acessível de antes.
            aria-label={iconeCta === "novo" ? rotuloCta : undefined}
            className={clsx(
              "btn btn-sm",
              ctaVariant === "outline" ? "btn-outline" : "btn-fill",
              iconeCta && "inline-flex items-center gap-2 whitespace-nowrap",
            )}
          >
            {iconeCta === "novo" && <NovoIcon width={20} height={20} />}
            {iconeCta === "editar" && <EditarIcon width={20} height={20} />}
            {iconeCta === "novo" ? rotuloCta.slice(2) : rotuloCta}
          </button>
        </RadixDialog.Trigger>

        {open && (
          <>
            {/* T-159 fatia 2: entrada do cadastro flutuante — overlay fade
                150ms + painel assentando 220ms (keyframes lattice em
                globals.css; o scale compõe com os translate de centro). */}
            <RadixDialog.Overlay
              className="fixed inset-0 z-90 bg-forest-ink/40 animate-overlay-enter"
              data-form-panel-overlay
            />
            <RadixDialog.Content
              // Sem `id` explícito: o Radix gera o dele e é ele que o
              // gatilho aponta em `aria-controls`. Forçar um id aqui
              // quebraria esse par silenciosamente.
              ref={painelRef}
              className={clsx(
                "fixed left-1/2 top-1/2 z-91",
                "flex flex-col w-[880px] max-w-[98vw] max-h-[calc(100dvh-1rem)] overflow-hidden",
                // T-165: `resize` nativo do CSS — o navegador desenha a alça no
                // canto inferior direito e faz o trabalho. Depende de `overflow`
                // diferente de `visible` (acima) e dos mínimos abaixo, senão o
                // painel colapsa e some.
                "resize min-w-[320px] min-h-[220px]",
                "bg-paper rounded-card elev-lattice",
                "animate-panel-enter"
              )}
              style={{
                // Tailwind 4: `-translate-x-1/2` gera a propriedade `translate`, a
                // mesma do arraste; o inline venceria a classe e o painel perderia
                // o centro. Por isso centro (-50%) e deslocamento saem juntos aqui.
                translate: `calc(-50% + ${geometria.x}px) calc(-50% + ${geometria.y}px)`,
                width: geometria.w ?? undefined,
                height: geometria.h ?? undefined,
              }}
              data-form-panel-body
              data-ajustado={ajustado ? "true" : "false"}
              aria-describedby={undefined}
            >
              <div
                // T-165: o cabeçalho é a alça de arraste. `select-none` evita
                // que arrastar vire seleção de texto; `touch-none` impede o
                // navegador de tratar o gesto como scroll e cancelar o
                // pointermove no meio do caminho.
                className="shrink-0 flex items-start justify-between gap-3 mx-5 mt-4 mb-3 pb-3 border-b border-subtle cursor-move select-none touch-none"
                data-form-panel-alca
                {...alcaProps}
              >
                <div>
                  <RadixDialog.Title className="block font-sans font-bold text-sm text-forest-ink">
                    {title}
                  </RadixDialog.Title>
                  {subtitle && (
                    <span className="block text-app-label text-lichen mt-0.5">
                      {subtitle}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                {ajustado && (
                  <button
                    type="button"
                    onClick={restaurarPadrao}
                    aria-label="Restaurar posição e tamanho"
                    title="Restaurar posição e tamanho"
                    data-form-panel-reset
                    className="inline-flex min-h-11 min-w-11 items-center justify-center lg:min-h-0 lg:min-w-0 text-lichen hover:text-forest-ink text-sm leading-none px-1 cursor-pointer"
                  >
                    ⤢
                  </button>
                )}
                <RadixDialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Fechar"
                    data-form-panel-close
                    className="inline-flex min-h-11 min-w-11 items-center justify-center lg:min-h-0 lg:min-w-0 text-lichen hover:text-forest-ink leading-none px-1"
                  >
                    <FecharIcon width={20} height={20} />
                  </button>
                </RadixDialog.Close>
                </div>
              </div>
              {/* Só o corpo rola: título e alça ficam sempre à vista. */}
              <div
                className="flex-1 min-h-0 overflow-y-auto px-5 pb-4"
                data-form-panel-corpo
              >
                {children}
              </div>
            </RadixDialog.Content>
          </>
        )}
      </span>
    </RadixDialog.Root>
  );
}
