"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useDebounce } from "./useDebounce";
import { isFichaStatusTerminal } from "@/lib/ficha/status";
import { MSG_SESSAO_EXPIRADA, ehErroSessaoExpirada } from "@/lib/session-timeout";

/**
 * Hook de auto-save para Ficha (T-40.B Phase 1).
 *
 * Observa valores watched do form (RHF `watch()`) e dispara
 * `updateFichaBodyAction` após 1500ms de inatividade (debounce).
 *
 * **Contrato:**
 *   - estado: `idle` inicial; `saving` durante o POST; `saved` após sucesso;
 *     `error` se action retorna `ok: false` ou lança.
 *   - pula save quando `isReadOnly` (status terminal) — UI desabilita inputs
 *     e o hook early-returns.
 *   - pula save quando valores não mudaram desde último save (deep compare
 *     via JSON.stringify para estabilizar referência).
 *   - em caso de erro, mantém último valor salvo para retry quando próximo
 *     change disparar novo debounce.
 *
 * **Por que debounce 1500ms:** spec §6.5 princípio 10. Tempo suficiente
 * para o usuário digitar um campo sem disparar save por keystroke, mas
 * curto o suficiente para feedback "Salvo às HH:MM:SS" parecer responsivo.
 *
 * **Por que não AbortController:** server actions do Next.js usam POST
 * sem `fetch()` exposto — `useTransition` gerencia concurrency. Aqui
 * usamos `useEffect` + flag `isSaving` para evitar overlap de saves.
 *
 * @param opts Configuração do auto-save.
 */
export interface UseFichaAutoSaveOptions {
  readonly fichaId: string;
  readonly obraId: string;
  readonly feCode: string;
  readonly variante: string;
  readonly status: string;
  /** Versão da ficha carregada do servidor — base da concorrência otimista (T-196). */
  readonly versaoInicial?: number;
  /** Valores watched do form (RHF `watch()`). */
  readonly watchedValues: {
    readonly atributos: Record<string, unknown>;
    readonly resultado_bruto: Record<string, unknown>;
  };
  /** Server action importada (colocada em `app/(operacao)/fichas/[id]/grade/actions.ts`). */
  readonly action: (
    prev: unknown,
    formData: FormData
  ) => Promise<{ ok: boolean; versao?: number; error?: string; conflito?: boolean }>;
  /** Delay em ms (default 1500). */
  readonly delayMs?: number;
}

/**
 * `conflict` (T-196): outra pessoa gravou a ficha (ou ela foi finalizada)
 * depois que esta tela carregou. O auto-save para até a página ser
 * recarregada — insistir sobrescreveria o trabalho do outro.
 */
export type AutoSaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";

export interface UseFichaAutoSaveResult {
  readonly status: AutoSaveStatus;
  readonly lastSavedAt: Date | null;
  readonly lastError: string | null;
  /** P-03: o save falhou porque a sessão venceu — a tela oferece o link para o login. */
  readonly sessaoExpirada: boolean;
  readonly versao: number | null;
  /**
   * Flush manual do auto-save — bypassa o debounce e usa os valores mais
   * recentes (não os debounced) para persistência imediata.
   *
   * Cenário: botão "Salvar rascunho" na action bar (spec §6.5.5). Usuário
   * acaba de digitar e clica salvar antes do debounce de 1500ms disparar;
   * sem flush, `doSave` usaria snapshot defasado (debounced).
   *
   * No-op quando:
   *   - já está salvando (isSaving.current=true)
   *   - valores não mudaram desde último save
   *   - ficha em status terminal (read-only)
   *
   * Retorna true se o save foi disparado (ou já estava cached), false se
   * ainda está em andamento.
   *
   * **T-40.B Phase 2c (2026-08-05).**
   */
  readonly flush: () => Promise<boolean>;
  /** Versão que o servidor conhece agora (não espera o render): quem assina logo depois do `flush` precisa dela. */
  readonly versaoAtual: () => number | undefined;
}

export function useFichaAutoSave(
  opts: UseFichaAutoSaveOptions
): UseFichaAutoSaveResult {
  const { fichaId, feCode, variante, status, versaoInicial, watchedValues, action, delayMs = 1500 } = opts;

  const [autoStatus, setAutoStatus] = useState<AutoSaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [versao, setVersao] = useState<number | null>(null);
  const [sessaoExpirada, setSessaoExpirada] = useState(false);

  // Último payload persistido — usado para skip se valores não mudaram.
  const lastSavedJson = useRef<string>("");
  // Flag para suprimir o save inicial (mount com valores ainda unchanged).
  const hasInitialized = useRef(false);
  // Lock para não sobrepor saves concorrentes.
  const isSaving = useRef(false);
  // T-196: versão que o servidor conhece (enviada em cada save) e trava de
  // conflito. Refs: o save seguinte precisa do valor já, sem esperar render.
  const versaoRef = useRef<number | undefined>(versaoInicial);
  const emConflito = useRef(false);
  // Ref sempre sincronizado com `watchedValues` (não debounced) para que
  // `flush()` consiga salvar valores frescos antes do debounce disparar.
  // (T-40.B Phase 2c — 2026-08-05)
  const latestValuesRef = useRef(watchedValues);
  latestValuesRef.current = watchedValues;

  const isReadOnly = isFichaStatusTerminal(status);
  const isReadOnlyRef = useRef(isReadOnly);
  isReadOnlyRef.current = isReadOnly;
  // Resultado do último save — `regravarSeMudou` só insiste após sucesso.
  const ultimoSaveOk = useRef(false);
  const debouncedValues = useDebounce(watchedValues, delayMs);

  // Snapshot estável do que vai para o server action (debounced).
  const snapshotJson = JSON.stringify({
    atributos: debouncedValues.atributos,
    resultado_bruto: debouncedValues.resultado_bruto,
  });

  // Núcleo de save — aceita valores override (para flush) ou usa debounced.
  const doSave = useCallback(
    async (valuesOverride?: {
      atributos: Record<string, unknown>;
      resultado_bruto: Record<string, unknown>;
    }) => {
      if (isReadOnly || emConflito.current) return false;
      // Save em andamento: não descarta — o `finally` regrava se, ao
      // terminar, o que está na tela for diferente do que foi salvo (T-196).
      if (isSaving.current) return false;
      const vals = valuesOverride ?? debouncedValues;
      const json = JSON.stringify({
        atributos: vals.atributos,
        resultado_bruto: vals.resultado_bruto,
      });
      if (lastSavedJson.current === json) {
        // Sem mudanças desde último save.
        return true;
      }

      isSaving.current = true;
      setAutoStatus("saving");
      setLastError(null);

      try {
        const fd = new FormData();
        fd.set("fichaId", fichaId);
        fd.set("feCode", feCode);
        fd.set("variante", variante);
        fd.set("status", status);
        if (versaoRef.current !== undefined) fd.set("versao", String(versaoRef.current));
        fd.set("atributos", JSON.stringify(vals.atributos));
        fd.set("resultado_bruto", JSON.stringify(vals.resultado_bruto));

        const result = await action(null, fd);
        ultimoSaveOk.current = result.ok;
        if (result.ok) {
          lastSavedJson.current = json;
          setLastSavedAt(new Date());
          setSessaoExpirada(false);
          setAutoStatus("saved");
          if (typeof result.versao === "number") {
            versaoRef.current = result.versao;
            setVersao(result.versao);
          }
          return true;
        } else {
          setSessaoExpirada(false);
          setLastError(result.error ?? "Falha ao salvar.");
          if (result.conflito) emConflito.current = true;
          setAutoStatus(result.conflito ? "conflict" : "error");
          return false;
        }
      } catch (err) {
        ultimoSaveOk.current = false;
        const expirou = ehErroSessaoExpirada(err);
        setSessaoExpirada(expirou);
        setLastError(
          expirou ? MSG_SESSAO_EXPIRADA : err instanceof Error ? err.message : "Erro inesperado."
        );
        setAutoStatus("error");
        return false;
      } finally {
        isSaving.current = false;
        regravarSeMudou.current();
      }
    },
    [
      fichaId,
      feCode,
      variante,
      status,
      isReadOnly,
      debouncedValues.atributos,
      debouncedValues.resultado_bruto,
      action,
    ]
  );

  // T-196: edição feita enquanto um save estava em voo. O debounce dela vence
  // com `isSaving` ligado e era descartado; ao terminar o save, se a tela
  // difere do último payload salvo, grava de novo com os valores atuais.
  // Só após sucesso — depois de erro, quem dispara a nova tentativa é a
  // próxima edição (senão um servidor fora do ar viraria laço).
  const regravarSeMudou = useRef<() => void>(() => {});
  regravarSeMudou.current = () => {
    if (emConflito.current || lastSavedJson.current === "") return;
    const atual = JSON.stringify({
      atributos: latestValuesRef.current.atributos,
      resultado_bruto: latestValuesRef.current.resultado_bruto,
    });
    if (atual !== lastSavedJson.current && ultimoSaveOk.current) {
      void doSave(latestValuesRef.current);
    }
  };

  // T-196: aviso do navegador ao fechar/recarregar com alteração não salva
  // (digitando, salvando, erro ou conflito). Lê refs na hora do evento.
  useEffect(() => {
    const aoSair = (e: BeforeUnloadEvent) => {
      if (!hasInitialized.current || isReadOnlyRef.current) return;
      const atual = JSON.stringify({
        atributos: latestValuesRef.current.atributos,
        resultado_bruto: latestValuesRef.current.resultado_bruto,
      });
      if (atual === lastSavedJson.current && !isSaving.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", aoSair);
    return () => window.removeEventListener("beforeunload", aoSair);
  }, []);

  // Flush — usa valores mais recentes (não debounced) via ref.
  const flush = useCallback(async () => {
    return doSave(latestValuesRef.current);
  }, [doSave]);

  const versaoAtual = useCallback(() => versaoRef.current, []);

  useEffect(() => {
    // Pula o fire inicial (mount com valores originais da ficha — não há
    // mudança para salvar).
    if (!hasInitialized.current) {
      hasInitialized.current = true;
      lastSavedJson.current = snapshotJson;
      return;
    }
    doSave();
    // Não inclui doSave (instável) — controlamos via snapshotJson.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotJson]);

  return {
    status: autoStatus,
    lastSavedAt,
    lastError,
    sessaoExpirada,
    versao,
    flush,
    versaoAtual,
  };
}
