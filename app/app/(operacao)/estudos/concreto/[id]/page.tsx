import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { requireUser } from "@/lib/auth";
import { getEstudoConcretoById } from "@/lib/estudo_concreto/queries";
import { EstudoConcretoFormPanel } from "../EstudoConcretoFormPanel";

export default async function EstudoConcretoDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const estudo = await getEstudoConcretoById(id);
  if (!estudo) notFound();

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="estudo-concreto-detalhe-page">
      <BackLink href="/estudos" label="Estudos" />
      <h1 className="font-sans font-bold text-forest-ink text-2xl">
        {estudo.numero} {estudo.tipo_concreto ? `· ${estudo.tipo_concreto}` : ""}
      </h1>
      <div className="bg-paper border border-subtle rounded-lg p-6">
        <EstudoConcretoFormPanel estudo={estudo} />
      </div>
    </div>
  );
}
