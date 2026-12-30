import { redirect } from "next/navigation";
import { podeVerLigantes, requireActiveObra } from "@/lib/auth";
import { AVISO_SEM_ACESSO_TELA } from "@/lib/home/schema";

/**
 * Guarda única de `/ligantes` e de tudo abaixo dele (painel e conta): a mesma regra de `/lotes` (SEC-5 item 4).
 * Gestão, operador, leitor e fiscal da usina abrem; o apontador volta à tela inicial com o aviso. O que cada um
 * vê dentro da conta e o que pode fazer vem do banco (RLS) e das funções de papel de cada botão.
 */
export default async function LigantesLayout({ children }: { children: React.ReactNode }) {
  const obraId = await requireActiveObra();
  if (!(await podeVerLigantes(obraId))) redirect(`/home?aviso=${AVISO_SEM_ACESSO_TELA}`);
  return children;
}
