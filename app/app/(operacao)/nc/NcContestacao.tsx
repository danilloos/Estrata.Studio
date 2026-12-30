"use client";

import { useState } from "react";
import { inputClsData } from "@/components/ui/inputCls";
import { EditarIcon, EnviarLinkIcon, FecharIcon, ReabrirIcon, ReprovarIcon, ValidarIcon } from "@/components/icons/acao";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { FUSO_PADRAO, formatDate, formatTimestamp } from "@/lib/domain/format";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import { ncTerminada, respostaVencida, rotuloContestacao, type ContestacaoNc } from "@/lib/tarefa/nc/contestacao";
import { LIMITE_TEXTO_PEDIDO_NC } from "@/lib/tarefa/nc/status";
import type { NcActionState } from "./actions";

/**
 * Contestação e pedido de reabertura (0242, decisão do dono). Quem só acompanha a obra escreve; o gestor da obra ou
 * o administrador responde. A NC não muda de etapa. Aceito em NC terminada, o banco abre uma NC nova ligada a ela.
 */

const labelCls = "block text-app-label font-semibold text-lichen";
const btn = "btn btn-sm inline-flex items-center gap-2 whitespace-nowrap";

export interface NcContestacaoProps {
  nc: NcCard;
  userId: string;
  hoje: string;
  /** Pedidos desta NC, do mais novo para o mais antigo. */
  itens: ContestacaoNc[];
  podeContestar: boolean;
  podeGerir: boolean;
  contestar: (tarefaId: string, texto: string) => Promise<NcActionState>;
  responder: (tarefaId: string, contestacaoId: string, aceitar: boolean, resposta: string) => Promise<NcActionState>;
  onFeito: () => void;
}

/** Estado comum dos dois formulários: envio, erro geral e erro de campo. */
function useEnvio(onFeito: () => void) {
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function enviar(fn: () => Promise<NcActionState>, aoOk: () => void) {
    setPendente(true);
    setErro(null);
    try {
      const r = await fn();
      if (r?.ok) {
        aoOk();
        onFeito();
      } else {
        setErro(r?.error ?? "Não foi possível concluir.");
      }
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede. Tente de novo.");
    } finally {
      setPendente(false);
    }
  }
  return { pendente, erro, enviar, limpar: () => setErro(null) };
}

function CampoTexto({ id, rotulo, valor, onChange, erro }: { id: string; rotulo: string; valor: string; onChange: (v: string) => void; erro: string | null }) {
  return (
    <div>
      <label htmlFor={id} className={labelCls}>{rotulo}</label>
      <textarea
        id={id}
        rows={3}
        maxLength={LIMITE_TEXTO_PEDIDO_NC}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? `${id}-erro` : undefined}
        className={`${inputClsData} ${erro ? "border-status-block-dot!" : ""}`}
        data-testid={id}
      />
      {erro && <p id={`${id}-erro`} role="alert" className="mt-1 text-app-label text-status-block-text">{erro}</p>}
    </div>
  );
}

function Responder({ nc, c, responder, onFeito }: { nc: NcCard; c: ContestacaoNc } & Pick<NcContestacaoProps, "responder" | "onFeito">) {
  const [texto, setTexto] = useState("");
  const { pendente, erro, enviar } = useEnvio(onFeito);
  const decidir = (aceitar: boolean) => void enviar(() => responder(nc.id, c.id, aceitar, texto), () => setTexto(""));
  return (
    <div className="space-y-2">
      <p className="text-app-body text-forest-ink">
        {ncTerminada(nc.etapa_nc)
          ? "Se você aceitar, o sistema abre uma NC nova, ligada a esta. Esta NC não muda."
          : "A resposta fica registrada aqui. A NC continua na mesma etapa e com o mesmo prazo."}
      </p>
      <CampoTexto id={`nc-resposta-${c.id}`} rotulo="Resposta" valor={texto} onChange={setTexto} erro={erro} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className={`${btn} btn-outline`} disabled={pendente} data-testid="nc-btn-recusar-contestacao" onClick={() => decidir(false)}>
          <ReprovarIcon width={20} height={20} />
          Recusar
        </button>
        <button type="button" className={`${btn} btn-fill`} disabled={pendente} data-testid="nc-btn-aceitar-contestacao" onClick={() => decidir(true)}>
          <ValidarIcon width={20} height={20} />
          Aceitar
        </button>
      </div>
    </div>
  );
}

function Prazo({ c, hoje }: { c: ContestacaoNc; hoje: string }) {
  return respostaVencida(c, hoje) ? (
    <p className="text-app-label font-semibold text-status-block-text">A resposta venceu em {formatDate(c.prazo)}</p>
  ) : (
    <p className="text-app-label text-lichen">Responder até {formatDate(c.prazo)}</p>
  );
}

export function NcContestacao({ nc, userId, hoje, itens, podeContestar, podeGerir, contestar, responder, onFeito }: NcContestacaoProps) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const { pendente, erro, enviar, limpar } = useEnvio(onFeito);
  const terminada = ncTerminada(nc.etapa_nc);
  const oferece = podeContestar && !itens.some((c) => c.decisao === "pendente" && c.feito_por === userId);
  if (itens.length === 0 && !oferece) return null;

  const fechar = () => {
    setAberto(false);
    setTexto("");
    limpar();
  };

  return (
    <section className="space-y-3 rounded border border-data p-3" data-testid="nc-contestacao">
      <h3 className={labelCls}>Contestação e pedido de reabertura</h3>

      {itens.map((c, i) => (
        <div key={c.id} className={`space-y-2 ${i > 0 ? "border-t border-data pt-3" : ""}`}>
          <div>
            <p className="text-app-body font-semibold text-forest-ink">{rotuloContestacao(c.etapa_no_pedido)}</p>
            <p className="text-app-label text-lichen">
              {c.feito_por_nome ?? "Pessoa removida"} em {formatTimestamp(c.feito_em, FUSO_PADRAO)}
            </p>
          </div>
          <p className="whitespace-pre-wrap break-words text-app-body text-forest-ink">{c.texto}</p>
          {c.decisao === "pendente" ? (
            <>
              <Prazo c={c} hoje={hoje} />
              {podeGerir && c.feito_por !== userId && <Responder nc={nc} c={c} responder={responder} onFeito={onFeito} />}
            </>
          ) : (
            <div>
              <p className="text-app-label text-lichen">
                {c.decisao === "aceita" ? "Aceita" : "Recusada"} por {c.respondido_por_nome ?? "pessoa removida"} em{" "}
                {formatTimestamp(c.respondido_em, FUSO_PADRAO)}
              </p>
              <p className="whitespace-pre-wrap break-words text-app-body text-forest-ink">{c.resposta}</p>
              {c.nc_nova_id && (
                <p className="text-app-body text-forest-ink">
                  {"O tratamento segue na "}
                  <a href={`/nc?nc=${c.nc_nova_id}`} className="underline">{c.nc_nova_numero ?? "NC nova"}</a>.
                </p>
              )}
            </div>
          )}
        </div>
      ))}

      {oferece && !aberto && (
        <button type="button" className={`${btn} btn-outline`} data-testid="nc-btn-contestar" onClick={() => setAberto(true)}>
          {terminada ? <ReabrirIcon width={20} height={20} /> : <EditarIcon width={20} height={20} />}
          {terminada ? "Pedir reabertura" : "Contestar"}
        </button>
      )}
      {oferece && aberto && (
        <div className="space-y-3">
          <p className="text-app-body text-forest-ink">
            O gestor da obra responde por escrito.{" "}
            {terminada ? "Se ele aceitar, o sistema abre uma NC nova, ligada a esta." : "A NC continua na mesma etapa."}
          </p>
          <CampoTexto
            id="nc-contestacao-texto"
            rotulo={terminada ? "Por que esta NC precisa voltar" : "Por que contesta esta NC"}
            valor={texto}
            onChange={setTexto}
            erro={erro}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" className={`${btn} btn-outline`} disabled={pendente} onClick={fechar}>
              <FecharIcon width={20} height={20} />
              Desistir
            </button>
            <button
              type="button"
              className={`${btn} btn-fill`}
              disabled={pendente}
              data-testid="nc-btn-enviar-contestacao"
              onClick={() => void enviar(() => contestar(nc.id, texto), fechar)}
            >
              <EnviarLinkIcon width={20} height={20} />
              Enviar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
