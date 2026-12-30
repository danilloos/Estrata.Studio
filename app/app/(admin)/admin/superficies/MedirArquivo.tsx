"use client";

import { useEffect, useRef, useState } from "react";
import { MedirArquivoIcon } from "@/components/icons/funcao";
import { formatDecimal } from "@/lib/domain/format";
import { bytesPtBr } from "@/lib/admin/superficie/schema";
import { medirArquivo, plural, TAMANHO_MAX_BYTES, type Faixa, type RelatorioMedida, type ResultadoMedida } from "@/lib/admin/superficie/medir";
import type { PedidoMedida, RespostaMedida } from "@/lib/admin/superficie/medir.worker";

/**
 * Botão "Medir arquivo": a pessoa escolhe um LandXML do computador e vê o relatório de tamanho, sem gravar nada.
 * O trabalho pesado roda aqui no navegador, num Web Worker, lendo o arquivo em fluxo. Nada é enviado ao servidor nem ao
 * armazenamento: este componente não chama action nem rede. Só computador: abaixo de 640 px (`sm` do Tailwind, o mesmo corte
 * que a tabela da tela usa para virar lista) o botão some e entra o texto "use um computador".
 */
const criarWorkerPadrao = () => new Worker(new URL("../../../../lib/admin/superficie/medir.worker.ts", import.meta.url));

type Estado =
  | { tipo: "ocioso" }
  | { tipo: "medindo"; nome: string; lidos: number; total: number }
  | { tipo: "pronto"; nome: string; resultado: ResultadoMedida }
  | { tipo: "cancelado" }
  | { tipo: "falha"; nome: string };

const N = (n: number) => formatDecimal(n, 0);
const faixa = (f: Faixa | null) => (f ? `de ${formatDecimal(f.min, 2)} a ${formatDecimal(f.max, 2)} m` : "sem ponto válido");

export function MedirArquivo({
  tetoArquivo,
  restanteCliente,
  criarWorker = criarWorkerPadrao,
}: {
  tetoArquivo: number;
  restanteCliente: number;
  criarWorker?: () => Worker;
}) {
  const [estado, setEstado] = useState<Estado>({ tipo: "ocioso" });
  const entrada = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker | null>(null);
  const foco = useRef<HTMLElement | null>(null);
  const tomarFoco = (el: HTMLElement | null) => {
    foco.current = el;
  };

  const encerrar = () => {
    worker.current?.terminate();
    worker.current = null;
  };
  useEffect(() => encerrar, []);
  // O foco vai para o resultado quando a leitura termina (leitor de tela anuncia o título).
  useEffect(() => {
    if (estado.tipo !== "medindo" && estado.tipo !== "ocioso") foco.current?.focus();
  }, [estado.tipo]);

  function abrirEscolha() {
    // Defesa: em tela pequena o botão está escondido pelo CSS; se algo o acionar, não mede.
    if (typeof window.matchMedia === "function" && !window.matchMedia("(min-width: 640px)").matches) return;
    entrada.current?.click();
  }

  async function aoEscolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    encerrar();
    // Tamanho (vazio ou acima de 600 MB): a mesma função do worker recusa sem ler nada, e sem abrir o worker.
    if (arquivo.size === 0 || arquivo.size > TAMANHO_MAX_BYTES) {
      const recusa = await medirArquivo({ nome: arquivo.name, bytes: arquivo.size, fluxo: (async function* () {})(), tetoArquivo, restanteCliente });
      setEstado({ tipo: "pronto", nome: arquivo.name, resultado: recusa });
      return;
    }
    const w = criarWorker();
    worker.current = w;
    w.onmessage = (ev: MessageEvent<RespostaMedida>) => {
      const r = ev.data;
      if (r.tipo === "progresso") setEstado({ tipo: "medindo", nome: arquivo.name, lidos: r.lidos, total: r.total });
      else {
        encerrar();
        setEstado({ tipo: "pronto", nome: arquivo.name, resultado: r.resultado });
      }
    };
    w.onerror = () => {
      encerrar();
      setEstado({ tipo: "falha", nome: arquivo.name });
    };
    w.onmessageerror = () => {
      encerrar();
      setEstado({
        tipo: "pronto",
        nome: arquivo.name,
        resultado: { ok: false, motivo: "ilegivel", mensagem: "Não foi possível ler o arquivo. Tente de novo." },
      });
    };
    setEstado({ tipo: "medindo", nome: arquivo.name, lidos: 0, total: arquivo.size });
    const pedido: PedidoMedida = { tipo: "medir", arquivo, tetoArquivo, restanteCliente };
    w.postMessage(pedido);
  }

  function cancelar() {
    encerrar();
    setEstado({ tipo: "cancelado" });
  }

  const medindo = estado.tipo === "medindo";
  const pct = estado.tipo === "medindo" && estado.total > 0 ? Math.min(100, Math.floor((estado.lidos / estado.total) * 100)) : 0;

  return (
    <section aria-label="Medir arquivo" data-testid="medir-arquivo" className="space-y-3">
      <div>
        <input
          ref={entrada}
          type="file"
          accept=".xml,application/xml,text/xml"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="medir-arquivo-input"
          onChange={aoEscolher}
        />
        <button
          type="button"
          onClick={abrirEscolha}
          disabled={medindo}
          className="btn btn-fill btn-sm hidden items-center gap-2 sm:inline-flex"
        >
          <MedirArquivoIcon width={20} height={20} />
          Medir arquivo
        </button>
        <p className="text-app-label text-lichen sm:hidden">Para medir um arquivo, use um computador. Esta tela continua servindo para ver, acompanhar e descartar.</p>
      </div>

      {medindo && (
        <div data-testid="medir-progresso" className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-cell text-forest-ink">Lendo {estado.nome}…</p>
          <div
            role="progressbar"
            aria-label="Leitura do arquivo"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="relative mt-2 h-3 w-full overflow-hidden rounded-[2px] bg-forest-ink/10"
          >
            {/* Azul cheio é o que já foi lido; o zebrado é a frente de serviço. */}
            <div className="absolute inset-0 flex text-accent-700" style={{ transform: `translateX(${pct - 100}%)` }}>
              <div className="min-w-0 flex-1 bg-current" />
              <div className="zebrado zebrado-anda w-16" />
            </div>
          </div>
          <p className="mt-1 text-app-label text-lichen">{pct}% de {bytesPtBr(estado.total)}. Nada é gravado nem enviado.</p>
          <p role="status" className="sr-only">Lendo o arquivo: {Math.floor(pct / 10) * 10}%</p>
          <button type="button" onClick={cancelar} className="btn btn-outline btn-sm mt-3">
            Cancelar
          </button>
        </div>
      )}

      {estado.tipo === "cancelado" && (
        <p ref={tomarFoco} tabIndex={-1} role="status" className="text-app-cell text-forest-ink outline-none">
          Medição cancelada. Nada foi gravado nem enviado.
        </p>
      )}

      {estado.tipo === "falha" && (
        <p role="alert" className="text-app-cell text-status-block-text">
          Não foi possível medir o arquivo <span className="font-mono break-all">{estado.nome}</span>: a leitura parou no navegador (pode ter faltado memória). Nada foi gravado. Feche outras abas e tente de novo, ou use o comando de terminal.
        </p>
      )}

      {estado.tipo === "pronto" && !estado.resultado.ok && (
        <div
          ref={tomarFoco}
          tabIndex={-1}
          role="alert"
          className="rounded-card bg-paper elev-lattice p-4 text-app-cell text-status-block-text focus:outline-hidden"
        >
          <p>
            <span className="font-mono break-all">{estado.nome}</span>: {estado.resultado.mensagem}
          </p>
          <p className="mt-1 text-lichen">Nada foi gravado nem enviado.</p>
        </div>
      )}

      {estado.tipo === "pronto" && estado.resultado.ok && <Resultado r={estado.resultado.relatorio} tomarFoco={tomarFoco} />}
    </section>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[14rem_1fr] sm:gap-3">
      <dt className="text-app-label text-lichen">{rotulo}</dt>
      <dd className="text-app-cell text-forest-ink">{children}</dd>
    </div>
  );
}

function Resultado({ r, tomarFoco }: { r: RelatorioMedida; tomarFoco: (el: HTMLElement | null) => void }) {
  const motivos = [...r.recusas, ...(r.cabeNoArquivo ? [] : [`O arquivo passa do teto de ${N(r.tetoArquivo)} pontos por arquivo.`])];
  const cabe = motivos.length === 0 && r.cabeNoCliente;
  const validos = Math.max(0, r.pontosTotal - r.pontosInvalidos);
  return (
    <section aria-labelledby="medir-resultado-titulo" className="rounded-card bg-paper elev-lattice p-4 space-y-3">
      <h2 id="medir-resultado-titulo" ref={tomarFoco} tabIndex={-1} className="font-display text-app-h2 text-forest-ink focus:outline-hidden">
        Resultado da medição
      </h2>
      <p data-testid="medir-cabe" className={`text-app-body font-medium ${cabe ? "text-forest-ink" : "text-status-block-text"}`}>
        {cabe ? "Cabe na carga: sim" : "Cabe na carga: não"}
      </p>
      {motivos.length > 0 && (
        <div role="alert" className="text-app-cell text-status-block-text">
          <p className="font-medium">A carga deste arquivo não seguiria:</p>
          <ul className="list-disc pl-5">
            {motivos.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      <dl className="space-y-2">
        <Linha rotulo="Arquivo">
          {r.nome} ({bytesPtBr(r.bytes)})
        </Linha>
        <Linha rotulo="Pontos">
          {N(r.pontosTotal)} {plural(r.pontosTotal, "ponto no arquivo", "pontos no arquivo")}: {N(validos)} {plural(validos, "válido", "válidos")} e{" "}
          {N(r.pontosInvalidos)} {plural(r.pontosInvalidos, "inválido", "inválidos")}, em {N(r.superficies)} {plural(r.superficies, "superfície", "superfícies")}
        </Linha>
        <Linha rotulo="Norte">{faixa(r.norte)}</Linha>
        <Linha rotulo="Leste">{faixa(r.leste)}</Linha>
        <Linha rotulo="Cota">{faixa(r.cota)}</Linha>
      </dl>
      <details className="border-t border-forest-ink/8 pt-2">
        <summary className="cursor-pointer text-app-cell text-forest-ink">Detalhe técnico</summary>
        <dl className="mt-2 space-y-2">
          <Linha rotulo="Resumo SHA-256 do original">
            <span className="font-mono break-all">{r.sha256}</span>
          </Linha>
          <Linha rotulo="O que a carga faria">
            {N(r.blocos)} {plural(r.blocos, "bloco", "blocos")} de 100 m ({N(r.partes)} {plural(r.partes, "parte", "partes")}, {formatDecimal(r.bytesDeBloco / 1024 ** 2, 2)} MB), enviados
            em {N(r.lotes)} {plural(r.lotes, "lote", "lotes")}
          </Linha>
          <Linha rotulo="Teto por arquivo">
            {r.cabeNoArquivo ? "Cabe" : "Não cabe"} no teto de {N(r.tetoArquivo)} pontos por arquivo.
          </Linha>
          <Linha rotulo="Teto do cliente">
            {r.cabeNoCliente ? "Cabe" : "Não cabe"}: restam {N(Math.max(0, r.restanteCliente))} pontos do teto do cliente.
          </Linha>
        </dl>
      </details>
      <p className="text-app-label text-lichen">
        Nada foi gravado nem enviado: a medição ficou neste navegador. A faixa de coordenadas do fuso não é conferida aqui; a carga confere.
      </p>
    </section>
  );
}
