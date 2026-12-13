"use client";

import { useCadastroNaUrl } from "@/lib/hooks/useCadastroNaUrl";
import { DosagemFormPanel, type DosagemFormPanelProps } from "./dosagem/DosagemFormPanel";

/**
 * Cadastro de dosagem em `/estudos`, aberto por `?novo=dosagem` (T-165 f3).
 * O `DosagemFormPanel` já é um `FormPanel`, então aqui só entra o estado na
 * URL — embrulhá-lo num `CadastroFlutuante` daria painel dentro de painel.
 */
export function DosagemCadastroNaUrl(
  props: Omit<DosagemFormPanelProps, "open" | "onOpenChange" | "dosagem" | "defaultOpen">
) {
  const { aberto, setAberto } = useCadastroNaUrl("dosagem");
  return <DosagemFormPanel {...props} open={aberto} onOpenChange={setAberto} />;
}
