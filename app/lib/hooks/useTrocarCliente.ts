"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { trocarClienteAction } from "@/lib/platform/actions";
import type { MotivoAssuncaoInput } from "@/lib/platform/schema";

/**
 * T-209 — troca o cliente ativo do Master Admin e leva a `/obras` (a obra
 * ativa era do cliente anterior). Compartilhado pelo seletor da barra e pela
 * tela de escolha depois do login.
 *
 * T-262 (DECISÃO-98): assumir outro cliente pede o motivo antes. `trocar` só abre o
 * pedido (`alvo`); `confirmarMotivo` faz a troca. Voltar à origem troca direto.
 */
export function useTrocarCliente(origemId?: string, proximo?: string) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<{ id: string; nome: string; aoTrocar?: () => void } | null>(null);

  function executar(tenantId: string, motivo: MotivoAssuncaoInput | undefined, aoTrocar?: () => void) {
    setErro(null);
    startTransition(async () => {
      const r = await trocarClienteAction(tenantId, motivo);
      if (!r.ok) {
        setErro(r.error ?? "Falha ao trocar de cliente.");
        return;
      }
      setAlvo(null);
      aoTrocar?.();
      // `proximo` (tela de origem do login, já saneada) segue para a escolha de obra, que a aplica.
      router.push(proximo ? `/obras?next=${encodeURIComponent(proximo)}` : "/obras");
      router.refresh();
    });
  }

  function trocar(tenantId: string, nome: string, aoTrocar?: () => void) {
    if (tenantId === origemId) {
      executar(tenantId, undefined, aoTrocar);
      return;
    }
    setErro(null);
    setAlvo({ id: tenantId, nome, aoTrocar });
  }

  function confirmarMotivo(motivo: MotivoAssuncaoInput) {
    if (alvo) executar(alvo.id, motivo, alvo.aoTrocar);
  }

  function cancelarMotivo() {
    setAlvo(null);
    setErro(null);
  }

  return { trocar, pending, erro, alvo, confirmarMotivo, cancelarMotivo };
}
