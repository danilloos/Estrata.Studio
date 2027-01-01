/**
 * Tela — Descarga pela carga (T-250 fatia 6, DECISÃO-90; SPECS §Lote-Usina L11, L39). Celular primeiro:
 * o apontador lê o QR do ticket (ou digita o código), confere a carga e registra a descarga na obra ativa,
 * ligada à aplicação do dia. Gestor/admin tratam pendências de conferência e recusas na pista.
 * Botões e actions usam as mesmas funções de permissão (SEC-5 item 4).
 */
import { podeApontar, podeConferirDescarga, podeFecharAplicacao, requireActiveObra, requireUser } from "@/lib/auth";
import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import type { AplicacaoAberta } from "@/lib/descarga/schema";
import { listTermometrosVigentes } from "@/lib/carga/queries";
import {
  listAplicacoesAbertas,
  listAplicacoesParaFechar,
  listDescargasDesde,
  listPendenciasDescarga,
  listTrechosDaObra,
  marcaDaObra,
  ultimoUsoDoApontador,
} from "@/lib/descarga/queries";
import { listPeriodosParaAplicacao } from "@/lib/trecho/aplicacao/queries";
import { separarAbertas } from "@/lib/domain/carga/aplicacao_aberta";
import { hojeLocal, OFFSET_BRASILIA } from "@/lib/domain/format";
import { DescargaForm } from "./DescargaForm";
import { DescargasLista } from "./DescargasLista";
import { AplicacoesDoDia } from "./AplicacoesDoDia";

export default async function DescargaPage() {
  const usuario = await requireUser();
  const obraId = await requireActiveObra();
  const [apontador, conferente] = await Promise.all([podeApontar(obraId), podeConferirDescarga(obraId)]);
  if (!apontador && !conferente) {
    return (
      <div className="p-4 lg:p-6 max-w-[720px] mx-auto space-y-2" data-testid="descarga-sem-permissao">
        <h1 className="font-display text-app-h1 text-forest-ink">Descarga de carga</h1>
        <p className="text-app-body text-lichen">Você não registra descarga nesta obra. Quem registra é o apontador, o gestor ou o administrador.</p>
      </div>
    );
  }
  const hoje = hojeLocal();
  const [trechos, aplicacoes, anteriores, termometros, marca, doDia, pendencias, periodos, ultimoUso] = await Promise.all([
    listTrechosDaObra(obraId),
    listAplicacoesAbertas(obraId, hoje),
    listAplicacoesParaFechar(obraId, hoje),
    listTermometrosVigentes(),
    marcaDaObra(obraId),
    listDescargasDesde(obraId, `${hoje}T00:00:00${OFFSET_BRASILIA}`),
    listPendenciasDescarga(obraId),
    // T-272 F8: períodos de medição para escolher quando o mês tem 2 ou mais.
    listPeriodosParaAplicacao(obraId),
    // Fatia 2: motivo, espessura e trecho da última aplicação que ele abriu (sugestão ao abrir outra).
    ultimoUsoDoApontador(obraId, usuario.id),
  ]);

  // Fatia 4 (DECISÃO-223): a descarga soma na aberta de hoje ou de outro dia do MESMO mês (= período de medição) aberta por
  // quem registra; as demais (outro mês, ou de outro apontador em outro dia) só se fecham. "Agora" é o do servidor.
  const { somaveis, outras } = separarAbertas([...anteriores, ...aplicacoes], { hoje, usuarioId: usuario.id });
  // 0204 (P6): o botão "Fechar" segue a mesma função da action — quem abriu, o gestor e o administrador.
  const podeFechar = new Map(
    await Promise.all([...somaveis, ...outras].map(async (a) => [a.id, await podeFecharAplicacao(a.id)] as const))
  );
  const comPermissao = (a: AplicacaoAberta): AplicacaoAberta => ({ ...a, podeFechar: podeFechar.get(a.id) ?? false });
  const agora = new Date().toISOString();
  const cadastros = apontador && termometros.length === 0 ? await cadastrosPendentes(obraId) : [];

  return (
    <div className="p-4 lg:p-6 max-w-[720px] mx-auto space-y-5" data-testid="descarga-page">
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Descarga de carga</h1>
        <p className="text-app-body text-lichen mt-1">Leia o QR do ticket ou digite o código, confira a carga e registre.</p>
      </header>
      <CadastrosPendentes pendencias={cadastros} obraId={obraId} tipos={["sem_termometro"]} />
      {apontador && (
        <DescargaForm
          obraId={obraId}
          trechos={trechos}
          aplicacoes={somaveis}
          termometros={termometros}
          marca={marca}
          periodos={periodos}
          usuarioId={usuario.id}
          ultimoUso={ultimoUso}
        />
      )}
      {apontador && <AplicacoesDoDia aplicacoes={somaveis.map(comPermissao)} anteriores={outras.map(comPermissao)} agora={agora} />}
      <DescargasLista doDia={doDia} pendencias={pendencias} podeApontar={apontador} podeConferir={conferente} />
    </div>
  );
}
