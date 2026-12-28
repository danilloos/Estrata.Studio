"use client";

import { useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EnviarArquivoIcon, ImprimirIcon, ReabrirIcon, SalvarIcon, ValidarIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { inputCls } from "@/components/ui/inputCls";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { formatBytes } from "@/lib/domain/format";
import {
  avisoFotoFechamento,
  dataHora,
  motivoSemExtrair,
  motivoSemFechar,
  MOTIVO_REABERTURA_MAX,
  type SituacaoTestemunho,
} from "@/lib/domain/testemunho/extracao";
import { ANEXO_MAX_BYTES, ANEXO_MAX_ROTULO, type SondagemAnexoRow, type TipoFotoTestemunho } from "@/lib/sondagem/schema";
import type { DadoTestemunho } from "@/lib/testemunho/dados";
import type { LeituraReaberturas } from "@/lib/testemunho/reabertura";
import { anexarFotoTestemunhoAction } from "@/app/(operacao)/sondagens/anexo_actions";
import {
  marcarExtraidoAction,
  reabrirTestemunhoAction,
  registrarFechamentoAction,
  salvarProducaoAction,
  type TestemunhoActionState,
} from "@/app/(operacao)/sondagens/testemunho_actions";

/**
 * Extração do testemunho: fotos, produção (opcional), extração e fechamento do furo. As regras (o que libera cada botão)
 * vivem em `lib/domain/testemunho/extracao.ts` e o banco confere de novo. O botão de reabrir (0232) aparece só para quem
 * `podeReabrirTestemunho` (a mesma função da action) e só com o testemunho extraído; o banco guarda o motivo e o histórico.
 */

export interface TestemunhoPanelProps {
  sondagemId: string;
  dado: DadoTestemunho | null;
  anexos: SondagemAnexoRow[];
  /** Leitura que falhou: a tela mostra o erro e nenhum botão (nunca "sem dados"). */
  erroLeitura?: string;
  /** Quem pode reabrir (gestor ou administrador da concessão), decidido no servidor por `podeReabrirTestemunho`. */
  podeReabrir?: boolean;
  /** Histórico de reaberturas; leitura que falhou vira alerta, nunca lista vazia. */
  reaberturas?: LeituraReaberturas;
}

const DESCRICAO_REABERTURA =
  "A data e hora da extração e o fechamento do furo (data, material e quem registrou) voltam a ficar em branco. As fotos, o código e as letras das camadas continuam como estão. " +
  "Se o testemunho já estiver em um envio ao laboratório, a reabertura é recusada: retire do envio primeiro. A reabertura fica registrada com o seu motivo.";

function Reaberturas({ uid, leitura }: { uid: string; leitura: LeituraReaberturas }) {
  if (!leitura.ok) {
    return (
      <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
        {leitura.error}
      </p>
    );
  }
  if (leitura.linhas.length === 0) return null;
  return (
    <section aria-labelledby={`${uid}-reaberturas`} className="space-y-2">
      <h3 id={`${uid}-reaberturas`} className="text-app-card font-medium text-forest-ink">
        Reaberturas deste testemunho
      </h3>
      <ul className="space-y-2">
        {leitura.linhas.map((r) => (
          <li key={r.id} className="rounded-input border border-data px-3 py-2 text-app-body">
            <p className="text-forest-ink">
              <span className="font-mono tnum">{dataHora(r.reabertoEm)}</span> por {r.reabertoPor}
            </p>
            <p className="text-forest-ink">{r.motivo}</p>
            <p className="text-app-label text-lichen">
              Estava extraído em <span className="font-mono tnum">{dataHora(r.extraidoEmAntigo)}</span>
              {r.tapadoEmAntigo ? (
                <>
                  {" "}e fechado em <span className="font-mono tnum">{dataHora(r.tapadoEmAntigo)}</span>
                </>
              ) : (
                <> e sem fechamento</>
              )}
              .
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ACEITOS = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
const campo = `${inputCls(false)} min-h-[44px]`;
const botao = "btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50";

function Motivo({ id, texto }: { id: string; texto: string | null }) {
  if (!texto) return null;
  return (
    <p id={id} className="text-app-label text-lichen">
      {texto}
    </p>
  );
}

interface EnvioFotoProps {
  sondagemId: string;
  tipo: TipoFotoTestemunho;
  rotulo: string;
  botaoRotulo: string;
  fotos: SondagemAnexoRow[];
  podeEscrever: boolean;
  onErro: (m: string | null) => void;
}

function EnvioFoto({ sondagemId, tipo, rotulo, botaoRotulo, fotos, podeEscrever, onErro }: EnvioFotoProps) {
  const router = useRouter();
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [pendente, iniciar] = useTransition();

  function enviar() {
    onErro(null);
    const file = arquivoRef.current?.files?.[0];
    if (!file) return onErro("Escolha uma foto.");
    if (file.size > ANEXO_MAX_BYTES) return onErro(`Arquivo acima de ${ANEXO_MAX_ROTULO}.`);
    const fd = new FormData();
    fd.set("arquivo", file);
    fd.set("tipo", tipo);
    iniciar(async () => {
      const r = await anexarFotoTestemunhoAction(sondagemId, fd);
      if (!r.ok) return onErro(r.error ?? "Falha ao enviar a foto.");
      if (arquivoRef.current) arquivoRef.current.value = "";
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <h3 className="text-app-card font-medium text-forest-ink">{rotulo}</h3>
      {fotos.length === 0 ? (
        <p className="text-app-body text-lichen">Nenhuma foto enviada.</p>
      ) : (
        <ul className="space-y-1">
          {fotos.map((f) => (
            <li key={f.id} className="text-app-body">
              {f.url ? (
                <a href={f.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 text-forest-ink hover:text-forest-hover">
                  {f.nome_arquivo}
                </a>
              ) : (
                <span title="Link indisponível no momento">{f.nome_arquivo}</span>
              )}{" "}
              <span className="text-app-label text-lichen font-mono tnum">{formatBytes(f.tamanho_bytes)}</span>
            </li>
          ))}
        </ul>
      )}
      {podeEscrever && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[200px]">
            <span className="block text-app-label font-medium text-lichen">{rotulo}</span>
            <input ref={arquivoRef} type="file" accept={ACEITOS} className={`${inputCls(false)} min-h-[44px] py-2`} />
          </label>
          <button type="button" onClick={enviar} disabled={pendente} aria-busy={pendente} className={botao}>
            <EnviarArquivoIcon width={20} height={20} />
            {botaoRotulo}
          </button>
        </div>
      )}
    </div>
  );
}

export function TestemunhoPanel({ sondagemId, dado, anexos, erroLeitura, podeReabrir = false, reaberturas }: TestemunhoPanelProps) {
  const podeEscrever = usePodeEscrever();
  const router = useRouter();
  const uid = useId();
  const [reabrirAberto, setReabrirAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const [quandoExtracao, setQuandoExtracao] = useState("");
  const [quandoFechamento, setQuandoFechamento] = useState("");
  const [material, setMaterial] = useState("");
  const [producao, setProducao] = useState({
    dataCamada: dado?.dataCamada ?? "",
    cargaNotaFiscal: dado?.cargaNotaFiscal ?? "",
    tracoDosagem: dado?.tracoDosagem ?? "",
  });

  const fotosPista = anexos.filter((a) => a.tipo === "foto_pista_testemunho");
  const fotosFechamento = anexos.filter((a) => a.tipo === "foto_tapamento");
  const situacao: SituacaoTestemunho = {
    podeEscrever,
    extraidoEm: dado?.extraidoEm ?? null,
    tapadoEm: dado?.tapadoEm ?? null,
    temFotoPista: fotosPista.length > 0,
    temFotoTapamento: fotosFechamento.length > 0,
  };
  const semExtrair = motivoSemExtrair(situacao);
  const semFechar = motivoSemFechar(situacao);
  const aviso = avisoFotoFechamento(situacao);

  function enviar(acao: (id: string, fd: FormData) => Promise<TestemunhoActionState>, campos: Record<string, string>) {
    setErro(null);
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.set(k, v);
    iniciar(async () => {
      const r = await acao(sondagemId, fd);
      if (!r.ok) return setErro(r.error ?? "Não foi possível salvar. Tente de novo.");
      router.refresh();
    });
  }

  /** Recusa do servidor volta como frase e fica no diálogo, com o motivo digitado. */
  async function reabrir(motivo: string): Promise<string | null> {
    const fd = new FormData();
    fd.set("motivo", motivo);
    const r = await reabrirTestemunhoAction(sondagemId, fd);
    if (!r.ok) return r.error ?? "Não foi possível reabrir o testemunho. Tente de novo.";
    router.refresh();
    return null;
  }

  const etiqueta = (
    <Link href={`/etiquetas/testemunho?sondagem=${sondagemId}`} target="_blank" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap">
      <ImprimirIcon width={20} height={20} />
      Imprimir etiqueta
    </Link>
  );

  if (erroLeitura) {
    return (
      <section aria-labelledby={`${uid}-titulo`} className="space-y-3">
        <h2 id={`${uid}-titulo`} className="font-display text-app-h2 text-forest-ink">Extração do testemunho</h2>
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">{erroLeitura}</p>
        {etiqueta}
      </section>
    );
  }

  return (
    <section aria-labelledby={`${uid}-titulo`} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${uid}-titulo`} className="font-display text-app-h2 text-forest-ink">Extração do testemunho</h2>
        {etiqueta}
      </div>

      {erro && (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">{erro}</p>
      )}

      <div className="space-y-3">
        <EnvioFoto sondagemId={sondagemId} tipo="foto_pista_testemunho" rotulo="Foto da pista" botaoRotulo="Enviar foto da pista" fotos={fotosPista} podeEscrever={podeEscrever} onErro={setErro} />
        <div className="space-y-2">
          <label className="block max-w-xs">
            <span className="block text-app-label font-medium text-lichen">Data e hora da extração</span>
            <input type="datetime-local" value={quandoExtracao} onChange={(e) => setQuandoExtracao(e.target.value)} disabled={!!dado?.extraidoEm || !podeEscrever} className={`${campo} font-mono`} />
          </label>
          {dado?.extraidoEm && (
            <p className="text-app-body text-forest-ink">
              Extraído em <span className="font-mono tnum">{dataHora(dado.extraidoEm)}</span>
            </p>
          )}
          <button
            type="button"
            onClick={() => enviar(marcarExtraidoAction, { quando: quandoExtracao })}
            disabled={semExtrair !== null || pendente}
            aria-describedby={`${uid}-sem-extrair`}
            className={botao}
          >
            <ValidarIcon width={20} height={20} />
            Marcar como extraído
          </button>
          <Motivo id={`${uid}-sem-extrair`} texto={semExtrair} />
          {podeReabrir && dado?.extraidoEm && (
            <>
              <button type="button" onClick={() => setReabrirAberto(true)} disabled={pendente} className={botao}>
                <ReabrirIcon width={20} height={20} />
                Reabrir testemunho
              </button>
              <ConfirmDialog
                open={reabrirAberto}
                onOpenChange={setReabrirAberto}
                titulo="Reabrir testemunho"
                descricao={DESCRICAO_REABERTURA}
                justificativaLabel="Motivo da reabertura"
                confirmarLabel="Confirmar reabertura"
                justificativaMax={MOTIVO_REABERTURA_MAX}
                onConfirmar={reabrir}
              />
            </>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <EnvioFoto sondagemId={sondagemId} tipo="foto_tapamento" rotulo="Foto do fechamento do furo" botaoRotulo="Enviar foto do fechamento" fotos={fotosFechamento} podeEscrever={podeEscrever} onErro={setErro} />
        {aviso && (
          <p role="status" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text">{aviso}</p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label>
            <span className="block text-app-label font-medium text-lichen">Data e hora do fechamento</span>
            <input type="datetime-local" value={quandoFechamento} onChange={(e) => setQuandoFechamento(e.target.value)} disabled={semFechar !== null} className={`${campo} font-mono`} />
          </label>
          <label className="flex-1 min-w-[200px]">
            <span className="block text-app-label font-medium text-lichen">Material do fechamento</span>
            <input value={material} onChange={(e) => setMaterial(e.target.value)} maxLength={200} disabled={semFechar !== null} className={campo} />
          </label>
        </div>
        {dado?.tapadoEm && (
          <p className="text-app-body text-forest-ink">
            Fechado em <span className="font-mono tnum">{dataHora(dado.tapadoEm)}</span> com {dado.tapamentoMaterial}
          </p>
        )}
        <button
          type="button"
          onClick={() => enviar(registrarFechamentoAction, { quando: quandoFechamento, material })}
          disabled={semFechar !== null || pendente}
          aria-describedby={`${uid}-sem-fechar`}
          className={botao}
        >
          <ValidarIcon width={20} height={20} />
          Registrar fechamento
        </button>
        <Motivo id={`${uid}-sem-fechar`} texto={semFechar} />
      </div>

      <div className="space-y-2">
        <h3 className="text-app-card font-medium text-forest-ink">Dados de produção (opcional)</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 2xl:grid-cols-1">
          <label>
            <span className="block text-app-label font-medium text-lichen">Data da camada</span>
            <input type="date" value={producao.dataCamada} onChange={(e) => setProducao({ ...producao, dataCamada: e.target.value })} disabled={!podeEscrever} className={`${campo} font-mono`} />
          </label>
          <label>
            <span className="block text-app-label font-medium text-lichen">Carga ou nota fiscal</span>
            <input value={producao.cargaNotaFiscal} onChange={(e) => setProducao({ ...producao, cargaNotaFiscal: e.target.value })} maxLength={200} disabled={!podeEscrever} className={campo} />
          </label>
          <label>
            <span className="block text-app-label font-medium text-lichen">Traço ou dosagem</span>
            <input value={producao.tracoDosagem} onChange={(e) => setProducao({ ...producao, tracoDosagem: e.target.value })} maxLength={200} disabled={!podeEscrever} className={campo} />
          </label>
        </div>
        {podeEscrever && (
          <button
            type="button"
            onClick={() =>
              enviar(salvarProducaoAction, {
                data_camada: producao.dataCamada,
                carga_nota_fiscal: producao.cargaNotaFiscal,
                traco_dosagem: producao.tracoDosagem,
              })
            }
            disabled={pendente}
            aria-busy={pendente}
            className={botao}
          >
            <SalvarIcon width={20} height={20} />
            Salvar dados de produção
          </button>
        )}
      </div>

      {reaberturas && <Reaberturas uid={uid} leitura={reaberturas} />}
    </section>
  );
}
