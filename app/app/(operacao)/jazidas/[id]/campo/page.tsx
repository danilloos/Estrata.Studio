/**
 * Tela — Ficha de campo Etapa 1 (T-125), rota mobile-first separada do
 * detalhe da jazida.
 *
 * Não é uma aba de `JazidaDetalheTabs` de propósito: aquela barra já tem 7
 * abas desktop-oriented (grid de campos largos), e a ficha de campo é
 * layout mobile puro (max-w-md, alvos de toque ≥44px) pensado pra ser
 * aberto no celular em campo — misturar os dois layouts numa mesma casca
 * de abas prejudicaria os dois.
 */

import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { getJazidaById } from "@/lib/jazida/queries";
import { FichaCampoEtapa1Panel } from "../../FichaCampoEtapa1Panel";

export default async function FichaCampoPage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const jazida = await getJazidaById(params.id);
  if (!jazida) notFound();

  return (
    <div className="space-y-5 p-4 max-w-md mx-auto">
      <BackLink href={`/jazidas/${jazida.id}`} label={jazida.codigo} />
      <FichaCampoEtapa1Panel jazidaId={jazida.id} />
    </div>
  );
}
