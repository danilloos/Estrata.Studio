import { redirect } from "next/navigation";
import { podeVerRelatorios, requireActiveObra } from "@/lib/auth";
import { AVISO_SEM_ACESSO_TELA } from "@/lib/home/schema";

/**
 * Guarda única de `/nfe` e de tudo abaixo dele: a nota traz preço e PDF. Abre quem vê relatórios, a mesma regra que o
 * banco aplica (0248); os demais voltam à tela inicial com o aviso, em vez de ver uma lista vazia.
 */
export default async function NfeLayout({ children }: { children: React.ReactNode }) {
  const obraId = await requireActiveObra();
  if (!(await podeVerRelatorios(obraId))) redirect(`/home?aviso=${AVISO_SEM_ACESSO_TELA}`);
  return children;
}
