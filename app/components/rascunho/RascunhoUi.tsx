"use client";

import { useEffect, useId, useRef } from "react";
import { Modal } from "@/components/ui/Modal";
import { FUSO_PADRAO } from "@/lib/domain/format";

/**
 * Peças de tela do rascunho automático (as mesmas nos três formulários).
 *
 * O aviso fica DENTRO do formulário (painel ou tela), não numa camada nova: assim não disputa o foco com o
 * `FormPanel` nem com o `AvisoSessaoExpirada` (que fica no topo da escala e prende o foco enquanto existe).
 */

/** Data e hora do rascunho no fuso da instalação. */
export function dataHoraDoRascunho(ms: number): { data: string; hora: string } {
  const d = new Date(ms);
  return {
    data: d.toLocaleDateString("pt-BR", { timeZone: FUSO_PADRAO, day: "2-digit", month: "2-digit", year: "numeric" }),
    hora: d.toLocaleTimeString("pt-BR", { timeZone: FUSO_PADRAO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  };
}

const BOTAO = "min-h-[44px] px-4 rounded-md font-semibold text-app-body";

/** "Você tem um rascunho…": anunciado (alertdialog), recebe o foco, dois botões de 44 px. Nada preenche sozinho. */
export function AvisoRascunho({ salvoEm, aoContinuar, aoDescartar }: { salvoEm: number; aoContinuar: () => void; aoDescartar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  const textoId = useId();
  const { data, hora } = dataHoraDoRascunho(salvoEm);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div
      ref={ref}
      role="alertdialog"
      aria-labelledby={tituloId}
      aria-describedby={textoId}
      tabIndex={-1}
      data-testid="rascunho-aviso"
      className="rounded-md border border-subtle bg-status-warn-bg text-status-warn-text p-3 space-y-3 focus:outline-2 focus:outline-offset-2"
    >
      <p id={tituloId} className="font-semibold">
        Rascunho encontrado
      </p>
      <p id={textoId}>
        Você tem um rascunho deste formulário, de {data} às {hora}. Continuar de onde parou?
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={aoContinuar} className={`${BOTAO} bg-forest-ink text-paper`} data-testid="rascunho-continuar">
          Continuar rascunho
        </button>
        <button type="button" onClick={aoDescartar} className={`${BOTAO} border border-subtle bg-paper text-forest-ink`} data-testid="rascunho-descartar">
          Descartar rascunho
        </button>
      </div>
    </div>
  );
}

/** "Rascunho salvo neste aparelho às HH:MM". Discreto, sem região viva (não anuncia a cada tecla). */
export function IndicadorRascunho({ salvoEm }: { salvoEm: number | null }) {
  if (salvoEm === null) return null;
  return (
    <p className="text-app-label text-lichen" data-testid="rascunho-indicador">
      Rascunho salvo neste aparelho às {dataHoraDoRascunho(salvoEm).hora}
    </p>
  );
}

/** Pergunta do botão "Cancelar" quando há algo digitado. Só "Descartar" apaga. */
export function ConfirmarDescarte({ open, onOpenChange, aoDescartar }: { open: boolean; onOpenChange: (o: boolean) => void; aoDescartar: () => void }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} titulo="Descartar o que você digitou?" descricao="O rascunho deste formulário também será apagado do aparelho." maxW="lg">
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => onOpenChange(false)} className={`${BOTAO} border border-subtle text-forest-ink`}>
          Continuar preenchendo
        </button>
        <button
          type="button"
          onClick={() => {
            aoDescartar();
            onOpenChange(false);
          }}
          className={`${BOTAO} bg-status-block-bg text-status-block-text`}
          data-testid="rascunho-confirmar-descarte"
        >
          Descartar
        </button>
      </div>
    </Modal>
  );
}
