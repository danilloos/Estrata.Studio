"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { registrarRecebimentoAction } from "@/app/(operacao)/recebimento/actions";
import { EditarIcon, SalvarIcon, ValidarIcon } from "@/components/icons/acao";
import { RegistrosDaPeca } from "@/components/testemunho/RegistrosDaPeca";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { Modal } from "@/components/ui/Modal";
import { VisorQr, detectorDoNavegador } from "@/components/ui/VisorQr";
import { inputCls } from "@/components/ui/inputCls";
import { reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import { agruparPorCaixa, listaDeLetras, MOTIVO_ENVIO_MAX, OBSERVACAO_MAX } from "@/lib/domain/testemunho/envio";
import { exigeFoto, foiConferida, pecaDoQr, SITUACAO_PECA_ROTULO, SITUACOES_PECA, type SituacaoPeca } from "@/lib/domain/testemunho/recebimento";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { ANEXO_MAX_BYTES, ANEXO_MAX_ROTULO } from "@/lib/sondagem/schema";
import type { PecaRecebimento } from "@/lib/testemunho/recebimento";

const botao = "btn btn-sm inline-flex items-center justify-center gap-2 whitespace-nowrap min-h-[44px]";

function Formulario({ envioId, peca, peloQr, onGravada }: { envioId: string; peca: PecaRecebimento; peloQr: boolean; onGravada: () => void }) {
  const anterior = peca.registros[0];
  const corrige = foiConferida(anterior?.situacao);
  // "Não chegou" não cabe na peça que está na mão (lida pelo QR) nem na que já está marcada assim.
  const opcoes = SITUACOES_PECA.filter((s) => s !== "nao_chegou" || (!peloQr && anterior?.situacao !== "nao_chegou"));
  const [situacao, setSituacao] = useState<SituacaoPeca | null>(null);
  const [foto, setFoto] = useState<File | null>(null);
  const [observacao, setObservacao] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);
  const temFotoAnterior = corrige && Boolean(anterior?.fotoUrl);
  const pedeFoto = situacao !== null && exigeFoto(situacao);

  async function registrar(ev: FormEvent) {
    ev.preventDefault();
    if (enviandoRef.current) return;
    if (!situacao) return setErro("Escolha como a peça chegou.");
    if (pedeFoto && !foto && !temFotoAnterior) return setErro("Tire a foto da peça. Ela é obrigatória quando a peça não chega íntegra.");
    if (corrige && !motivo.trim()) return setErro("Escreva o motivo da correção.");
    setErro(null);
    enviandoRef.current = true;
    setEnviando(true);
    try {
      const f = new FormData();
      f.set("envioId", envioId);
      f.set("sondagemId", peca.sondagemId);
      f.set("situacao", situacao);
      f.set("porQr", String(peloQr || (corrige && anterior?.porQr === true)));
      f.set("observacao", observacao);
      f.set("motivo", motivo);
      if (pedeFoto && foto) {
        const reduzida = await reduzirFoto(foto);
        if (reduzida.size > ANEXO_MAX_BYTES) return setErro(`A foto passa de ${ANEXO_MAX_ROTULO}. Tire outra com resolução menor.`);
        f.set("foto", reduzida);
      }
      const r = await registrarRecebimentoAction(f);
      if (r.ok) onGravada();
      else setErro(r.error);
    } catch {
      setErro("Sem resposta do servidor. Atualize a página e confira se a peça foi registrada antes de tentar de novo.");
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={registrar} className="space-y-4" noValidate>
      <p className="text-app-body text-lichen">
        {peca.local}. Camadas: {listaDeLetras(peca.letras)}
      </p>
      <fieldset disabled={enviando}>
        <legend className="text-app-label font-semibold text-lichen">Como a peça chegou</legend>
        <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          {opcoes.map((s) => (
            <label key={s} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-app-body text-forest-ink">
              <input type="radio" name="situacao" value={s} checked={situacao === s} onChange={() => {
                  setSituacao(s);
                  if (!exigeFoto(s)) setFoto(null);
                }} className="size-5" />
              {SITUACAO_PECA_ROTULO[s]}
            </label>
          ))}
        </div>
      </fieldset>

      {pedeFoto && (
        <FieldGroup label="Foto da peça" htmlFor="recebimento-foto" size="md">
          <input
            id="recebimento-foto"
            type="file"
            accept="image/*"
            capture="environment"
            disabled={enviando}
            onChange={(ev) => setFoto(ev.target.files?.[0] ?? null)}
            className="block min-h-[44px] w-full text-app-body text-forest-ink"
          />
          {temFotoAnterior && <p className="mt-1 text-app-label text-lichen">Sem foto nova, vale a foto do registro anterior.</p>}
        </FieldGroup>
      )}

      <FieldGroup label="Observação (opcional)" htmlFor="recebimento-observacao" size="md">
        <textarea id="recebimento-observacao" rows={2} maxLength={OBSERVACAO_MAX} value={observacao} disabled={enviando} onChange={(ev) => setObservacao(ev.target.value)} className={inputCls(false)} />
      </FieldGroup>

      {corrige && (
        <FieldGroup label="Motivo da correção" htmlFor="recebimento-motivo" size="md">
          <textarea id="recebimento-motivo" rows={2} maxLength={MOTIVO_ENVIO_MAX} value={motivo} disabled={enviando} onChange={(ev) => setMotivo(ev.target.value)} className={inputCls(false)} />
          <p className="mt-1 text-app-label text-lichen">O registro anterior continua no histórico.</p>
        </FieldGroup>
      )}

      {erro && (
        <p role="alert" className="text-app-body text-status-block-text">
          {erro}
        </p>
      )}
      <button type="submit" disabled={enviando} aria-busy={enviando} className={`${botao} btn-fill w-full sm:w-auto`}>
        <SalvarIcon aria-hidden="true" />
        {enviando ? "Registrando" : "Registrar"}
      </button>
    </form>
  );
}

/** Conferência das peças de um envio: pelo QR da etiqueta ou, com registro, à mão pela lista. */
export function ConferirPecas({ envioId, pecas }: { envioId: string; pecas: PecaRecebimento[] }) {
  const router = useRouter();
  const pronto = useHidratado();
  const [temLeitor, setTemLeitor] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [aberta, setAberta] = useState<{ peca: PecaRecebimento; peloQr: boolean } | null>(null);
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  useEffect(() => setTemLeitor(!!detectorDoNavegador()), []);

  function abrir(peca: PecaRecebimento, peloQr: boolean) {
    setAviso(null);
    setAberta({ peca, peloQr });
  }

  function lido(texto: string) {
    setLendo(false);
    const peca = pecaDoQr(texto, pecas);
    if (!peca) return setAviso({ erro: true, texto: `O código ${texto.trim().slice(0, 40)} não está neste envio. Separe a peça e avise a obra.` });
    if (foiConferida(peca.registros[0]?.situacao)) return setAviso({ erro: true, texto: `${peca.codigo} já foi conferido. Para mudar, use Corrigir na lista.` });
    abrir(peca, true);
  }

  return (
    <>
      <div className="space-y-2">
        {pronto && !temLeitor ? (
          <p className="text-app-body text-lichen max-w-2xl">Este navegador não lê QR. Confira pela lista: compare o código da etiqueta e toque em Conferir.</p>
        ) : (
          <button type="button" onClick={() => setLendo(true)} {...esperaProps(pronto)} className={`${botao} btn-fill w-full sm:w-auto ${CLASSE_ESPERA}`}>
            Ler QR da peça
          </button>
        )}
        {aviso && (
          <p
            role={aviso.erro ? "alert" : "status"}
            className={`rounded-input px-3 py-2 text-app-body wrap-break-word ${aviso.erro ? "bg-status-warn-bg text-status-warn-text" : "bg-status-ok-bg text-status-ok-text"}`}
          >
            {aviso.texto}
          </p>
        )}
      </div>

      {agruparPorCaixa(pecas).map((c) => (
        <section key={c.caixa} className="rounded-card bg-section-registry elev-lattice p-4 lg:p-5" aria-label={c.caixa}>
          <h2 className="font-display text-app-card text-forest-ink">{c.caixa}</h2>
          <ul className="mt-2 divide-y divide-border-subtle">
            {c.itens.map((p) => {
              const atual = p.registros[0]?.situacao;
              const conferida = foiConferida(atual);
              const acao = conferida ? "Corrigir" : atual ? "Receber" : "Conferir";
              const Icone = conferida ? EditarIcon : ValidarIcon;
              return (
                <li key={p.sondagemId} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1 basis-56 space-y-1">
                    <p className="text-app-body font-semibold text-forest-ink tnum">{p.codigo}</p>
                    {p.codigoProvisorio && (
                      <p className="text-app-body text-lichen">
                        Código dado em campo: <span className="font-mono">{p.codigoProvisorio}</span>
                      </p>
                    )}
                    <p className="text-app-label text-lichen">
                      {p.local}. Camadas: {listaDeLetras(p.letras)}
                    </p>
                    {p.naoEnsaiar.map((n) => (
                      <p key={n.letra} className="text-app-body text-forest-ink wrap-break-word">
                        Não ensaiar a camada {n.letra}: {n.motivo}
                      </p>
                    ))}
                    <RegistrosDaPeca registros={p.registros} />
                  </div>
                  <button type="button" onClick={() => abrir(p, false)} aria-label={`${acao} ${p.codigo}`} {...esperaProps(pronto)} className={`${botao} btn-outline ${CLASSE_ESPERA}`}>
                    <Icone aria-hidden="true" />
                    {acao}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {lendo && (
        <VisorQr titulo="Ler QR da peça" instrucao="Aponte para o QR da etiqueta do testemunho." semCamera="cancele e confira pela lista" onCancelar={() => setLendo(false)} onLido={lido} />
      )}
      <Modal open={aberta !== null} onOpenChange={(o) => !o && setAberta(null)} titulo={aberta ? `Testemunho ${aberta.peca.codigo}` : ""} maxW="lg">
        {aberta && (
          <Formulario
            envioId={envioId}
            peca={aberta.peca}
            peloQr={aberta.peloQr}
            onGravada={() => {
              setAviso({ erro: false, texto: `${aberta.peca.codigo} registrado.` });
              setAberta(null);
              router.refresh();
            }}
          />
        )}
      </Modal>
    </>
  );
}
