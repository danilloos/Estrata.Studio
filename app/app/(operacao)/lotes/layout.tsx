import { redirect } from "next/navigation";
import { podeFiscalizarUsina, podeVerRelatorios, requireActiveObra } from "@/lib/auth";
import { AVISO_SEM_ACESSO_TELA } from "@/lib/home/schema";

/**
 * Guarda única de `/lotes` e de tudo abaixo dele (lista e detalhe): campo, segunda rodada.
 * Abre quem vê relatórios (gestor, operador, leitor, administrador) ou o fiscal da usina; o apontador volta à
 * tela inicial com o aviso. As duas funções são as de sempre (SEC-5 item 4), sem lista de papéis aqui.
 * Sem obra ativa válida, `requireActiveObra` manda para `/obras`.
 */
export default async function LotesLayout({ children }: { children: React.ReactNode }) {
  const obraId = await requireActiveObra();
  const veRelatorios = await podeVerRelatorios(obraId);
  if (!veRelatorios && !(await podeFiscalizarUsina(obraId))) redirect(`/home?aviso=${AVISO_SEM_ACESSO_TELA}`);
  return children;
}
