"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { inputCls } from "@/components/ui/inputCls";
import {
  MOTIVOS_ASSUNCAO,
  MOTIVO_ASSUNCAO_LABEL,
  MOTIVO_TEXTO_MAX,
  motivoAssuncaoSchema,
  type MotivoAssuncao,
  type MotivoAssuncaoInput,
} from "@/lib/platform/schema";

export interface MotivoAssuncaoDialogProps {
  clienteNome: string;
  pending: boolean;
  erro: string | null;
  onConfirmar: (motivo: MotivoAssuncaoInput) => void;
  onCancelar: () => void;
}

/**
 * T-262 (DECISÃO-98) — o Master informa o motivo antes de assumir um cliente.
 * Lista + texto curto (obrigatório em "Outro"). Voltar ao cliente de origem não passa aqui.
 */
export function MotivoAssuncaoDialog({ clienteNome, pending, erro, onConfirmar, onCancelar }: MotivoAssuncaoDialogProps) {
  const [tipo, setTipo] = useState<MotivoAssuncao>("suporte_cliente");
  const [texto, setTexto] = useState("");
  const [erroLocal, setErroLocal] = useState<string | null>(null);

  function confirmar() {
    const r = motivoAssuncaoSchema.safeParse({ tipo, texto: texto || undefined });
    if (!r.success) {
      setErroLocal(r.error.issues[0]?.message ?? "Informe o motivo.");
      return;
    }
    setErroLocal(null);
    onConfirmar(r.data);
  }

  const msg = erroLocal ?? erro;

  return (
    <Modal
      open
      onOpenChange={(o) => {
        if (!o && !pending) onCancelar();
      }}
      titulo={`Assumir ${clienteNome}`}
      descricao="O motivo fica registrado e o administrador do cliente poderá vê-lo."
      maxW="lg"
    >
      <div className="flex flex-col gap-3">
        <label>
          <span className="mb-1 block text-app-label text-lichen">Motivo</span>
          <select value={tipo} onChange={(e) => setTipo(e.target.value as MotivoAssuncao)} className={inputCls(false)}>
            {MOTIVOS_ASSUNCAO.map((m) => (
              <option key={m} value={m}>
                {MOTIVO_ASSUNCAO_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-app-label text-lichen">
            Detalhe {tipo === "outro" ? "(obrigatório)" : "(opcional)"}
          </span>
          <input
            type="text"
            value={texto}
            maxLength={MOTIVO_TEXTO_MAX}
            onChange={(e) => setTexto(e.target.value)}
            className={inputCls(false)}
          />
        </label>
        {msg && (
          <p role="alert" className="text-app-label text-status-block-text">
            {msg}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={onCancelar}>
            Cancelar
          </button>
          <button type="button" className="btn btn-fill btn-sm" disabled={pending} onClick={confirmar}>
            Assumir cliente
          </button>
        </div>
      </div>
    </Modal>
  );
}
