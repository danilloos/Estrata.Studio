"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dropzone } from "@/components/ui/Dropzone";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ANEXO_MAX_BYTES, MSG_IMPORTACAO_GRANDE } from "@/lib/sondagem/schema";
import {
  analisarImportacaoAction,
  confirmarImportacaoAction,
  type AnaliseImportacaoState,
  type GravacaoImportacaoState,
} from "../importar_actions";

/**
 * Importação de sondagens por planilha (T-193 Task 9) — SPECS §Sondagens §7.
 * Operate: o técnico quer saber por que linhas foram recusadas. Duas etapas, como a
 * malha: analisar (nada é gravado) → conferir o relatório → gravar. A gravação reenvia o
 * mesmo arquivo; o servidor o relê e confere o hash (nunca grava um plano que o usuário
 * não viu).
 */

type Analise = Extract<AnaliseImportacaoState, { ok: true }>;
type Gravacao = Extract<GravacaoImportacaoState, { ok: true }>;
type Estado =
  | { fase: "inicial"; erro?: string }
  | { fase: "analisando"; arquivo: File }
  | { fase: "relatorio"; arquivo: File; analise: Analise; erro?: string }
  | { fase: "gravando"; arquivo: File; analise: Analise }
  | { fase: "concluido"; resultado: Gravacao };

type Filtro = "todos" | "erro" | "aviso";
const POR_PAGINA = 200;
const int = (n: number) => n.toLocaleString("pt-BR");
const listaCodigos = (c: string[], max = 20) => c.slice(0, max).join(", ") + (c.length > max ? ` e mais ${int(c.length - max)}` : "");

export function ImportarSondagens() {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });

  async function analisar(arquivo: File) {
    // Acima disso o Next corta o corpo antes da action (HTTP 500): confere aqui, antes de enviar.
    if (arquivo.size > ANEXO_MAX_BYTES) {
      setEstado({ fase: "inicial", erro: MSG_IMPORTACAO_GRANDE });
      return;
    }
    setEstado({ fase: "analisando", arquivo });
    const fd = new FormData();
    fd.set("arquivo", arquivo);
    try {
      const r = await analisarImportacaoAction(fd);
      setEstado(r.ok ? { fase: "relatorio", arquivo, analise: r } : { fase: "inicial", erro: r.error });
    } catch {
      setEstado({ fase: "inicial", erro: "Sem conexão com o servidor. Tente de novo." });
    }
  }

  async function gravar(arquivo: File, analise: Analise) {
    setEstado({ fase: "gravando", arquivo, analise });
    const fd = new FormData();
    fd.set("arquivo", arquivo);
    fd.set("hash", analise.hash);
    try {
      const r = await confirmarImportacaoAction(fd);
      if (r.ok) {
        setEstado({ fase: "concluido", resultado: r });
        router.refresh();
      } else setEstado({ fase: "relatorio", arquivo, analise, erro: r.error });
    } catch {
      setEstado({ fase: "relatorio", arquivo, analise, erro: "Sem conexão com o servidor. Confira o acervo antes de tentar de novo." });
    }
  }

  const voltar = () => setEstado({ fase: "inicial" });

  return (
    <div className="space-y-5">
      {estado.fase === "inicial" && (
        <section aria-labelledby="imp-arquivo" className="space-y-3">
          <h2 id="imp-arquivo" className="font-display text-app-h2 text-forest-ink">
            Arquivo da planilha
          </h2>
          <Dropzone
            accept=".xlsx"
            label="Arraste a planilha .xlsx aqui ou clique para selecionar"
            hint="Planilha-modelo preenchida · até 10 MB · para arquivos grandes, importe em lotes de até 200 furos"
            onFiles={(f) => f[0] && void analisar(f[0])}
          />
          {estado.erro && (
            <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
              {estado.erro}
            </p>
          )}
        </section>
      )}

      {estado.fase === "analisando" && (
        <p role="status" className="text-app-body text-lichen">
          Analisando {estado.arquivo.name}…
        </p>
      )}

      {(estado.fase === "relatorio" || estado.fase === "gravando") && (
        <Relatorio
          analise={estado.analise}
          arquivo={estado.arquivo.name}
          gravando={estado.fase === "gravando"}
          erro={estado.fase === "relatorio" ? estado.erro : undefined}
          onGravar={() => void gravar(estado.arquivo, estado.analise)}
          onVoltar={voltar}
        />
      )}

      {estado.fase === "concluido" && <Concluido r={estado.resultado} onOutro={voltar} />}
    </div>
  );
}

function Contador({ rotulo, valor, tom }: { rotulo: string; valor: number; tom?: "erro" | "ok" }) {
  const cor = tom === "erro" && valor > 0 ? "text-status-block-text" : "text-forest-ink";
  return (
    <div className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2">
      <dt className="text-app-label text-lichen">{rotulo}</dt>
      <dd className={`font-display text-app-h2 tnum ${cor}`}>{int(valor)}</dd>
    </div>
  );
}

function Relatorio({
  analise,
  arquivo,
  gravando,
  erro,
  onGravar,
  onVoltar,
}: {
  analise: Analise;
  arquivo: string;
  gravando: boolean;
  erro?: string;
  onGravar: () => void;
  onVoltar: () => void;
}) {
  const { resumo, problemas } = analise;
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [limite, setLimite] = useState(POR_PAGINA);
  const validos = resumo.aCriar + resumo.aAtualizar;

  const visiveis = problemas
    .filter((p) => filtro === "todos" || p.nivel === filtro)
    // Erros primeiro: são eles que o técnico precisa corrigir na planilha.
    .sort((a, b) => Number(a.nivel === "aviso") - Number(b.nivel === "aviso"));

  return (
    <section aria-labelledby="imp-relatorio" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="imp-relatorio" className="font-display text-app-h2 text-forest-ink">
          Relatório da análise
        </h2>
        <p className="text-app-label text-lichen">{arquivo} · nada foi gravado ainda</p>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-testid="sondagens-import-resumo">
        <Contador rotulo="Furos no arquivo" valor={resumo.furosNoArquivo} />
        <Contador rotulo="A criar" valor={resumo.aCriar} />
        <Contador rotulo="A atualizar" valor={resumo.aAtualizar} />
        <Contador rotulo="Excluídos por erro" valor={resumo.excluidos} tom="erro" />
        <Contador rotulo="Avisos" valor={resumo.avisos} />
      </dl>

      {analise.linhasSemFuro > 0 && (
        <p role="alert" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text" data-testid="sondagens-import-sem-furo">
          Há {int(analise.linhasSemFuro)} {analise.linhasSemFuro === 1 ? "linha que não pertence" : "linhas que não pertencem"} a nenhum furo do arquivo — confira os códigos antes de confirmar.
        </p>
      )}

      {analise.conferidosAAtualizar.length > 0 && (
        <p className="text-app-body text-status-warn-text" data-testid="sondagens-import-conferidos">
          {int(analise.conferidosAAtualizar.length)} {analise.conferidosAAtualizar.length === 1 ? "furo a atualizar está conferido e voltará" : "furos a atualizar estão conferidos e voltarão"} a rascunho se o arquivo mudar algum dado:{" "}
          <span className="font-mono">{listaCodigos(analise.conferidosAAtualizar)}</span>. Furo idêntico ao arquivo continua conferido.
        </p>
      )}

      {resumo.excluidos > 0 && (
        <p className="text-app-body text-lichen">
          Um erro em qualquer linha de um furo (dados do furo, camadas, SPT, nível d&apos;água ou manobras) exclui o furo inteiro: nunca se grava um furo pela metade.
          Corrija a planilha e envie de novo para incluí-los.
        </p>
      )}

      {problemas.length > 0 ? (
        <div className="space-y-2">
          <SegmentedControl<Filtro>
            ariaLabel="Filtrar relatório por nível"
            value={filtro}
            onChange={(v) => {
              setFiltro(v);
              setLimite(POR_PAGINA);
            }}
            options={[
              { value: "todos", label: `Todos (${int(resumo.erros + resumo.avisos)})` },
              { value: "erro", label: `Erros (${int(resumo.erros)})` },
              { value: "aviso", label: `Avisos (${int(resumo.avisos)})` },
            ]}
          />
          <div className="max-h-[28rem] overflow-auto rounded-card border border-[rgba(0,31,31,0.08)]">
            <table className="w-full border-collapse" data-testid="sondagens-import-relatorio">
              <thead className="sticky top-0">
                <tr className="bg-forest-ink text-left text-parchment">
                  {["Aba", "Linha", "Furo", "Nível", "Problema"].map((t) => (
                    <th key={t} scope="col" className="px-3 py-2 font-mono text-app-eyebrow uppercase">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visiveis.slice(0, limite).map((p, i) => (
                  <tr key={`${p.aba}-${p.linha}-${p.codigo}-${i}`} className="data-border align-top">
                    <td className="px-3 py-1.5 font-mono text-app-cell">{p.aba}</td>
                    <td className="px-3 py-1.5 font-mono text-app-cell tnum">{p.linha}</td>
                    <td className="px-3 py-1.5 font-mono text-app-cell">{p.furo ?? "—"}</td>
                    <td className="px-3 py-1.5 text-app-cell">
                      <span
                        className={`inline-block rounded-badge px-2 py-0.5 text-app-label ${
                          p.nivel === "erro" ? "bg-status-block-bg text-status-block-text" : "bg-status-warn-bg text-status-warn-text"
                        }`}
                      >
                        {p.nivel === "erro" ? "Erro" : "Aviso"}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-app-cell">{p.mensagem}</td>
                  </tr>
                ))}
                {visiveis.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-app-body text-lichen">
                      Nenhum item neste filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {visiveis.length > limite && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setLimite((l) => l + POR_PAGINA)}>
              Mostrar mais ({int(visiveis.length - limite)})
            </button>
          )}
          {analise.problemasOmitidos > 0 && (
            <p className="text-app-label text-mist">
              O relatório mostra os primeiros {int(problemas.length)} itens; há mais {int(analise.problemasOmitidos)} que não couberam. Corrija os primeiros e analise de novo.
            </p>
          )}
        </div>
      ) : (
        <p className="text-app-body text-status-ok-text">Nenhum problema encontrado.</p>
      )}

      {erro && (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
          {erro}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-fill btn-sm min-h-[44px]" disabled={validos === 0 || gravando} onClick={onGravar}>
          {gravando ? "Gravando…" : validos === 0 ? "Nenhum furo válido para gravar" : `Gravar ${int(validos)} ${validos === 1 ? "furo" : "furos"}`}
        </button>
        <button type="button" className="btn btn-outline btn-sm min-h-[44px]" disabled={gravando} onClick={onVoltar}>
          Escolher outro arquivo
        </button>
        {gravando && (
          <span role="status" className="text-app-label text-lichen">
            Gravando furo a furo; arquivos grandes levam alguns minutos. Não feche esta página.
          </span>
        )}
      </div>
    </section>
  );
}

function Concluido({ r, onOutro }: { r: Gravacao; onOutro: () => void }) {
  const falhas = r.resultados.filter((x) => x.resultado === "falhou");
  const rascunho = r.resultados.filter((x) => x.resultado !== "falhou" && x.voltouRascunho).map((x) => x.codigo);
  const comPosicao = r.resultados.filter((x) => x.resultado !== "falhou" && x.avisosPosicao.length > 0);
  return (
    <section aria-labelledby="imp-resumo" className="space-y-4" data-testid="sondagens-import-final">
      <h2 id="imp-resumo" className="font-display text-app-h2 text-forest-ink">
        Importação concluída
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5" role="status">
        <Contador rotulo="Criados" valor={r.criados} />
        <Contador rotulo="Atualizados" valor={r.atualizados} />
        <Contador rotulo="Sem alterações" valor={r.semAlteracoes} />
        <Contador rotulo="Falharam ao gravar" valor={r.falhas} tom="erro" />
        <Contador rotulo="Excluídos na análise" valor={r.excluidos} />
      </dl>

      {falhas.length > 0 && (
        <div role="alert" className="space-y-2">
          <p className="text-app-body text-status-block-text">Estes furos não foram gravados por completo:</p>
          <div className="overflow-auto rounded-card border border-[rgba(0,31,31,0.08)]">
            <table className="w-full border-collapse" data-testid="sondagens-import-falhas">
              <thead>
                <tr className="bg-forest-ink text-left text-parchment">
                  <th scope="col" className="px-3 py-2 font-mono text-app-eyebrow uppercase">Furo</th>
                  <th scope="col" className="px-3 py-2 font-mono text-app-eyebrow uppercase">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {falhas.map((f) => (
                  <tr key={f.codigo} className="data-border align-top">
                    <td className="px-3 py-1.5 font-mono text-app-cell">{f.codigo}</td>
                    <td className="px-3 py-1.5 text-app-cell">{f.mensagem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {rascunho.length > 0 && (
        <p className="text-app-body text-lichen" data-testid="sondagens-import-rascunho">
          Voltaram a rascunho (estavam conferidos; confira de novo): <span className="font-mono">{listaCodigos(rascunho, 50)}</span>.
        </p>
      )}

      {comPosicao.length > 0 && (
        <div className="space-y-1" data-testid="sondagens-import-posicao">
          <p className="text-app-body text-lichen">Furos gravados com avisos de posição:</p>
          <ul className="list-disc pl-5 text-app-cell">
            {comPosicao.slice(0, 50).map((x) => (
              <li key={x.codigo}>
                <span className="font-mono">{x.codigo}</span>: {x.avisosPosicao.join(" ")}
              </li>
            ))}
          </ul>
          {comPosicao.length > 50 && <p className="text-app-label text-mist">e mais {int(comPosicao.length - 50)} furos.</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Link href="/sondagens" className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center">
          Ver sondagens
        </Link>
        <button type="button" className="btn btn-outline btn-sm min-h-[44px]" onClick={onOutro}>
          Importar outro arquivo
        </button>
      </div>
    </section>
  );
}
