import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { requireUser } from "@/lib/auth";
import { getEstudoSoloById } from "@/lib/estudo_solo/queries";
import { listJazidasForSelect } from "@/lib/jazida/queries";
import { EstudoSoloFormPanel } from "../EstudoSoloFormPanel";

export default async function EstudoSoloDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const [estudo, jazidas] = await Promise.all([getEstudoSoloById(id), listJazidasForSelect()]);
  if (!estudo) notFound();

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="estudo-solo-detalhe-page">
      <BackLink href="/estudos" label="Estudos" />
      <h1 className="font-sans font-bold text-forest-ink text-2xl">{estudo.numero} · {estudo.nome_fonte}</h1>
      <div className="bg-paper border border-subtle rounded-lg p-6">
        <EstudoSoloFormPanel estudo={estudo} jazidas={jazidas} />
      </div>
    </div>
  );
}
