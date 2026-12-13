"use client";

import type { ReactNode } from "react";
import { FormPanel } from "@/components/ui/FormPanel";
import { useCadastroNaUrl } from "@/lib/hooks/useCadastroNaUrl";

export interface CadastroFlutuanteProps {
  title: string;
  subtitle?: string;
  ctaLabel: string;
  /**
   * Valor de `?novo=` que abre ESTE painel. Default "1". Só precisa mudar
   * quando a mesma tela hospeda mais de um cadastro (ex.: `/estudos` com
   * solo, concreto e dosagem) — senão `?novo=1` abriria todos juntos.
   */
  chave?: string;
  testId?: string;
  /**
   * Repassado ao `FormPanel`. `false` quando a permissão do cadastro não é
   * "pode escrever na obra" (ex.: fiscal da usina cadastra caminhão): a tela
   * decide com a própria função (SEC-5 item 4) e só monta o painel se pode.
   */
  somenteEscrita?: boolean;
  children: ReactNode;
}

/**
 * Cadastro flutuante com estado na URL (T-165 f3) — substitui as rotas
 * `/x/novo`, que viraram redirect para `/x?novo=1`.
 *
 * O painel está aberto enquanto `?novo=<chave>` estiver na URL. Isso resolve
 * o fechamento sem tocar nos formulários: todos eles já fazem
 * `router.push("/x")` (ou vão para o detalhe) depois de salvar, e esse push,
 * ao tirar o `?novo`, fecha o painel sozinho. Também é o que mantém vivos os
 * links e favoritos antigos para `/x/novo`.
 *
 * A lógica de URL mora em `useCadastroNaUrl`, compartilhada com o
 * `DosagemFormPanel`, que já é um `FormPanel` e não pode ser embrulhado.
 */
export function CadastroFlutuante({
  title,
  subtitle,
  ctaLabel,
  chave = "1",
  testId,
  somenteEscrita,
  children,
}: CadastroFlutuanteProps) {
  const { aberto, setAberto } = useCadastroNaUrl(chave);

  return (
    <FormPanel
      title={title}
      subtitle={subtitle}
      ctaLabel={ctaLabel}
      open={aberto}
      onOpenChange={setAberto}
      testId={testId}
      somenteEscrita={somenteEscrita}
    >
      {children}
    </FormPanel>
  );
}
