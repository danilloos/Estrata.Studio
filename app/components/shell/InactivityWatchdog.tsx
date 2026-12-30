"use client";

import { useEffect, useRef, useState } from "react";
import { logoutAction } from "@/lib/logout";
import { limparAoExpirarSessao } from "@/lib/offline/db";
import { EVENTO_SESSAO_EXPIRADA, INACTIVITY_TIMEOUT_MS, ehErroSessaoExpirada } from "@/lib/session-timeout";
import { AvisoSessaoExpirada } from "./AvisoSessaoExpirada";

/**
 * Watchdog de inatividade — camada de UX do timeout de 1h.
 *
 * **Não é a garantia.** A garantia é o middleware (`lib/session-timeout.ts`):
 * ele carimba `pavicycle_last_seen` a cada request e derruba a sessão no
 * servidor. Este componente existe porque o middleware só age quando há
 * request — uma aba parada continuaria mostrando dado da obra na tela até
 * alguém clicar. Aqui o logout dispara sozinho ao completar a janela.
 *
 * Atividade = qualquer um dos eventos de `EVENTOS`, mais o retorno da aba ao
 * primeiro plano (`visibilitychange`): quem volta de outra aba depois de 2h
 * cai no logout imediatamente, sem esperar um novo ciclo.
 *
 * O timer é rearmado por `resetar()` em vez de contar num intervalo — um
 * `setTimeout` único é mais barato que polling e não acorda a aba à toa.
 *
 * Aviso de sessão expirada (todas as telas autenticadas), SÓ no caminho em
 * que a pessoa está na tela e uma server action falha porque a sessão já
 * caiu (`unhandledrejection` com o erro "unexpected response" do Next, ver
 * `ehErroSessaoExpirada`): aparece `AvisoSessaoExpirada`, sem apagar o digitado.
 * O timer de 1h NÃO usa o aviso: continua encerrando a sessão e saindo da tela.
 * A ficha trata o próprio erro e segue com o aviso dela.
 */
/**
 * `focus` NÃO entra: voltar para a aba não é atividade — se entrasse, uma
 * máquina que hibernou 3h ganharia sessão nova só por reabrir a aba, que é
 * exatamente o caso que `visibilitychange` existe para pegar. `mousemove`
 * também fica de fora (ruidoso demais; interação real gera pointerdown).
 */
const EVENTOS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

/**
 * Várias abas: cada aba mede a inatividade em memória, e uma aba esquecida completaria 1 h e encerraria a sessão de
 * todas, mesmo com outra aba em uso. Por isso a última atividade também vai ao `localStorage` (só um carimbo de tempo,
 * no máximo a cada 10 s) e a saída usa o MAIOR instante entre o desta aba e o do armazenamento. Armazenamento
 * indisponível (modo privado, bloqueado): tudo em try/catch e vale o comportamento de antes, por aba.
 * Nome com o do produto, como os rascunhos (`lib/rascunho/armazenamento.ts`).
 *
 * Convivência com o servidor: o middleware continua sendo quem decide. Ele carimba `pavicycle_last_seen` a cada pedido
 * e derruba a sessão se o carimbo passar de 1 h. Quando TODAS as abas ficam 1 h paradas, nenhuma faz pedido nem grava
 * atividade: este relógio e o do servidor vencem juntos e a saída é a de sempre. Aba em uso que não faz pedido ao
 * servidor por 1 h (só digita ou rola) continua sujeita ao servidor no próximo pedido, como antes desta mudança.
 */
const CHAVE_ATIVIDADE = "estrata.atividade";
const INTERVALO_GRAVACAO_MS = 10_000;

function lerAtividadeDoArmazenamento(agora: number): number {
  try {
    const t = Number(window.localStorage.getItem(CHAVE_ATIVIDADE));
    // Carimbo ilegível, velho demais para importar ou no futuro (relógio adiantado de outra aba) não vale.
    return Number.isFinite(t) && t > 0 && t <= agora ? t : 0;
  } catch {
    return 0;
  }
}

function gravarAtividadeNoArmazenamento(agora: number): void {
  try {
    window.localStorage.setItem(CHAVE_ATIVIDADE, String(agora));
  } catch {
    // sem armazenamento: cada aba mede sozinha, como antes
  }
}

export function InactivityWatchdog() {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ultimaAtividadeRef = useRef(Date.now());
  const derrubandoRef = useRef(false);
  const ultimaGravacaoRef = useRef(0);
  const [expirada, setExpirada] = useState(false);

  useEffect(() => {
    /** Última atividade de qualquer aba: o maior entre o instante desta aba e o do armazenamento. */
    function ultimaAtividade(): number {
      return Math.max(ultimaAtividadeRef.current, lerAtividadeDoArmazenamento(Date.now()));
    }

    async function derrubar() {
      // Guarda de reentrância: `visibilitychange` e o timer podem disparar
      // juntos; duas chamadas de logoutAction() dariam erro de navegação.
      if (derrubandoRef.current) return;
      derrubandoRef.current = true;
      try {
        // T-214 B-02: por inatividade a fila NÃO é apagada (a pessoa não
        // escolheu sair); só os caches de página e ops antigas sem origem.
        // Falha aqui não pode impedir o logout.
        await limparAoExpirarSessao();
      } catch {
        // segue o logout mesmo sem conseguir limpar
      }
      // Único acréscimo ao caminho do `main`: leva a tela de origem para o login voltar a ela.
      await logoutAction(`${window.location.pathname}${window.location.search}`);
    }

    /** Ação sem sessão (a pessoa está na tela e clicou): o Next lança o erro genérico e ninguém o tratou. */
    function aoRejeitar(ev: PromiseRejectionEvent) {
      if (ehErroSessaoExpirada(ev.reason)) setExpirada(true);
    }

    /** Só derruba se a janela realmente passou — timer de aba em segundo
     *  plano é throttled e a máquina pode ter dormido no meio. O relógio é a
     *  fonte, o `setTimeout` é só o agendador. */
    function verificar() {
      if (Date.now() - ultimaAtividade() >= INACTIVITY_TIMEOUT_MS) {
        void derrubar();
      } else {
        agendar();
      }
    }

    function agendar() {
      if (timerRef.current) clearTimeout(timerRef.current);
      const restante = INACTIVITY_TIMEOUT_MS - (Date.now() - ultimaAtividade());
      timerRef.current = setTimeout(verificar, Math.max(0, restante));
    }

    function resetar() {
      if (derrubandoRef.current) return;
      const agora = Date.now();
      ultimaAtividadeRef.current = agora;
      if (agora - ultimaGravacaoRef.current >= INTERVALO_GRAVACAO_MS) {
        ultimaGravacaoRef.current = agora;
        gravarAtividadeNoArmazenamento(agora);
      }
      agendar();
    }

    /** Outra aba gravou atividade: rearma o relógio com o instante novo. */
    function aoMudarArmazenamento(ev: StorageEvent) {
      if (ev.key === CHAVE_ATIVIDADE && !derrubandoRef.current) agendar();
    }

    /** Voltar para a aba depois de dormir: checa o relógio antes de rearmar —
     *  senão uma máquina que hibernou 3h "ganharia" mais 1h de sessão. */
    function aoTrocarVisibilidade() {
      if (document.visibilityState === "visible") verificar();
    }

    resetar();
    for (const evento of EVENTOS) {
      window.addEventListener(evento, resetar, { passive: true });
    }
    document.addEventListener("visibilitychange", aoTrocarVisibilidade);
    window.addEventListener("unhandledrejection", aoRejeitar);
    window.addEventListener("storage", aoMudarArmazenamento);
    // F8: formulário que tratou o erro de sessão repassa por `avisarSeSessaoExpirada`.
    const aoAvisar = () => setExpirada(true);
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, aoAvisar);

    return () => {
      window.removeEventListener(EVENTO_SESSAO_EXPIRADA, aoAvisar);
      if (timerRef.current) clearTimeout(timerRef.current);
      for (const evento of EVENTOS) {
        window.removeEventListener(evento, resetar);
      }
      document.removeEventListener("visibilitychange", aoTrocarVisibilidade);
      window.removeEventListener("unhandledrejection", aoRejeitar);
      window.removeEventListener("storage", aoMudarArmazenamento);
    };
  }, []);

  return expirada ? <AvisoSessaoExpirada aoFechar={() => setExpirada(false)} /> : null;
}
