"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Dropzone } from "@/components/ui/Dropzone";
import { formatCnpj, formatDate } from "@/lib/domain/format";
import { passaDoQueFalta } from "@/lib/domain/ligante/pedido";
import { formatNumeroPtBr, parseNumeroPtBr } from "@/lib/form/parse-form-value";
import type { PedidoEmAberto } from "@/lib/ligante_conta/schema";
import {
  AVISO_CAMINHAO_SEM_NOTA,
  MSG_CONFIRMAR_DESTINATARIO,
  MSG_ESCOLHA_PEDIDO,
  MSG_JA_LANCADA_POR_ARQUIVO,
  avisoQuantidadeAcima,
  rotuloPedidoNota,
  type LinhaArquivoNfe,
} from "@/lib/nfe/schema";
import { analisarArquivoNfeAction, gravarArquivoNfeAction } from "../actions";

/**
 * Nota fiscal por arquivo: envio e conferência (tarefa 5 da nota por arquivo).
 *
 * Operate: a pessoa solta vários XML e PDF; a tela manda um por vez ao servidor (o corpo da chamada tem teto), monta uma
 * linha por arquivo e grava só o que ela conferiu. A gravação reenvia o MESMO `File` com o `hash` da linha: arquivo
 * diferente o servidor recusa. Nada é gravado na etapa de análise.
 */

/** Teto de arquivos por envio (plano da nota por arquivo). */
const MAX_ARQUIVOS = 20;
// Mesmos números de `lib/nfe/arquivo/leitura.ts` (XML_MAX_BYTES, PDF_MAX_BYTES). Repetidos aqui porque aquele módulo puxa a
// leitura de PDF, que é código de servidor e não entra no pacote do navegador.
const XML_MAX_BYTES = 1_048_576;
const PDF_MAX_BYTES = 8 * 1_048_576;
const MSG_XML_GRANDE = "O XML passa de 1 MB. Confira se é mesmo o XML de uma nota.";
const MSG_PDF_GRANDE = "O PDF passa de 8 MB. Envie o XML da nota ou um PDF menor.";
const MSG_SEM_CONEXAO = "Sem conexão com o servidor. Confira a lista de notas antes de tentar de novo.";

type Fase = "lendo" | "pronta" | "recusada" | "gravando" | "gravada" | "erro";

interface Linha {
  key: string;
  arquivo: File;
  fase: Fase;
  /** Só existe quando a análise leu o arquivo. */
  analise?: LinhaArquivoNfe;
  /** Frase do erro da análise (recusada) ou da gravação (erro). */
  erro?: string;
  /** O que falta preencher; aparece ao tentar gravar. */
  falta?: string;
  notaId?: string;
  avisosGravacao: string[];
  /** Pedido escolhido (id); usina e ligante vêm dele. */
  pedido: string;
  /** Só para PDF de imagem: fornecedor homologado escolhido à mão. Nas outras linhas o arquivo já diz. */
  fornecedor: string;
  /** Marcado quando a razão social do destinatário difere da lista de CNPJ aceitos. */
  confirmaDestinatario: boolean;
  tanque: string;
  quantidade: string;
  numero: string;
  dataNf: string;
  serie: string;
  chave: string;
  cnpj: string;
  emitenteNome: string;
}

type OpcaoTanque = { id: string; codigo: string; usina_id: string; ligante_id: string };

export interface ImportarNotasProps {
  /** Pedidos em aberto da obra: servem ao PDF de imagem, que não diz o fornecedor. */
  pedidos: PedidoEmAberto[];
  /** Só fornecedores homologados para ligante. */
  fornecedores: { id: string; nome: string }[];
  tanques: OpcaoTanque[];
}

/** Pedidos que a linha mostra: os da análise; no PDF de imagem, os do fornecedor escolhido. */
function pedidosDaLinha(l: Linha, todos: PedidoEmAberto[]): PedidoEmAberto[] {
  if (l.analise?.soImagem) return todos.filter((p) => p.fornecedorId === l.fornecedor);
  return l.analise?.pedidos ?? [];
}

const moeda = (v: string | null): string | null => {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : null;
};

const ROTULO_NAO_LIDO: Record<string, string> = {
  quantidade_t: "quantidade",
  emitente_cnpj: "CNPJ do emitente",
  data_nf: "data da nota",
  numero: "número da nota",
};
const rotuloNaoLido = (c: string) => ROTULO_NAO_LIDO[c] ?? c;

const CLASSE_CAMPO =
  "block w-full min-h-[44px] bg-paper border border-input rounded-md px-3 py-2 text-body-sm text-forest-ink placeholder:text-lichen disabled:opacity-60";

function situacao(l: Linha): { id: string; rotulo: string; classe: string } {
  if (l.fase === "lendo") return { id: "lendo", rotulo: "Lendo…", classe: "bg-parchment text-lichen" };
  if (l.fase === "recusada") return { id: "recusada", rotulo: "Recusada", classe: "bg-status-block-bg text-status-block-text" };
  if (l.fase === "gravando") return { id: "gravando", rotulo: "Gravando…", classe: "bg-parchment text-lichen" };
  if (l.fase === "gravada") return { id: "gravada", rotulo: "Gravada", classe: "bg-status-ok-bg text-status-ok-text" };
  if (l.fase === "erro") return { id: "erro", rotulo: "Com erro", classe: "bg-status-block-bg text-status-block-text" };
  const a = l.analise;
  if (a?.repetida) return { id: "repetida", rotulo: "Repetida", classe: "bg-status-warn-bg text-status-warn-text" };
  if (a?.bloqueio) return { id: "bloqueada", rotulo: "Bloqueada", classe: "bg-status-block-bg text-status-block-text" };
  if (a?.soImagem) return { id: "so-imagem", rotulo: "Só imagem", classe: "bg-status-warn-bg text-status-warn-text" };
  if (a && a.camposNaoLidos.length > 0) return { id: "parcial", rotulo: "Lida em parte", classe: "bg-status-warn-bg text-status-warn-text" };
  return { id: "lida", rotulo: "Lida", classe: "bg-status-ok-bg text-status-ok-text" };
}

/** Linha que "Gravar conferidas" envia: lida ou com erro de gravação, sem nota repetida e sem bloqueio. */
const gravavel = (l: Linha) => (l.fase === "pronta" || l.fase === "erro") && !!l.analise && !l.analise.repetida && !l.analise.bloqueio;

export function ImportarNotas({ pedidos, fornecedores, tanques }: ImportarNotasProps) {
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [avisoEnvio, setAvisoEnvio] = useState<string | null>(null);
  const [envio, setEnvio] = useState(0);
  const [gravando, setGravando] = useState(false);
  const travaGravar = useRef(false);
  const contador = useRef(0);

  const atualizar = (key: string, patch: Partial<Linha>) =>
    setLinhas((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const vazia = (arquivo: File): Linha => ({
    key: `nf-${++contador.current}`,
    arquivo,
    fase: "lendo",
    avisosGravacao: [],
    pedido: "",
    fornecedor: "",
    confirmaDestinatario: false,
    tanque: "",
    quantidade: "",
    numero: "",
    dataNf: "",
    serie: "",
    chave: "",
    cnpj: "",
    emitenteNome: "",
  });

  async function receber(arquivos: File[]) {
    if (arquivos.length === 0) return;
    const lote = arquivos.slice(0, MAX_ARQUIVOS);
    const fora = arquivos.length - lote.length;
    setAvisoEnvio(
      fora > 0
        ? `Só é possível enviar até ${MAX_ARQUIVOS} arquivos por envio. ${fora} ${fora === 1 ? "arquivo ficou" : "arquivos ficaram"} de fora: envie ${fora === 1 ? "esse" : "esses"} depois.`
        : null
    );
    setEnvio((n) => n + 1);

    const novas = lote.map(vazia);
    const aLer: Linha[] = [];
    for (const l of novas) {
      const xml = /\.xml$/i.test(l.arquivo.name);
      const limite = xml ? XML_MAX_BYTES : PDF_MAX_BYTES;
      if (l.arquivo.size > limite) {
        l.fase = "recusada";
        l.erro = xml ? MSG_XML_GRANDE : MSG_PDF_GRANDE;
      } else aLer.push(l);
    }
    setLinhas((prev) => [...prev, ...novas]);

    // Um arquivo por vez: o corpo de cada chamada tem teto, e a lista cresce na ordem do envio.
    for (const l of aLer) {
      const fd = new FormData();
      fd.set("arquivo", l.arquivo);
      try {
        const r = await analisarArquivoNfeAction(fd);
        if (!r.ok) {
          atualizar(l.key, { fase: "recusada", erro: r.error });
          continue;
        }
        const q = r.nota.cabecalho.quantidade_t;
        atualizar(l.key, {
          fase: "pronta",
          analise: r,
          // Um só pedido em aberto já vem escolhido; com vários a pessoa escolhe.
          pedido: r.pedidos.length === 1 ? r.pedidos[0].id : "",
          quantidade: q ? formatNumeroPtBr(Number(q)) : "",
          numero: r.nota.cabecalho.numero ?? "",
          dataNf: r.nota.cabecalho.data_nf ?? "",
          emitenteNome: r.nota.emitente.emitente_nome ?? "",
        });
      } catch {
        atualizar(l.key, { fase: "recusada", erro: MSG_SEM_CONEXAO });
      }
    }
  }

  /** Confere a linha no navegador; devolve o que falta ou `null`. O servidor confere tudo de novo. */
  function faltaDe(l: Linha): string | null {
    const a = l.analise;
    if (!a) return "Arquivo não lido.";
    if (a.soImagem && !l.fornecedor) return "Escolha o fornecedor.";
    const q = parseNumeroPtBr(l.quantidade);
    if (q === null || Number.isNaN(q) || q <= 0) return "Informe a quantidade em toneladas.";
    if ((!a.nota.cabecalho.numero && !l.numero.trim()) || (!a.nota.cabecalho.data_nf && !l.dataNf)) {
      return "Informe o número e a data da nota: o arquivo não trouxe.";
    }
    if (!l.pedido) return MSG_ESCOLHA_PEDIDO;
    if (a.destinatario?.situacao === "nome_diferente" && !l.confirmaDestinatario) return MSG_CONFIRMAR_DESTINATARIO;
    return null;
  }

  function montarForm(l: Linha, acao: "criar" | "completar", notaId?: string): FormData {
    const a = l.analise!;
    const fd = new FormData();
    fd.set("arquivo", l.arquivo);
    fd.set("hash", a.hash);
    fd.set("acao", acao);
    if (acao === "completar" && notaId) fd.set("nota_id", notaId);
    if (l.confirmaDestinatario) fd.set("destinatario_confirmado", "true");
    if (acao === "criar") {
      fd.set("pedido_id", l.pedido);
      fd.set("quantidade_t", l.quantidade.trim());
      if (l.tanque) fd.set("tanque_id", l.tanque);
      if (!a.nota.cabecalho.numero && l.numero.trim()) fd.set("numero", l.numero.trim());
      if (!a.nota.cabecalho.data_nf && l.dataNf) fd.set("data_nf", l.dataNf);
      if (l.serie.trim()) fd.set("serie", l.serie.trim());
      if (l.chave.trim()) fd.set("chave_acesso", l.chave.trim());
      if (l.cnpj.trim()) fd.set("emitente_cnpj", l.cnpj.trim());
      if (l.emitenteNome.trim() && !a.nota.emitente.emitente_nome) fd.set("emitente_nome", l.emitenteNome.trim());
    }
    return fd;
  }

  async function enviarLinha(l: Linha, acao: "criar" | "completar", notaId?: string) {
    atualizar(l.key, { fase: "gravando", erro: undefined, falta: undefined });
    try {
      const r = await gravarArquivoNfeAction(montarForm(l, acao, notaId));
      if (r.ok) atualizar(l.key, { fase: "gravada", notaId: r.notaId, avisosGravacao: r.avisos });
      else atualizar(l.key, { fase: "erro", erro: r.error });
    } catch {
      atualizar(l.key, { fase: "erro", erro: MSG_SEM_CONEXAO });
    }
  }

  async function gravarConferidas() {
    if (travaGravar.current) return;
    travaGravar.current = true;
    setGravando(true);
    try {
      for (const l of linhas.filter(gravavel)) {
        const falta = faltaDe(l);
        if (falta) {
          atualizar(l.key, { falta });
          continue;
        }
        await enviarLinha(l, "criar");
      }
    } finally {
      travaGravar.current = false;
      setGravando(false);
    }
  }

  async function completar(l: Linha) {
    if (travaGravar.current || !l.analise?.repetida) return;
    travaGravar.current = true;
    setGravando(true);
    try {
      await enviarLinha(l, "completar", l.analise.repetida.id);
    } finally {
      travaGravar.current = false;
      setGravando(false);
    }
  }

  const lendo = linhas.some((l) => l.fase === "lendo");
  const podeGravar = linhas.some(gravavel) && !lendo && !gravando;
  const gravadas = linhas.filter((l) => l.fase === "gravada").length;

  return (
    <div className="space-y-5">
      <section aria-labelledby="nf-envio" className="space-y-3" data-testid="nfe-importar-envio">
        <h2 id="nf-envio" className="font-display text-app-h2 text-forest-ink">
          Arquivos da nota
        </h2>
        <Dropzone
          key={envio}
          multiple
          accept=".xml,.pdf,application/pdf,text/xml,application/xml"
          label="Arraste os arquivos XML ou PDF aqui, ou clique para selecionar"
          hint={`Até ${MAX_ARQUIVOS} arquivos por envio · XML até 1 MB · PDF até 8 MB`}
          onFiles={(f) => void receber(f)}
        />
        {avisoEnvio && (
          <p role="alert" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text" data-testid="nfe-aviso-envio">
            {avisoEnvio}
          </p>
        )}
      </section>

      {linhas.length > 0 && (
        <section aria-labelledby="nf-conferir" className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="nf-conferir" className="font-display text-app-h2 text-forest-ink">
              Conferir antes de gravar
            </h2>
            <p className="text-app-label text-lichen">
              {linhas.length} {linhas.length === 1 ? "arquivo" : "arquivos"} · {gravadas} {gravadas === 1 ? "gravada" : "gravadas"} · nada é gravado até você confirmar
            </p>
          </div>

          <ul className="space-y-3" data-testid="nfe-linhas">
            {linhas.map((l) => (
              <LinhaNota
                key={l.key}
                l={l}
                pedidos={pedidos}
                fornecedores={fornecedores}
                tanques={tanques}
                ocupado={gravando}
                onEditar={(patch) => atualizar(l.key, { ...patch, falta: undefined })}
                onRecusar={() => setLinhas((prev) => prev.filter((x) => x.key !== l.key))}
                onCompletar={() => void completar(l)}
              />
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-fill btn-sm min-h-[44px]" disabled={!podeGravar} onClick={() => void gravarConferidas()}>
              {gravando ? "Gravando…" : "Gravar conferidas"}
            </button>
            {gravando && (
              <span role="status" className="text-app-label text-lichen">
                Gravando uma nota por vez. Não feche esta página.
              </span>
            )}
            <Link href="/nfe" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
              Voltar às notas fiscais
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

function Campo({ id, rotulo, children }: { id: string; rotulo: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-label-sm font-semibold text-lichen mb-1.5">
        {rotulo}
      </label>
      {children}
    </div>
  );
}

function LinhaNota({
  l,
  pedidos,
  fornecedores,
  tanques,
  ocupado,
  onEditar,
  onRecusar,
  onCompletar,
}: {
  l: Linha;
  pedidos: PedidoEmAberto[];
  fornecedores: { id: string; nome: string }[];
  tanques: OpcaoTanque[];
  ocupado: boolean;
  onEditar: (patch: Partial<Linha>) => void;
  onRecusar: () => void;
  onCompletar: () => void;
}) {
  const s = situacao(l);
  const a = l.analise;
  const nota = a?.nota;
  const editavel = !!a && !a.repetida && !a.bloqueio && (l.fase === "pronta" || l.fase === "erro");
  const naoLidos = a?.camposNaoLidos ?? [];
  const qtdNaoLida = naoLidos.includes("quantidade_t") || l.quantidade.trim() === "";
  const pedeNumero = !!nota && !nota.cabecalho.numero;
  const pedeData = !!nota && !nota.cabecalho.data_nf;
  const soImagem = !!a?.soImagem;
  const pedidosLinha = pedidosDaLinha(l, pedidos);
  const pedido = pedidosLinha.find((p) => p.id === l.pedido);
  const tanquesDoPedido = pedido ? tanques.filter((t) => t.usina_id === pedido.usinaId && t.ligante_id === pedido.liganteId) : [];
  const q = parseNumeroPtBr(l.quantidade);
  const acimaDoPedido = !!pedido && q !== null && !Number.isNaN(q) && q > 0 && passaDoQueFalta(q, pedido.faltaT);
  const destinatario = a?.destinatario ?? null;
  const valor = moeda(nota?.totais.valor_total ?? null);
  const porArquivo = a?.repetida?.origem === "xml" || a?.repetida?.origem === "pdf";

  return (
    <li className="rounded-card border border-forest-ink/8 bg-paper p-4 space-y-3" data-testid="nfe-linha" data-situacao={s.id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-app-cell text-forest-ink break-all">{l.arquivo.name}</span>
        <span className={clsx("inline-block rounded-badge px-2 py-0.5 text-app-label font-semibold", s.classe)}>{s.rotulo}</span>
      </div>

      {l.fase === "recusada" && (
        <p role="alert" className="text-app-body text-status-block-text">
          {l.erro}
        </p>
      )}

      {nota && a && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          <Dado rotulo="Emitente">
            {nota.emitente.emitente_nome ?? "—"}
            {nota.emitente.emitente_cnpj && <span className="block text-caption text-lichen">{formatCnpj(nota.emitente.emitente_cnpj)}</span>}
          </Dado>
          <Dado rotulo="Nota">
            {nota.cabecalho.numero ? `Nota ${nota.cabecalho.numero}` : "—"}
            {nota.cabecalho.serie && <span className="block text-caption text-lichen">Série {nota.cabecalho.serie}</span>}
          </Dado>
          <Dado rotulo="Emissão">{formatDate(nota.cabecalho.data_nf) ?? "—"}</Dado>
          <Dado rotulo="Valor da nota">{valor ?? "—"}</Dado>
        </dl>
      )}

      {a && a.avisos.length > 0 && (
        <ul className="space-y-1" data-testid="nfe-avisos">
          {a.avisos.map((t) => (
            <li key={t} className="rounded-input bg-status-warn-bg px-3 py-1.5 text-app-body text-status-warn-text">
              {t}
            </li>
          ))}
        </ul>
      )}

      {a?.bloqueio && (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-1.5 text-app-body text-status-block-text" data-testid="nfe-bloqueio">
          {a.bloqueio}
        </p>
      )}

      {a && !a.repetida && a.fornecedor?.homologado && (
        <p className="text-app-label text-lichen" data-testid="nfe-fornecedor">
          Fornecedor homologado: {a.fornecedor.nome}.
        </p>
      )}

      {(editavel || (!!a?.repetida && !porArquivo)) && destinatario?.situacao === "nome_diferente" && (
        <div className="space-y-2 rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text" data-testid="nfe-destinatario">
          <p>
            Razão social do destinatário na nota: <span data-testid="nfe-destinatario-nota">{destinatario.nomeNaNota ?? "—"}</span>. Na lista de CNPJ aceitos:{" "}
            <span data-testid="nfe-destinatario-lista">{destinatario.nomeNaLista ?? "—"}</span>.
          </p>
          <label className="flex min-h-[44px] items-center gap-2">
            <input
              type="checkbox"
              data-testid="nfe-confirmar-destinatario"
              checked={l.confirmaDestinatario}
              onChange={(e) => onEditar({ confirmaDestinatario: e.target.checked })}
            />
            Confirmo que esta nota é para {destinatario.nomeNaLista}.
          </label>
        </div>
      )}

      {naoLidos.length > 0 && !soImagem && (
        <p className="rounded-input bg-status-warn-bg px-3 py-1.5 text-app-body text-status-warn-text" data-testid="nfe-nao-lidos">
          Não foi possível ler: {naoLidos.map(rotuloNaoLido).join(", ")}. Confira e preencha à mão.
        </p>
      )}

      {editavel && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          {soImagem && (
            <Campo id={`${l.key}-forn`} rotulo="Fornecedor">
              <select
                id={`${l.key}-forn`}
                className={CLASSE_CAMPO}
                value={l.fornecedor}
                onChange={(e) => {
                  const doFornecedor = pedidos.filter((p) => p.fornecedorId === e.target.value);
                  onEditar({ fornecedor: e.target.value, pedido: doFornecedor.length === 1 ? doFornecedor[0].id : "", tanque: "" });
                }}
              >
                <option value="">Escolha…</option>
                {fornecedores.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          <Campo id={`${l.key}-ped`} rotulo="Pedido">
            <select
              id={`${l.key}-ped`}
              className={CLASSE_CAMPO}
              value={l.pedido}
              disabled={pedidosLinha.length === 0}
              onChange={(e) => onEditar({ pedido: e.target.value, tanque: "" })}
            >
              <option value="">Escolha…</option>
              {pedidosLinha.map((p) => (
                <option key={p.id} value={p.id}>
                  {rotuloPedidoNota(p)}
                </option>
              ))}
            </select>
          </Campo>
          {pedido && (
            <div className="text-app-body text-forest-ink">
              <span className="block text-label-sm font-semibold text-lichen mb-1.5">Usina e ligante do pedido</span>
              <span data-testid="nfe-usina">{pedido.usinaNome}</span> · <span data-testid="nfe-ligante">{pedido.liganteNome}</span>
            </div>
          )}
          <Campo id={`${l.key}-tq`} rotulo="Tanque">
            <select
              id={`${l.key}-tq`}
              className={CLASSE_CAMPO}
              value={l.tanque}
              disabled={!pedido}
              onChange={(e) => onEditar({ tanque: e.target.value })}
            >
              <option value="">Não informar</option>
              {tanquesDoPedido.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.codigo}
                </option>
              ))}
            </select>
          </Campo>
          <Campo id={`${l.key}-qtd`} rotulo="Quantidade (t)">
            <input
              id={`${l.key}-qtd`}
              inputMode="decimal"
              className={clsx(CLASSE_CAMPO, qtdNaoLida && "border-status-warn-dot")}
              value={l.quantidade}
              placeholder="Ex.: 30,5"
              aria-required="true"
              onChange={(e) => onEditar({ quantidade: e.target.value })}
            />
            {pedido && acimaDoPedido && (
              <p role="status" className="mt-1 text-caption text-status-warn-text" data-testid="nfe-aviso-quantidade">
                {avisoQuantidadeAcima(formatNumeroPtBr(q!), formatNumeroPtBr(pedido.faltaT))}
              </p>
            )}
          </Campo>
          {pedido?.aCaminhoSemNota && (
            <p role="status" className="md:col-span-4 rounded-input bg-status-warn-bg px-3 py-1.5 text-app-body text-status-warn-text" data-testid="nfe-aviso-caminhao">
              {AVISO_CAMINHAO_SEM_NOTA}
            </p>
          )}

          {(pedeNumero || pedeData) && (
            <>
              {pedeNumero && (
                <Campo id={`${l.key}-num`} rotulo="Número da nota *">
                  <input
                    id={`${l.key}-num`}
                    className={clsx(CLASSE_CAMPO, "border-status-warn-dot")}
                    value={l.numero}
                    aria-required="true"
                    onChange={(e) => onEditar({ numero: e.target.value })}
                  />
                </Campo>
              )}
              {pedeData && (
                <Campo id={`${l.key}-data`} rotulo="Data da nota *">
                  <input
                    id={`${l.key}-data`}
                    type="date"
                    className={clsx(CLASSE_CAMPO, "border-status-warn-dot")}
                    value={l.dataNf}
                    aria-required="true"
                    onChange={(e) => onEditar({ dataNf: e.target.value })}
                  />
                </Campo>
              )}
            </>
          )}

          {soImagem && (
            <>
              <Campo id={`${l.key}-serie`} rotulo="Série (opcional)">
                <input id={`${l.key}-serie`} className={CLASSE_CAMPO} value={l.serie} onChange={(e) => onEditar({ serie: e.target.value })} />
              </Campo>
              <Campo id={`${l.key}-chave`} rotulo="Chave de acesso, 44 dígitos (opcional)">
                <input
                  id={`${l.key}-chave`}
                  inputMode="numeric"
                  className={CLASSE_CAMPO}
                  value={l.chave}
                  onChange={(e) => onEditar({ chave: e.target.value })}
                />
              </Campo>
              <Campo id={`${l.key}-cnpj`} rotulo="CNPJ do emitente (opcional)">
                <input id={`${l.key}-cnpj`} inputMode="numeric" className={CLASSE_CAMPO} value={l.cnpj} onChange={(e) => onEditar({ cnpj: e.target.value })} />
              </Campo>
              <Campo id={`${l.key}-emit`} rotulo="Nome do emitente (opcional)">
                <input
                  id={`${l.key}-emit`}
                  className={CLASSE_CAMPO}
                  value={l.emitenteNome}
                  onChange={(e) => onEditar({ emitenteNome: e.target.value })}
                />
              </Campo>
            </>
          )}
        </div>
      )}

      {a?.repetida && (l.fase === "pronta" || l.fase === "erro") && (
        <div className="space-y-2" data-testid="nfe-repetida">
          <p className="text-app-body text-forest-ink">Esta nota já está gravada. Veja o que mudou e escolha o que fazer.</p>
          {!a.repetida.naObraAtiva && (
            <p className="rounded-input bg-status-warn-bg px-3 py-1.5 text-app-body text-status-warn-text">
              Atenção: a nota gravada é de outra obra do mesmo cliente.
            </p>
          )}
          {a.repetida.diferencas.length > 0 ? (
            <div className="overflow-auto rounded-card border border-forest-ink/8">
              <table className="w-full border-collapse" data-testid="nfe-diferencas">
                <thead>
                  <tr className="bg-cabecalho text-left text-forest-ink">
                    {["Campo", "No arquivo", "Já gravado"].map((t) => (
                      <th key={t} scope="col" className="px-3 py-2 font-mono text-app-eyebrow">
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {a.repetida.diferencas.map((d) => (
                    <tr key={d.campo} className="data-border align-top">
                      <td className="px-3 py-1.5 text-app-cell">{d.campo}</td>
                      <td className="px-3 py-1.5 text-app-cell tnum">{d.arquivo}</td>
                      <td className="px-3 py-1.5 text-app-cell tnum">{d.gravado}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-app-label text-lichen" data-testid="nfe-diferencas">
              Nenhuma diferença nos campos que o arquivo traz.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline btn-sm min-h-[44px]" disabled={ocupado} onClick={onRecusar}>
              Recusar
            </button>
            {porArquivo ? (
              <p className="self-center text-app-body text-lichen">{MSG_JA_LANCADA_POR_ARQUIVO}</p>
            ) : (
              <button type="button" className="btn btn-fill btn-sm min-h-[44px]" disabled={ocupado || !!a.bloqueio || (destinatario?.situacao === "nome_diferente" && !l.confirmaDestinatario)} onClick={onCompletar}>
                Completar a nota
              </button>
            )}
          </div>
        </div>
      )}

      {l.falta && (
        <p role="alert" className="text-app-body text-status-block-text">
          {l.falta}
        </p>
      )}
      {l.fase === "erro" && l.erro && (
        <p role="alert" className="text-app-body text-status-block-text">
          {l.erro}
        </p>
      )}

      {l.fase === "gravada" && l.notaId && (
        <div className="space-y-1">
          {a?.repetida && !a.repetida.naObraAtiva ? (
            // O detalhe filtra pela obra ativa: link para nota de outra obra daria página não encontrada.
            <p className="text-app-body text-forest-ink">Nota completada em outra obra do mesmo cliente.</p>
          ) : (
            <Link href={`/nfe/${l.notaId}`} className="inline-flex min-h-[44px] items-center text-app-body font-semibold text-accent-700 hover:underline">
              Ver a nota
            </Link>
          )}
          {l.avisosGravacao.map((t) => (
            <p key={t} className="text-app-label text-status-warn-text">
              {t}
            </p>
          ))}
        </div>
      )}
    </li>
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-app-label text-lichen">{rotulo}</dt>
      <dd className="text-app-body font-semibold text-forest-ink break-words">{children}</dd>
    </div>
  );
}
