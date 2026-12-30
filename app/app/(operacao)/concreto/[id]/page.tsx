/**
 * Tela: uma moldagem de concreto. Dados da moldagem, os cilindros (código, idade, data prevista, ficha de rompimento ligada)
 * e as etiquetas. O QR da etiqueta abre esta página já no cilindro (âncora `#cilindro-N`).
 * O laboratório lê e liga ou desliga cilindros nas fichas que pode preencher; quem registra a moldagem é a obra.
 */

import { SetaIcon } from "@/components/icons/sinais";
import Link from "next/link";
import { notFound } from "next/navigation";
import { podeCancelarMoldagem, podeEscreverConcessao, podePreencherFicha } from "@/lib/auth";
import {
  fichasDosCilindros,
  fichasParaLigar,
  historicoDaMoldagem,
  lerMoldagem,
  nomesDasObras,
  rompimentosDasFichas,
  valoresGravadosDasFichas,
} from "@/lib/concreto/queries";
import { ancoraCilindro, codigoCilindro, rotuloFichaRompimento } from "@/lib/domain/concreto/moldagem";
import { divergenciasDoCilindro } from "@/lib/domain/concreto/divergencia";
import { AvisoDivergencia } from "@/components/concreto/AvisoDivergencia";
import { CancelarMoldagem } from "@/components/concreto/CancelarMoldagem";
import { CurvaResistencia } from "@/components/concreto/CurvaResistencia";
import { classeCimento } from "@/lib/domain/concreto/curva_resistencia";
import { CorrigirMoldagem } from "@/components/concreto/CorrigirMoldagem";
import { HistoricoMoldagem, MoldagemCancelada } from "@/components/concreto/HistoricoMoldagem";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { ImprimirIcon } from "@/components/icons/acao";
import { CilindroAcoes, type FichaLigavel } from "./CilindroAcoes";

export default async function MoldagemPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const moldagem = await lerMoldagem(id);
  if (!moldagem) notFound();

  const cilindros = moldagem.concreto_cilindro;
  const cancelada = moldagem.cancelada_em !== null;
  // Moldagem cancelada não corrige, não liga e não imprime etiqueta; o botão e a action usam as mesmas funções.
  const [podePreencher, podeCorrigir, podeCancelar] = await Promise.all([
    podePreencherFicha(moldagem.obra_id),
    podeEscreverConcessao(moldagem.projeto_id),
    podeCancelarMoldagem(moldagem.obra_id),
  ]);
  const podeLigar = podePreencher && !cancelada;
  const idsFichas = cilindros.flatMap((c) => (c.ficha_id ? [c.ficha_id] : []));
  const [nomes, fichas, gravados, historico, rompimentos] = await Promise.all([
    nomesDasObras([moldagem.obra_id]),
    fichasDosCilindros(idsFichas),
    valoresGravadosDasFichas(idsFichas),
    historicoDaMoldagem(moldagem.id),
    rompimentosDasFichas(idsFichas),
  ]);
  const cancelamento = historico.find((r) => r.tipo === "cancelamento");

  // Uma leitura por idade: cilindros de mesma idade aceitam as mesmas fichas.
  const ofertas = new Map<number, { fichas: FichaLigavel[]; erro: string | null }>();
  if (podeLigar) {
    for (const idade of new Set(cilindros.filter((c) => !c.ficha_id).map((c) => c.idade_prevista_dias))) {
      const r = await fichasParaLigar(moldagem.obra_id, { moldagem_id: moldagem.id, idade_prevista_dias: idade });
      ofertas.set(idade, r.ok ? { fichas: r.fichas, erro: null } : { fichas: [], erro: r.error });
    }
  }

  const dados: [string, string][] = [
    ["Peça concretada", moldagem.peca_concretada],
    ["Obra", nomes[moldagem.obra_id] ?? "—"],
    ["Data da moldagem", `${formatDate(moldagem.data_moldagem) ?? "—"}${moldagem.hora_moldagem ? ` às ${moldagem.hora_moldagem.slice(0, 5)}` : ""}`],
    ["fck", `${formatDecimal(Number(moldagem.fck_mpa))} MPa`],
    ["Nota fiscal ou caminhão", moldagem.nota_fiscal ?? "—"],
    ["Observação", moldagem.observacao ?? "—"],
  ];

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <Link href="/fichas?categoria=concreto" className="inline-flex items-center gap-1.5 min-h-[48px] text-app-body text-forest-ink underline">
        <SetaIcon para="esquerda" aria-hidden /> Voltar às moldagens
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink font-mono" data-testid="moldagem-codigo">
            {moldagem.codigo}
          </h1>
        </div>
        {!cancelada && (
          <div className="flex flex-wrap items-center gap-2">
            {podeCorrigir && (
              <CorrigirMoldagem
                moldagem={{
                  id: moldagem.id,
                  peca: moldagem.peca_concretada,
                  dataMoldagem: moldagem.data_moldagem,
                  horaMoldagem: moldagem.hora_moldagem?.slice(0, 5) ?? "",
                  fckMpa: String(Number(moldagem.fck_mpa)),
                  notaFiscal: moldagem.nota_fiscal ?? "",
                  observacao: moldagem.observacao ?? "",
                }}
                cilindros={cilindros.map((c) => ({
                  numero: c.numero,
                  codigo: codigoCilindro(moldagem.codigo, c.numero),
                  idade: c.idade_prevista_dias,
                }))}
              />
            )}
            {podeCancelar && <CancelarMoldagem moldagemId={moldagem.id} codigo={moldagem.codigo} />}
            <Link
              href={`/etiquetas/concreto?moldagem=${moldagem.id}`}
              className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
              data-testid="imprimir-etiquetas"
            >
              <ImprimirIcon aria-hidden /> Imprimir etiquetas
            </Link>
          </div>
        )}
      </header>

      {cancelada && moldagem.cancelada_em && (
        <MoldagemCancelada
          motivo={cancelamento?.motivo ?? "Motivo não registrado."}
          por={cancelamento?.feito_por ?? null}
          em={moldagem.cancelada_em}
        />
      )}

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 bg-paper rounded-md border border-subtle p-4">
        {dados.map(([rotulo, valor]) => (
          <div key={rotulo} className="min-w-0">
            <dt className="text-label-sm font-semibold text-lichen">{rotulo}</dt>
            <dd className="text-app-body text-forest-ink break-words">{valor}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="titulo-cilindros" className="space-y-3">
        <h2 id="titulo-cilindros" className="font-display text-app-card text-forest-ink">
          Cilindros ({cilindros.length})
        </h2>
        <ul className="space-y-3" data-testid="cilindros-tabela">
          {cilindros.map((c) => {
            const ficha = c.ficha_id ? fichas[c.ficha_id] : undefined;
            const oferta = ofertas.get(c.idade_prevista_dias);
            const codigo = codigoCilindro(moldagem.codigo, c.numero);
            return (
              <li
                key={c.id}
                id={ancoraCilindro(c.numero)}
                data-testid="cilindro-linha"
                className="scroll-mt-20 target:ring-2 target:ring-accent-500 bg-paper rounded-md border border-subtle p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-forest-ink" data-testid="cilindro-codigo">
                      {codigo}
                    </p>
                    <p className="text-app-body text-lichen">
                      Rompimento aos {c.idade_prevista_dias} dias, previsto para {formatDate(c.data_prevista_rompimento) ?? "—"}
                    </p>
                  </div>
                  {!cancelada && (
                    <Link
                      href={`/etiquetas/concreto?moldagem=${moldagem.id}&cilindro=${c.id}`}
                      className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
                      aria-label={`Imprimir a etiqueta do cilindro ${codigo}`}
                    >
                      <ImprimirIcon aria-hidden /> Etiqueta
                    </Link>
                  )}
                </div>
                {c.ficha_id && gravados[c.ficha_id] && (
                  <AvisoDivergencia
                    divergencias={divergenciasDoCilindro(
                      { numero: c.numero, data_moldagem: moldagem.data_moldagem, fck_mpa: moldagem.fck_mpa, idade_prevista_dias: c.idade_prevista_dias },
                      gravados[c.ficha_id],
                      historico
                    )}
                  />
                )}
                <CilindroAcoes
                  cilindro={{ id: c.id, codigo }}
                  ligacao={
                    c.ficha_id && c.ficha_posicao
                      ? {
                          fichaId: c.ficha_id,
                          rotulo: ficha?.rotulo ?? rotuloFichaRompimento(ficha?.feCode ?? ""),
                          feCode: ficha?.feCode ?? "",
                          posicao: c.ficha_posicao,
                        }
                      : null
                  }
                  fichasLivres={oferta?.fichas ?? []}
                  erroFichas={oferta?.erro ?? null}
                  podeLigar={podeLigar}
                />
              </li>
            );
          })}
        </ul>
      </section>

      <CurvaResistencia
        fck={Number(moldagem.fck_mpa)}
        cimento={classeCimento(rompimentos.find((r) => r.cimento)?.cimento)}
        rompimentos={rompimentos}
      />

      <HistoricoMoldagem registros={historico} />
    </div>
  );
}
