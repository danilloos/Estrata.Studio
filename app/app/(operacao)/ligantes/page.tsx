import { cartaoCls } from "@/components/ui/cartaoCls";
import { ErrorState } from "@/components/ui/ErrorState";
import { lerContas } from "@/lib/ligante_conta/queries";
import { opcoesParaPedido } from "@/lib/ligante_conta/opcoes";
import { permissoesPorUsina } from "@/lib/ligante_conta/permissoes";
import { opcoesDeChegada } from "@/lib/ligante_conta/status";
import { PainelLigantes } from "./PainelLigantes";

/**
 * Painel de ligantes (0249 e 0250): uma linha por usina e ligante. Conta sem a primeira medição diz "Sem saldo" e não inventa número.
 * Banco sem as tabelas: a frase "ainda não está disponível", sem quebrar a tela.
 */
export default async function LigantesPage() {
  const leitura = await lerContas();
  const cabecalho = (
    <header>
      <h1 className="font-display text-app-h1 text-forest-ink">Ligantes</h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">Uma linha por usina e ligante. O saldo é o que deveria estar no tanque.</p>
    </header>
  );

  if (!leitura.ok) {
    return (
      <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
        {cabecalho}
        <div className={cartaoCls}>
          <ErrorState titulo={leitura.indisponivel ? "A conta de ligante ainda não está disponível" : "Não foi possível carregar as contas"} descricao={leitura.error} />
        </div>
      </div>
    );
  }

  const [pode, opcoesPedido] = await Promise.all([permissoesPorUsina(leitura.contas.map((c) => c.usinaId)), opcoesParaPedido()]);
  // A falha interessa a quem gere; sem nenhuma conta não dá para saber quem é, e a frase vai a todos.
  const mostraFalha = leitura.contas.length === 0 || leitura.contas.some((c) => pode[c.usinaId]?.gerir);
  const comReceber = leitura.contas.filter((c) => pode[c.usinaId]?.receber);

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {cabecalho}
      <PainelLigantes contas={leitura.contas} opcoesPedido={opcoesPedido === "falha" && !mostraFalha ? null : opcoesPedido} opcoesChegada={opcoesDeChegada(comReceber)} podeReceber={comReceber.length > 0} />
    </div>
  );
}
