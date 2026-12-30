"use client";

import { useState } from "react";

import { ImprimirIcon } from "@/components/icons/acao";
import { Modal } from "@/components/ui/Modal";
import { QrCode } from "@/components/ui/QrCode";
import { NOME_PRODUTO } from "@/lib/brand";

/**
 * EtiquetaEquipamento (QR, 2026-08-24) — botão + modal de impressão da
 * etiqueta QR do equipamento. `window.print()` + CSS `@media print` do
 * globals (`.print-area`): só a etiqueta sai na folha, o resto da tela
 * fica `visibility: hidden`.
 */
export function EtiquetaEquipamento({
  qrValue,
  codigo,
  descricao,
  marca,
}: {
  qrValue: string;
  codigo: string;
  descricao: string;
  marca: string | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="equipamento-btn-etiqueta"
        className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
      >
        <ImprimirIcon width={20} height={20} />
        Imprimir etiqueta QR
      </button>

      <Modal
        open={open}
        onOpenChange={setOpen}
        titulo="Etiqueta do equipamento"
        descricao="Imprima e cole no equipamento — a leitura pelo app mobile abre a ficha de ensaio com ele identificado."
        maxW="lg"
      >
        <div className="space-y-4">
          {/* Etiqueta em si — única área visível na impressão */}
          <div
            className="print-area bg-paper border border-subtle rounded-lg p-6 flex flex-col items-center gap-3 text-center"
            data-testid="equipamento-etiqueta"
          >
            <QrCode
              value={qrValue}
              label={codigo}
              size={200}
              ariaLabel={`QR Code do equipamento ${codigo}`}
            />
            <p className="font-mono text-2xl font-bold text-forest-ink">{codigo}</p>
            <p className="text-app-body text-forest-ink max-w-[280px]">{descricao}</p>
            {marca && <p className="text-app-label text-lichen">Marca: {marca}</p>}
            <p className="text-app-label text-mist">
              {NOME_PRODUTO} — leia para abrir a ficha de ensaio
            </p>
          </div>

          <div className="flex justify-end gap-2 print:hidden">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="btn btn-outline btn-sm"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              data-testid="equipamento-btn-imprimir"
              className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
            >
              <ImprimirIcon width={20} height={20} />
              Imprimir
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
