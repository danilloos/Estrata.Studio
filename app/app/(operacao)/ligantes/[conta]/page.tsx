import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { z } from "@/lib/zod";
import { lerContas } from "@/lib/ligante_conta/queries";
import { opcoesParaPedido } from "@/lib/ligante_conta/opcoes";
import { permissoesPorUsina } from "@/lib/ligante_conta/permissoes";
import { opcoesDeChegada } from "@/lib/ligante_conta/status";
import { ContaDetalhe } from "../ContaDetalhe";

/** Uma conta de ligante: nesta fatia, só "Pedidos e entregas". A conta que a sessão não alcança é 404, como as outras. */
export default async function ContaLigantePage(props: { params: Promise<{ conta: string }> }) {
  const { conta: contaId } = await props.params;
  if (!z.string().guid().safeParse(contaId).success) notFound();

  const leitura = await lerContas(contaId);
  if (!leitura.ok) {
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        <BackLink href="/ligantes" label="Ligantes" />
        <div className="rounded-card bg-section-registry elev-lattice">
          <ErrorState titulo={leitura.indisponivel ? "A conta de ligante ainda não está disponível" : "Não foi possível carregar a conta"} descricao={leitura.error} />
        </div>
      </div>
    );
  }
  const conta = leitura.contas[0];
  if (!conta) notFound();

  const [pode, opcoesPedido] = await Promise.all([permissoesPorUsina([conta.usinaId]), opcoesParaPedido(conta.usinaId)]);
  const podeAqui = pode[conta.usinaId] ?? { gerir: false, marcar: false, receber: false };

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/ligantes" label="Ligantes" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">
          {conta.usinaNome}, {conta.liganteNome}
        </h1>
        <p className="mt-1 text-app-body text-lichen">Conta de ligante da usina.</p>
      </header>
      <ContaDetalhe conta={conta} pode={podeAqui} opcoesPedido={opcoesPedido} opcoesChegada={opcoesDeChegada(podeAqui.receber ? [conta] : [])} />
    </div>
  );
}
