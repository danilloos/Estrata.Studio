/**
 * Tela — Saídas de carga da usina (T-250 fatia 4a, DECISÃO-78/79; SPECS §Lote-Usina L28–L34).
 * Celular primeiro: escolhe a usina (as que o usuário fiscaliza) → lotes abertos → registra
 * a saída → ticket digital em tela cheia. Estado na URL (`?usina=&lote=&ticket=`).
 * Botões e actions usam as mesmas funções de permissão (SEC-5 item 4).
 */
import Link from "next/link";
import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import {
  getActiveObraId,
  podeCadastrarCaminhao,
  podeEncerrarRetencao,
  podeRegistrarSaida,
  podeResolverConferencia,
  podeVerMotorista,
  requireUser,
} from "@/lib/auth";
import {
  getSaida,
  listFaixasTemperatura,
  listHabilitacoesVigentes,
  listLotesAbertos,
  listObrasDestino,
  listPendenciasConferencia,
  listSaidasDoLote,
  listTermometrosVigentes,
  listUsinasComCodigo,
} from "@/lib/carga/queries";
import { listCaminhoes, listEmpreiteirasHabilitadas } from "@/lib/caminhao/queries";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import type { TipoCadastro } from "@/lib/domain/cadastro_pendente";
import { formatDecimal } from "@/lib/domain/format";
import { APP_URL } from "@/lib/app-url";
import { urlTicketCarga } from "@/lib/domain/carga/ticket";
import { CONFERENCIA_MOTIVO_LABEL } from "@/lib/carga/status";
import type { SaidaRow } from "@/lib/carga/schema";
import { lancamentoAtrasado } from "@/lib/obra/atraso_queries";
import { SaidaForm } from "./SaidaForm";
import { SaidasNoAparelho } from "./SaidasNoAparelho";
import { CopiaLocal } from "./CopiaLocal";
import { SaidasDoDia } from "./SaidasDoDia";
import { TicketTelaCheia } from "./TicketTelaCheia";

type Busca = { usina?: string; lote?: string; ticket?: string };

const BOTAO = "flex items-center justify-between gap-3 w-full min-h-[56px] px-4 rounded-md border border-subtle bg-paper text-left";

export default async function SaidasPage({ searchParams }: { searchParams: Promise<Busca> }) {
  await requireUser();
  const { usina, lote, ticket } = await searchParams;

  if (ticket) {
    const s = await getSaida(ticket);
    if (!s) return <p className="p-4 text-app-body">Saída não encontrada.</p>;
    const [podeRegistrar, podeEncerrar, podeResolver, atraso] = await Promise.all([
      podeRegistrarSaida(s.usinaId), podeEncerrarRetencao(s.usinaId), podeResolverConferencia(s.usinaId),
      lancamentoAtrasado("saida_carga", s.saida.id),
    ]);
    const voltar = `/saidas?usina=${s.usinaId}${lote ? `&lote=${lote}` : ""}`;
    return (
      <TicketTelaCheia
        detalhe={s}
        url={urlTicketCarga(APP_URL, s.ticket.codigo, s.ticket.rodovia, s.ticket.km)}
        voltar={voltar}
        podeRegistrar={podeRegistrar}
        podeEncerrar={podeEncerrar}
        podeResolver={podeResolver}
        atraso={atraso}
      />
    );
  }

  const todas = await listUsinasComCodigo();
  const permissoes = await Promise.all(todas.map((u) => podeRegistrarSaida(u.id)));
  const usinas = todas.filter((_, i) => permissoes[i]);
  const usinaAtual = usinas.find((u) => u.id === usina) ?? (usinas.length === 1 ? usinas[0] : undefined);

  return (
    <div className="p-4 lg:p-6 max-w-[720px] mx-auto space-y-5" data-testid="saidas-page">
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Saídas de carga</h1>
        <p className="text-app-body text-lichen mt-1">Usina → lote aberto → saída. O ticket abre em tela cheia ao gravar.</p>
      </header>

      {usinas.length === 0 && (
        <>
          <p className="text-app-body text-lichen" data-testid="saidas-sem-usina">
            Você não registra saída em nenhuma usina (fiscal da usina, gestor ou administrador).
          </p>
          <CadastroDaSaida tipos={["sem_usina", "usina_sem_codigo"]} />
        </>
      )}

      {!usinaAtual && usinas.length > 0 && (
        <ul className="space-y-2" data-testid="saidas-usinas">
          {usinas.map((u) => (
            <li key={u.id}>
              <Link href={`/saidas?usina=${u.id}`} className={BOTAO}>
                <span className="font-semibold">{u.nome}</span>
                <span className="font-mono text-lichen">{u.codigo}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {usinaAtual && <LotesOuSaida usinaId={usinaAtual.id} usinaNome={usinaAtual.nome} loteId={lote} variasUsinas={usinas.length > 1} />}
    </div>
  );
}

/** O cadastro que falta na obra ativa e impede a saída (DECISÃO-524). */
async function CadastroDaSaida({ tipos }: { tipos: TipoCadastro[] }) {
  const obraId = tipos.length > 0 ? await getActiveObraId() : null;
  return obraId && <CadastrosPendentes pendencias={await cadastrosPendentes(obraId)} obraId={obraId} tipos={tipos} />;
}

/** Saídas da usina com pendência de conferência (DECISÃO-83): aviso para fiscal e gestor; toque abre a saída. */
function PendenciasConferencia({ pendencias, usinaId }: { pendencias: SaidaRow[]; usinaId: string }) {
  if (pendencias.length === 0) return null;
  return (
    <section className="rounded-md bg-status-warn-bg text-status-warn-text p-3 space-y-2" data-testid="saidas-pendencias">
      <h3 className="font-semibold">Pendência de conferência ({pendencias.length}): saídas feitas sem internet</h3>
      <ul className="space-y-1">
        {pendencias.map((s) => (
          <li key={s.id}>
            <Link href={`/saidas?usina=${usinaId}&ticket=${s.id}`} className="underline min-h-[44px] inline-flex items-center gap-2">
              <span className="font-mono font-bold">{s.codigo}</span>
              <span>{s.conferenciaMotivos.map((m) => CONFERENCIA_MOTIVO_LABEL[m]).join("; ")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function LotesOuSaida({ usinaId, usinaNome, loteId, variasUsinas }: { usinaId: string; usinaNome: string; loteId?: string; variasUsinas: boolean }) {
  const [lotes, pendencias] = await Promise.all([listLotesAbertos(usinaId), listPendenciasConferencia(usinaId)]);
  const loteAtual = lotes.find((l) => l.id === loteId);
  // Cópia local (fatia 5): com sinal, o SW guarda as páginas de todos os lotes abertos desta usina.
  const copia = <CopiaLocal urls={lotes.map((l) => `/saidas?usina=${usinaId}&lote=${l.id}`)} />;

  if (!loteAtual) {
    return (
      <section className="space-y-3">
        {copia}
        <PendenciasConferencia pendencias={pendencias} usinaId={usinaId} />
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-forest-ink text-lg">{usinaNome} · lotes abertos</h2>
          {variasUsinas && <Link href="/saidas" className="min-h-[44px] inline-flex items-center underline">Trocar usina</Link>}
        </div>
        {lotes.length === 0 ? (
          <>
            <p className="text-app-body text-lichen">Nenhum lote aberto. Abra o lote na tela da usina.</p>
            <CadastroDaSaida tipos={["sem_mistura"]} />
          </>
        ) : (
          <ul className="space-y-2" data-testid="saidas-lotes">
            {lotes.map((l) => (
              <li key={l.id}>
                <Link href={`/saidas?usina=${usinaId}&lote=${l.id}`} className={BOTAO}>
                  <span>
                    <span className="block font-mono font-semibold">{l.codigo}</span>
                    <span className="block text-app-label text-lichen">{l.traco}</span>
                  </span>
                  <span className="font-mono text-lichen">{formatDecimal(l.quantidadeT, 1)} t</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const [obras, termometros, caminhoes, saidas, podeCadastrar, verMotorista, empreiteiras, faixas] = await Promise.all([
    listObrasDestino(usinaId),
    listTermometrosVigentes(),
    listCaminhoes(),
    listSaidasDoLote(loteAtual.id),
    podeCadastrarCaminhao(),
    podeVerMotorista(),
    listEmpreiteirasHabilitadas(null),
    listFaixasTemperatura(loteAtual.id),
  ]);
  const habilitacoes = await listHabilitacoesVigentes(obras.map((o) => o.id));

  return (
    <section className="space-y-5">
      {copia}
      <PendenciasConferencia pendencias={pendencias} usinaId={usinaId} />
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-mono font-bold text-forest-ink text-lg">{loteAtual.codigo}</h2>
          <p className="text-app-label text-lichen">{usinaNome} · {loteAtual.traco} · {formatDecimal(loteAtual.quantidadeT, 1)} t</p>
        </div>
        <Link href={`/saidas?usina=${usinaId}`} className="min-h-[44px] inline-flex items-center underline">Outro lote</Link>
      </div>
      <CadastroDaSaida
        tipos={[...(termometros.length === 0 ? (["sem_termometro"] as const) : []), ...(empreiteiras.length === 0 ? (["sem_empreiteira"] as const) : [])]}
      />
      <SaidaForm
        usinaId={usinaId}
        loteId={loteAtual.id}
        usinaNome={usinaNome}
        traco={loteAtual.traco}
        obras={obras}
        termometros={termometros}
        caminhoes={caminhoes.filter((c) => c.ativo)}
        habilitacoes={habilitacoes}
        ultima={saidas[0] ?? null}
        podeCadastrarCaminhao={podeCadastrar}
        verMotorista={verMotorista}
        empreiteiras={empreiteiras}
        loteCodigo={loteAtual.codigo}
        faixas={faixas}
        geradoEm={new Date().toISOString()}
      />
      <SaidasNoAparelho loteId={loteAtual.id} />
      <SaidasDoDia saidas={saidas} usinaId={usinaId} loteId={loteAtual.id} />
    </section>
  );
}
