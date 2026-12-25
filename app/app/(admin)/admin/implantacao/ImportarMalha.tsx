"use client";

import { useMemo, useState } from "react";
import { TentarDeNovoIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { ErroArquivoMalha, extrairPlacemarks, lerArquivoMalha } from "@/lib/domain/malha/kml";
import { normalizarMarcos, type ResultadoNormalizacao } from "@/lib/domain/malha/marcos";
import { formatObrasRenomeadas } from "@/lib/domain/format";
import { MAX_MARCOS_POR_LOTE } from "@/lib/malha/schema";
import { MalhaPreviewMapa } from "./MalhaPreviewMapa";

/**
 * Etapa Malha do wizard (T-169 f3): lê o KMZ NO NAVEGADOR, mostra prévia e
 * relatório, e só grava depois da confirmação. Spec §T-169-Malha §2.2 e §8.
 *
 * Os marcos já gravados que não vieram no arquivo são listados ANTES de
 * confirmar — a importação só cria/atualiza, nunca apaga (§3.1).
 */

type Estado =
  | { fase: "inicial" }
  | { fase: "lendo"; arquivo: string }
  | { fase: "previa"; arquivo: string; resultado: ResultadoNormalizacao; segundos: number }
  | { fase: "enviando"; enviados: number; total: number }
  | { fase: "concluido"; gravados: number; obrasRenomeadas: number; aviso?: string }
  | { fase: "erro"; mensagem: string; resultado?: ResultadoNormalizacao };

const MAX_LINHAS_RELATORIO = 100;

export function ImportarMalha({
  projetoId,
  enderecosExistentes,
}: {
  projetoId: string;
  enderecosExistentes: string[];
}) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });

  async function lerArquivo(arquivo: File) {
    setEstado({ fase: "lendo", arquivo: arquivo.name });
    const inicio = performance.now();
    try {
      const kml = await lerArquivoMalha(await arquivo.arrayBuffer(), arquivo.name);
      const resultado = normalizarMarcos(extrairPlacemarks(kml));
      const segundos = (performance.now() - inicio) / 1000;
      setEstado({ fase: "previa", arquivo: arquivo.name, resultado, segundos });
    } catch (e) {
      setEstado({
        fase: "erro",
        mensagem: e instanceof ErroArquivoMalha ? e.message : "Não foi possível ler o arquivo.",
      });
    }
  }

  async function gravar(resultado: ResultadoNormalizacao) {
    const { marcos } = resultado;
    setEstado({ fase: "enviando", enviados: 0, total: marcos.length });
    let obrasRenomeadas = 0;
    let aviso: string | undefined;
    for (let i = 0; i < marcos.length; i += MAX_MARCOS_POR_LOTE) {
      const lote = marcos.slice(i, i + MAX_MARCOS_POR_LOTE);
      const final = i + MAX_MARCOS_POR_LOTE >= marcos.length;
      let resposta: Response;
      try {
        resposta = await fetch(`/api/malha/${projetoId}/importar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ marcos: lote, final }),
        });
      } catch {
        setEstado({ fase: "erro", mensagem: "Sem conexão com o servidor.", resultado });
        return;
      }
      if (!resposta.ok) {
        const corpo = (await resposta.json().catch(() => ({}))) as { error?: string };
        setEstado({ fase: "erro", mensagem: corpo.error ?? `Falha ao gravar (HTTP ${resposta.status}).`, resultado });
        return;
      }
      const corpo = (await resposta.json().catch(() => ({}))) as { obrasRenomeadas?: number; aviso?: string };
      obrasRenomeadas = corpo.obrasRenomeadas ?? 0; // só o último lote renomeia
      aviso = corpo.aviso ?? aviso;
      setEstado({ fase: "enviando", enviados: i + lote.length, total: marcos.length });
    }
    setEstado({ fase: "concluido", gravados: marcos.length, obrasRenomeadas, aviso });
    router.refresh();
  }

  return (
    <section className="rounded-card bg-paper elev-lattice p-5" aria-labelledby="importar-malha-titulo">
      <h2 id="importar-malha-titulo" className="font-display text-app-h2 text-forest-ink">
        Importar KMZ de marcos
      </h2>

      {(estado.fase === "inicial" || estado.fase === "concluido" || estado.fase === "erro") && (
        <label className="mt-3 block">
          <span className="text-app-label font-medium text-lichen">Arquivo .kmz ou .kml</span>
          <input
            type="file"
            accept=".kmz,.kml"
            className="mt-1 block text-app-body"
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              if (arquivo) void lerArquivo(arquivo);
              e.target.value = "";
            }}
          />
        </label>
      )}

      {estado.fase === "lendo" && (
        <p className="mt-3 text-app-body text-lichen" role="status">
          Lendo {estado.arquivo}…
        </p>
      )}

      {estado.fase === "previa" && (
        <Previa
          estado={estado}
          enderecosExistentes={enderecosExistentes}
          onConfirmar={() => void gravar(estado.resultado)}
          onCancelar={() => setEstado({ fase: "inicial" })}
        />
      )}

      {estado.fase === "enviando" && (
        <p className="mt-3 text-app-body text-lichen" role="status">
          Gravando… {estado.enviados} de {estado.total} marcos.
        </p>
      )}

      {estado.fase === "concluido" && (
        <p className="mt-3 text-app-body text-status-ok-text" role="status">
          {estado.gravados} marcos gravados.
          {estado.obrasRenomeadas > 0 && <> {formatObrasRenomeadas(estado.obrasRenomeadas)}</>}
        </p>
      )}
      {estado.fase === "concluido" && estado.aviso && (
        <p className="mt-1 text-app-label text-status-block-text" role="alert">
          {estado.aviso}
        </p>
      )}

      {estado.fase === "erro" && (
        <div className="mt-3" role="alert">
          <p className="text-app-body text-status-block-text">{estado.mensagem}</p>
          {estado.resultado && (
            <button
              type="button"
              className="btn btn-fill btn-sm mt-2 inline-flex items-center gap-2 whitespace-nowrap"
              onClick={() => void gravar(estado.resultado!)}
            >
              <TentarDeNovoIcon width={20} height={20} />
              Tentar de novo
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Previa({
  estado,
  enderecosExistentes,
  onConfirmar,
  onCancelar,
}: {
  estado: Extract<Estado, { fase: "previa" }>;
  enderecosExistentes: string[];
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const { resultado, arquivo, segundos } = estado;
  const erros = resultado.relatorio.filter((i) => i.nivel === "erro").length;
  const avisos = resultado.relatorio.length - erros;

  const ausentes = useMemo(() => {
    const noArquivo = new Set(resultado.marcos.map((m) => `${m.rodovia}|${m.km}`));
    return enderecosExistentes.filter((e) => !noArquivo.has(e)).length;
  }, [resultado.marcos, enderecosExistentes]);

  // Erros primeiro: são eles que o usuário precisa corrigir no arquivo.
  const itens = [...resultado.relatorio].sort(
    (a, b) => Number(a.nivel === "aviso") - Number(b.nivel === "aviso") || a.linha - b.linha
  );

  return (
    <div className="mt-3 space-y-4">
      <p className="text-app-body text-lichen">
        {arquivo} · lido em {segundos.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s
      </p>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="malha-previa-resumo">
        <Contador rotulo="Marcos no arquivo" valor={resultado.total} />
        <Contador rotulo="Serão gravados" valor={resultado.marcos.length} />
        <Contador rotulo="Com erro (ficam fora)" valor={erros} tom={erros > 0 ? "erro" : undefined} />
        <Contador rotulo="Avisos" valor={avisos} />
      </dl>

      {ausentes > 0 && (
        <p className="text-app-body text-lichen" data-testid="malha-previa-ausentes">
          {ausentes} marco(s) já cadastrado(s) não estão neste arquivo e serão mantidos.
        </p>
      )}

      {resultado.marcos.length > 0 && <MalhaPreviewMapa pontos={resultado.marcos} />}

      {itens.length > 0 && (
        <div className="overflow-auto max-h-80 rounded-card border border-[rgba(0,31,31,0.08)]">
          <table className="w-full border-collapse" data-testid="malha-previa-relatorio">
            <thead>
              <tr className="bg-forest-ink text-parchment text-left">
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Linha</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Marco</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Tipo</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Problema</th>
              </tr>
            </thead>
            <tbody>
              {itens.slice(0, MAX_LINHAS_RELATORIO).map((i) => (
                <tr key={`${i.linha}-${i.codigo}`} className="data-border">
                  <td className="px-3 py-1.5 text-app-cell font-mono tnum">{i.linha}</td>
                  <td className="px-3 py-1.5 text-app-cell font-mono">{i.nome}</td>
                  <td className="px-3 py-1.5 text-app-cell">
                    <span
                      className={`inline-block rounded-badge px-2 py-0.5 text-app-label ${
                        i.nivel === "erro"
                          ? "bg-status-block-bg text-status-block-text"
                          : "bg-status-draft-bg text-status-draft-text"
                      }`}
                    >
                      {i.nivel === "erro" ? "Erro" : "Aviso"}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-app-cell">{i.mensagem}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {itens.length > MAX_LINHAS_RELATORIO && (
            <p className="px-3 py-2 text-app-label text-mist">
              e mais {itens.length - MAX_LINHAS_RELATORIO} item(ns).
            </p>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-fill btn-sm"
          disabled={resultado.marcos.length === 0}
          onClick={onConfirmar}
        >
          Gravar {resultado.marcos.length} marcos
        </button>
        <button type="button" className="btn btn-sm" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function Contador({ rotulo, valor, tom }: { rotulo: string; valor: number; tom?: "erro" }) {
  return (
    <div className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2">
      <dt className="text-app-label text-lichen">{rotulo}</dt>
      <dd className={`font-display text-app-h2 tnum ${tom === "erro" ? "text-status-block-text" : "text-forest-ink"}`}>
        {valor.toLocaleString("pt-BR")}
      </dd>
    </div>
  );
}
