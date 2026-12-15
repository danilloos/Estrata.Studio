"use client";

/**
 * Ponto comum do rascunho automático (dosagem, NC, descarga).
 *
 * - Guarda no aparelho, com atraso, os `valores` (só os `campos` da lista branca) quando a pessoa MUDA algo
 *   em relação ao que o formulário tinha ao abrir. Formulário intacto não gera rascunho.
 * - Ao abrir (`ativo` e `habilitado`), se há rascunho válido e diferente do que está na tela, devolve `aviso`.
 *   Nada é preenchido sozinho: o formulário chama `continuar()` ou `descartarAviso()`. Enquanto o aviso está
 *   aberto, nada é gravado (o rascunho antigo não é sobrescrito).
 * - `apagar()` é para salvar com sucesso e para "Cancelar" confirmado. Desmontar NÃO apaga (sessão perdida,
 *   navegação, recarregar). Esc, clique fora e "X" do painel também não passam por aqui.
 * - Sem contexto (usuário/cliente/obra desconhecidos) ou sem armazenamento: não faz nada.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { apagarRascunho, gravarRascunho, lerRascunho, type FormularioRascunho, type Rascunho } from "./armazenamento";
import { formaParaComparar, soCamposPermitidos } from "./campos";
import { contextoRascunho } from "./contexto";

/** Atraso entre a última tecla e o salvamento. */
export const ATRASO_RASCUNHO_MS = 600;

export interface OpcoesRascunho {
  form: FormularioRascunho;
  /** `null` = formulário novo; id da dosagem, código da carga etc. = alvo específico. */
  alvo: string | null;
  /** O formulário está aberto (painel aberto; tela própria = sempre `true`). */
  ativo: boolean;
  /** Falso onde não se pode editar (ex.: dosagem aprovada) ou quando o alvo ainda não está pronto. */
  habilitado?: boolean;
  valores: Record<string, unknown>;
  /** Lista branca de campos que podem ir ao rascunho. */
  campos: readonly string[];
}

export function useRascunho({ form, alvo, ativo, habilitado = true, valores, campos }: OpcoesRascunho) {
  const ligado = ativo && habilitado;
  const json = JSON.stringify(soCamposPermitidos(valores, campos));
  const jsonRef = useRef(json);
  jsonRef.current = json;
  /** Valores no momento em que o formulário abriu: só o que difere disso vira rascunho. */
  const baseRef = useRef<string | null>(null);
  const [aviso, setAviso] = useState<Rascunho | null>(null);
  const [salvoEm, setSalvoEm] = useState<number | null>(null);

  // Outro formulário ou outro alvo (ex.: outra carga): recomeça.
  useEffect(() => {
    baseRef.current = null;
    setAviso(null);
    setSalvoEm(null);
  }, [form, alvo]);

  // Abriu: procura rascunho válido que ainda não está na tela.
  useEffect(() => {
    if (!ligado) return;
    const ctx = contextoRascunho();
    if (!ctx) return;
    if (baseRef.current === null) baseRef.current = jsonRef.current;
    const r = lerRascunho(ctx, form, alvo);
    if (r && formaParaComparar(JSON.stringify(r.valores)) !== formaParaComparar(jsonRef.current)) setAviso(r);
  }, [ligado, form, alvo]);

  // Guarda com atraso.
  const jsonAtrasado = useDebounce(json, ATRASO_RASCUNHO_MS);
  useEffect(() => {
    if (!ligado || aviso) return;
    const ctx = contextoRascunho();
    if (!ctx) return;
    // Valor atrasado ainda velho (o formulário mudou agora há pouco, ex.: sugestão do sistema): espera alcançar.
    if (jsonAtrasado !== jsonRef.current) return;
    if (baseRef.current === null) {
      baseRef.current = jsonAtrasado;
      return;
    }
    // Igual ao estado inicial (nada digitado pela pessoa; ausente e "" contam igual): nunca vira rascunho.
    if (formaParaComparar(jsonAtrasado) === formaParaComparar(baseRef.current)) return;
    const agora = Date.now();
    if (gravarRascunho(ctx, form, alvo, JSON.parse(jsonAtrasado) as Record<string, unknown>, agora)) setSalvoEm(agora);
  }, [jsonAtrasado, ligado, aviso, form, alvo]);

  /** "Continuar rascunho": devolve os valores guardados para o formulário aplicar (campo a campo, com validação). */
  const continuar = useCallback((): Record<string, unknown> | null => {
    const v = aviso?.valores ?? null;
    setAviso(null);
    return v;
  }, [aviso]);

  const apagarGuardado = useCallback(() => {
    const ctx = contextoRascunho();
    if (ctx) apagarRascunho(ctx, form, alvo);
    setAviso(null);
    setSalvoEm(null);
  }, [form, alvo]);

  /** "Descartar rascunho" no aviso. */
  const descartarAviso = apagarGuardado;

  /** Salvou com sucesso ou "Cancelar" confirmado: apaga e recomeça a comparação. */
  const apagar = useCallback(() => {
    baseRef.current = null;
    apagarGuardado();
  }, [apagarGuardado]);

  /** Há algo digitado (ou um rascunho esperando resposta) que se perderia ao cancelar? */
  const temAlgo = useCallback(() => aviso !== null || (baseRef.current !== null && formaParaComparar(jsonRef.current) !== formaParaComparar(baseRef.current)), [aviso]);

  return { aviso, salvoEm, continuar, descartarAviso, apagar, temAlgo };
}
