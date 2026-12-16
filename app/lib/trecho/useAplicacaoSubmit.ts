"use client";

import { useRef, useState } from "react";
import {
  createAplicacaoAction,
  type CreateAplicacaoState,
} from "@/app/(operacao)/aplicacoes/actions";
import { buildAplicacaoOp, uuid } from "@/lib/offline/queue";
import { enqueueOfflineOp, isNetworkError, isOffline } from "@/lib/offline/submit";
import type { AplicacaoFormValues } from "./aplicacao/schema";

/**
 * Orquestração de submit compartilhada entre `AplicacaoFormPanel` (T-28,
 * desktop) e `AplicacaoCampoWizard` (T-30, mobile) — mesma FormData, mesma
 * lógica online/offline (T-60), só a apresentação difere entre os 2
 * callers. Extraído na 2ª ocorrência (regra do projeto, CLAUDE.md SEC-2 #1)
 * — code-audit 2026-08-20 pegou a duplicação de ~80 linhas antes do commit.
 */

export function buildAplicacaoFormData(values: AplicacaoFormValues): FormData {
  const fd = new FormData();
  fd.append("rodovia", values.rodovia);
  fd.append("km_inicial", String(values.km_inicial));
  fd.append("km_final", String(values.km_final));
  fd.append("sentido", values.sentido);
  fd.append("pista", values.pista);
  fd.append("faixa", values.faixa);
  fd.append("latitude", String(values.latitude));
  fd.append("longitude", String(values.longitude));
  if (values.lote_id) fd.append("lote_id", values.lote_id);
  if (values.usina_id) fd.append("usina_id", values.usina_id);
  if (values.periodo_medicao_id) fd.append("periodo_medicao_id", values.periodo_medicao_id);
  fd.append("data_aplicacao", values.data_aplicacao);
  fd.append("motivo_aplicacao", values.motivo_aplicacao);
  fd.append("espessura_mm", String(values.espessura_mm));
  fd.append("area_m2", String(values.area_m2));
  fd.append("quantidade_t", String(values.quantidade_t));
  if (values.temperatura_c !== undefined) {
    fd.append("temperatura_c", String(values.temperatura_c));
  }
  if (values.observacao) fd.append("observacao", values.observacao);
  return fd;
}

/** Resultado de 1 submit — o caller decide o que fazer a seguir (reset, redirect). */
export type AplicacaoSubmitOutcome =
  | { outcome: "created"; aplicacaoId: string }
  | { outcome: "queued_offline" }
  | { outcome: "failed" };

export interface UseAplicacaoSubmitResult {
  pending: boolean;
  state: CreateAplicacaoState;
  queuedOffline: boolean;
  submit: (values: AplicacaoFormValues) => Promise<AplicacaoSubmitOutcome>;
  /** Limpa mensagens de erro/sucesso (botão "Limpar" do form). */
  resetState: () => void;
}

export function useAplicacaoSubmit(): UseAplicacaoSubmitResult {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CreateAplicacaoState>(null);
  const [queuedOffline, setQueuedOffline] = useState(false);
  // 0199 (DECISÃO-231): identificador do envio, gerado no aparelho. Vale para este cadastro até gravar (servidor ou fila):
  // tentar de novo depois de falha reaproveita o identificador, e o banco devolve a mesma aplicação se a primeira gravou.
  const envioIdRef = useRef<string | null>(null);
  // Trava contra toque duplo no mesmo ciclo (`pending` só vale no desenho seguinte): o segundo toque recebe o resultado do primeiro.
  const emAndamento = useRef<Promise<AplicacaoSubmitOutcome> | null>(null);

  function submit(values: AplicacaoFormValues): Promise<AplicacaoSubmitOutcome> {
    if (emAndamento.current) return emAndamento.current;
    const p = enviar(values)
      .then((o) => {
        // Gravou (servidor ou fila): o próximo cadastro é outro envio. Falhou: o identificador fica para a nova tentativa.
        if (o.outcome !== "failed") envioIdRef.current = null;
        return o;
      })
      .finally(() => {
        emAndamento.current = null;
      });
    emAndamento.current = p;
    return p;
  }

  async function enviar(values: AplicacaoFormValues): Promise<AplicacaoSubmitOutcome> {
    const fd = buildAplicacaoFormData(values);
    envioIdRef.current ??= uuid();
    fd.append("envio_id", envioIdRef.current);
    setPending(true);
    try {
      if (isOffline()) {
        const queued = await enqueueOfflineOp(buildAplicacaoOp(fd));
        if (queued) {
          setState(null);
          setQueuedOffline(true);
          return { outcome: "queued_offline" };
        }
        setState({ ok: false, error: "Sem conexão e fila offline indisponível." });
        return { outcome: "failed" };
      }
      try {
        const result = await createAplicacaoAction(null, fd);
        setState(result);
        setQueuedOffline(false);
        if (result?.ok) {
          return { outcome: "created", aplicacaoId: result.aplicacaoId };
        }
        return { outcome: "failed" };
      } catch (err) {
        if (isNetworkError(err)) {
          const queued = await enqueueOfflineOp(buildAplicacaoOp(fd));
          if (queued) {
            setState(null);
            setQueuedOffline(true);
            return { outcome: "queued_offline" };
          }
        }
        throw err;
      }
    } finally {
      setPending(false);
    }
  }

  function resetState() {
    envioIdRef.current = null; // "Limpar": é outro cadastro
    setState(null);
    setQueuedOffline(false);
  }

  return { pending, state, queuedOffline, submit, resetState };
}
