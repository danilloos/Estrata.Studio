/**
 * Tela: uma moldagem de concreto. Dados da moldagem, os cilindros (código, idade, data prevista, ficha de rompimento ligada)
 * e as etiquetas. O QR da etiqueta abre esta página já no cilindro (âncora `#cilindro-N`).
 * O laboratório lê e liga ou desliga cilindros nas fichas que pode preencher; quem registra a moldagem é a obra.
 */

import { SetaIcon } from "@/components/icons/sinais";
import Link from "next/link";
import { notFound } from "next/navigation";
import { podePreencherFicha } from "@/lib/auth";
import { fichasDosCilindros, fichasParaLigar, lerMoldagem, nomesDasObras } from "@/lib/concreto/queries";
import { ancoraCilindro, codigoCilindro, rotuloFichaRompimento } from "@/lib/domain/concreto/moldagem";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { ImprimirIcon } from "@/components/icons/acao";
import { CilindroAcoes, type FichaLigavel } from "./CilindroAcoes";

export default async function MoldagemPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const moldagem = await lerMoldagem(id);
  if (!moldagem) notFound();

  const cilindros = moldagem.concreto_cilindro;
  const podeLigar = await podePreencherFicha(moldagem.obra_id);
  const [nomes, fichas] = await Promise.all([
    nomesDasObras([moldagem.obra_id]),
    fichasDosCilindros(cilindros.flatMap((c) => (c.ficha_id ? [c.ficha_id] : []))),
  ]);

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
        <Link
          href={`/etiquetas/concreto?moldagem=${moldagem.id}`}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
          data-testid="imprimir-etiquetas"
        >
          <ImprimirIcon aria-hidden /> Imprimir etiquetas
        </Link>
      </header>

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
                  <Link
                    href={`/etiquetas/concreto?moldagem=${moldagem.id}&cilindro=${c.id}`}
                    className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
                    aria-label={`Imprimir a etiqueta do cilindro ${codigo}`}
                  >
                    <ImprimirIcon aria-hidden /> Etiqueta
                  </Link>
                </div>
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
    </div>
  );
}
