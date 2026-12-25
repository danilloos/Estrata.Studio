"use client";

import { useState } from "react";
import { trocarMotoristaAction } from "@/lib/caminhao/actions";
import { formatarTelefone, normalizarWhatsapp } from "@/lib/domain/telefone";
import type { MotoristaAtual } from "@/lib/caminhao/schema";
import { inputCls } from "@/components/ui/inputCls";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * Motorista do caminhão (T-250, DECISÃO-79): "Motorista: Fulano ((71) 99999-8888)" + "Trocar".
 * A troca vale para o caminhão (`trocar_motorista_caminhao`). Sem motorista, o formulário
 * já abre (a saída exige). Usado em `/caminhoes` e na saída (`/saidas`).
 * `podeTrocar` vem de `podeCadastrarCaminhao` (a mesma função da action).
 */
export interface MotoristaCampoProps {
  caminhaoId: string;
  motorista: MotoristaAtual | null;
  podeTrocar: boolean;
  onTrocado?: (m: MotoristaAtual) => void;
}

export function MotoristaCampo({ caminhaoId, motorista, podeTrocar, onTrocado }: MotoristaCampoProps) {
  const [editando, setEditando] = useState(!motorista);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function salvar(form: HTMLFormElement) {
    setPending(true);
    setErro(null);
    setErros({});
    const fd = new FormData(form);
    fd.set("caminhao_id", caminhaoId);
    try {
      const r = await trocarMotoristaAction(null, fd);
      if (!r?.ok) {
        setErro(r && !r.ok ? (r.error ?? "Falha ao trocar o motorista.") : "Falha ao trocar o motorista.");
        if (r && !r.ok && r.fieldErrors) setErros(r.fieldErrors);
        return;
      }
      setEditando(false);
      const digitado = String(fd.get("motorista_whatsapp") ?? "");
      onTrocado?.({
        nome: String(fd.get("motorista_nome") ?? "").trim(),
        // Mesmo formato gravado no banco (E.164), para o link do WhatsApp sair certo.
        whatsapp: normalizarWhatsapp(digitado) ?? digitado,
      });
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede. Confira a conexão e tente de novo.");
    } finally {
      setPending(false);
    }
  }

  const resumo = motorista ? `${motorista.nome} (${formatarTelefone(motorista.whatsapp)})` : "não informado";

  return (
    <div className="space-y-2" data-testid={`motorista-${caminhaoId}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-app-body text-forest-ink">Motorista: {resumo}</span>
        {podeTrocar && motorista && !editando && (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className="px-3 min-h-[44px] rounded-md border border-subtle text-app-body font-semibold"
          >
            Trocar
          </button>
        )}
      </div>
      {podeTrocar && editando && (
        <form
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar(e.currentTarget);
          }}
        >
          <div>
            <label htmlFor={`mot-nome-${caminhaoId}`} className="block text-app-label font-semibold mb-1">Nome do motorista *</label>
            <input id={`mot-nome-${caminhaoId}`} name="motorista_nome" defaultValue={motorista?.nome ?? ""} maxLength={120}
              className={`${inputCls(!!erros.motorista_nome)} min-h-[44px]`} />
            {erros.motorista_nome && <p className="text-app-label text-status-block-text mt-1">{erros.motorista_nome}</p>}
          </div>
          <div>
            <label htmlFor={`mot-zap-${caminhaoId}`} className="block text-app-label font-semibold mb-1">WhatsApp *</label>
            <input id={`mot-zap-${caminhaoId}`} name="motorista_whatsapp" type="tel" inputMode="tel"
              defaultValue={motorista ? formatarTelefone(motorista.whatsapp) : ""} placeholder="(71) 99999-8888"
              className={`${inputCls(!!erros.motorista_whatsapp)} min-h-[44px]`} />
            {erros.motorista_whatsapp && <p className="text-app-label text-status-block-text mt-1">{erros.motorista_whatsapp}</p>}
          </div>
          {erro && <p role="alert" className="sm:col-span-2 text-app-body text-status-block-text">{erro}</p>}
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" disabled={pending}
              className="px-4 min-h-[44px] bg-forest-ink text-paper rounded-md font-semibold text-app-body disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap">
              <SalvarIcon width={20} height={20} />
              {pending ? "Salvando…" : "Salvar motorista"}
            </button>
            {motorista && (
              <button type="button" onClick={() => setEditando(false)}
                className="px-4 min-h-[44px] rounded-md border border-subtle text-app-body">
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
