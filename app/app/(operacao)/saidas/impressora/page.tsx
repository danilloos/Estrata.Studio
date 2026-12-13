import { BackLink } from "@/components/ui/BackLink";
import { requireUser } from "@/lib/auth";
import { APP_URL } from "@/lib/app-url";
import { ImpressoraTeste } from "./ImpressoraTeste";

/** Teste da térmica de 58 mm antes de imprimir os tickets das saídas (T-250 fatia 8, SPECS §Lote-Usina L9). */
export default async function ImpressoraTestePage() {
  await requireUser();
  return (
    <div className="p-4 lg:p-6 max-w-[720px] mx-auto space-y-5" data-testid="impressora-teste-page">
      <BackLink href="/saidas" label="Saídas" />
      <h1 className="font-display text-app-h1 text-forest-ink">Testar impressora</h1>
      <ImpressoraTeste base={APP_URL} />
    </div>
  );
}
