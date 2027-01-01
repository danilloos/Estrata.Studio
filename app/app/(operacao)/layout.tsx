import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { rotaPermitidaAoLaboratorio } from "@/lib/shell/rotas_laboratorio";
import { requireUser, requireActiveObra, ehSoLaboratorio, aquecerObraAtiva } from "@/lib/auth";
import { PAPEL_LABORATORIO } from "@/lib/admin/schema";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { montarContextoShell } from "@/lib/shell/contexto";
import { Shell } from "@/components/shell/Shell";
import { AcentoDoCliente } from "@/components/shell/AcentoDoCliente";
import { AvisoObraParada } from "@/components/shell/AvisoObraParada";
import { GuardaRotaLaboratorio } from "@/components/shell/GuardaRotaLaboratorio";
import { PodeEscreverLaboratorio } from "@/components/shell/PodeEscreverLaboratorio";
import { ConnectivityPortal } from "@/components/ui/ConnectivityPortal";

/**
 * T-56 (2026-08-13): força todas as rotas filhas de `(operacao)` a serem
 * dinâmicas (render-on-request). Sem isso, Next.js tenta SSG e falha em
 * build porque env vars do dashboard Render só existem em runtime.
 */
export const dynamic = "force-dynamic";

/** `/fichas/<id>` (a página de uma ficha); `/fichas/nova` e as telas de baixo não entram. */
const TELA_DE_FICHA = /^\/fichas\/(?!nova\/?$)[^/]+\/?$/;
const ehTelaDeFicha = (caminho: string | null): boolean => caminho !== null && TELA_DE_FICHA.test(caminho);

/**
 * Layout (operacao) — Shell operacional (T-08 / T-O0 + rework shell
 * 2026-08-23). Exige obra ativa. T-281 J2: o contexto do Shell saiu para
 * `lib/shell/contexto.ts`, que o layout `(concessao)` (obra opcional) também usa.
 */
export default async function OperacaoLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // `requireUser` e `requireActiveObra` ficam em série: redirecionam (login, escolha de obra)
  // e o resto só faz sentido com os dois resolvidos.
  const user = await requireUser();
  // 0227: o laboratório não tem obra ativa (não é membro da concessão): entra sem obra, como o layout `(concessao)`.
  // Cada tela de ficha tira a obra da própria ficha; o que ele pode fazer continua com o banco (RLS) e com `lib/auth.ts`.
  // O caminho vem do middleware (`x-pathname`). Sem ele o laboratório não é redirecionado (evita laço).
  const caminho = (await headers()).get("x-pathname");
  // "É só laboratório?" e "tem esta obra?" saem juntas (uma espera só): `requireActiveObra` acha a 2ª pronta (`cache()`
  // do pedido). Na tela de uma ficha a página pergunta "ver relatórios" logo depois do layout (o Next só desenha a
  // página quando o layout termina): a pergunta sai aqui também. Quem decide e redireciona continua sendo
  // `requireActiveObra` e, na página, `exigirVerRelatorios`, na mesma ordem de antes.
  const [soLaboratorio] = await Promise.all([ehSoLaboratorio(), aquecerObraAtiva({ relatorios: ehTelaDeFicha(caminho) })]);
  const activeObraId = soLaboratorio ? null : await requireActiveObra();

  // M3: o laboratório só abre as telas de `rotaPermitidaAoLaboratorio`; qualquer outra rota de (operacao) volta para /fichas.
  // O layout persiste na navegação suave: `GuardaRotaLaboratorio` repete a trava de rota e `PodeEscreverLaboratorio`
  // calcula "escreve" (só em /fichas) a cada troca de caminho, ambos no cliente. A barreira de dado é o banco (RLS).
  if (soLaboratorio && caminho !== null && !rotaPermitidaAoLaboratorio(caminho)) redirect("/fichas");

  const ctx = await montarContextoShell(user, activeObraId, soLaboratorio ? PAPEL_LABORATORIO : undefined);
  if (ctx.precisaAceitar) redirect("/aceite");

  return (
    <Shell sidebar={ctx.sidebar} topbar={ctx.topbar}>
      <AcentoDoCliente cor={ctx.corAcento} />
      <AvisoObraParada situacao={ctx.situacaoObra} />
      {soLaboratorio && <GuardaRotaLaboratorio />}
      {soLaboratorio ? (
        <PodeEscreverLaboratorio>{children}</PodeEscreverLaboratorio>
      ) : (
        <PodeEscreverProvider podeEscrever={ctx.escreve}>{children}</PodeEscreverProvider>
      )}
      {/* T-60: overlay de conectividade + fila offline (SW, pendências, conflitos) */}
      <ConnectivityPortal origem={activeObraId ? { obraId: activeObraId, userId: user.id } : undefined} clienteId={ctx.clienteId} />
    </Shell>
  );
}
