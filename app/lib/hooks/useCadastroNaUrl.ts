"use client";

import { useSearchParams } from "next/navigation";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";

/**
 * Estado aberto/fechado de um cadastro flutuante guardado na URL, em
 * `?novo=<chave>` (T-165 f3).
 *
 * Extraído de `CadastroFlutuante` na segunda ocorrência: o
 * `DosagemFormPanel` já é um `FormPanel` e não pode ser embrulhado por outro,
 * então ele consome só a lógica, não o painel.
 *
 * Abrir/fechar usa `push` (o Voltar do navegador fecha o painel) e
 * `scroll: false` (abrir o cadastro não pode jogar a listagem para o topo).
 */
export function useCadastroNaUrl(chave = "1") {
  const searchParams = useSearchParams();
  const patchSearchParams = usePatchSearchParams();
  return {
    aberto: searchParams.get("novo") === chave,
    setAberto: (abrir: boolean) =>
      patchSearchParams({ novo: abrir ? chave : null }, { scroll: false }),
  };
}
