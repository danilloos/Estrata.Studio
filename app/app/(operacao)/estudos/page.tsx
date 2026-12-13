/**
 * Tela — Hub de Estudos (T-71; CBUQ upgrade T-98 item 5).
 *
 * "Ambiente de Estudo": onde se criam as simulações/alternativas que a
 * obra depois referencia. Reúne os 3 domínios: CBUQ (projeto de dosagem
 * com CRUD próprio desde T-98 item 5), Solo e Concreto.
 */

import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listDosagens } from "@/lib/projeto_dosagem/queries";
import { listLigantesCatalogo, listMateriaisPetreos } from "@/lib/insumo/queries";
import { listJazidasForSelect } from "@/lib/jazida/queries";
import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { DosagemCadastroNaUrl } from "./DosagemCadastroNaUrl";
import { EstudoSoloFormPanel } from "./solo/EstudoSoloFormPanel";
import { EstudoConcretoFormPanel } from "./concreto/EstudoConcretoFormPanel";
import { listEstudosSolo } from "@/lib/estudo_solo/queries";
import { listEstudosConcreto } from "@/lib/estudo_concreto/queries";

export default async function EstudosPage() {
  await requireUser();

  const [dosagens, solos, concretos, ligantes, materiaisPetreos, jazidas] = await Promise.all([
    listDosagens(),
    listEstudosSolo(),
    listEstudosConcreto(),
    listLigantesCatalogo(),
    listMateriaisPetreos(),
    listJazidasForSelect(),
  ]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-6" data-testid="estudos-page">
      <header>
        <h1 className="font-sans font-bold text-forest-ink text-2xl">Estudos</h1>
        <p className="text-app-body text-lichen mt-1">
          Ambiente de estudo — projetos de dosagem, caracterização de solo e
          traços de concreto que a obra referencia ao registrar ensaios de campo.
        </p>
      </header>

      <section className="bg-paper border border-subtle rounded-lg p-5" data-testid="estudos-cbuq">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-sans font-bold text-forest-ink text-lg">CBUQ — Projetos de dosagem</h2>
          <div className="flex items-center gap-3">
            <span className="text-app-label text-lichen">{dosagens.length} cadastrado(s)</span>
            {/* T-165 f3: ?novo=dosagem — cada seção de /estudos tem a sua chave. */}
            <DosagemCadastroNaUrl
              ligantes={ligantes}
              materiaisPetreos={materiaisPetreos}
              origens={jazidas}
            />
          </div>
        </div>
        {dosagens.length === 0 ? (
          <p className="text-app-label text-lichen">Nenhum projeto de dosagem nesta concessão.</p>
        ) : (
          <ul className="divide-y divide-subtle">
            {dosagens.map((d) => (
              <li key={d.id} className="py-2 flex items-baseline justify-between gap-4">
                <Link href={`/estudos/dosagem/${d.id}`}
                  className="text-forest-ink hover:underline font-semibold text-app-body"
                  data-testid={`dosagem-link-${d.id}`}>
                  {d.numero} {d.tipo_ligante ? `· ${d.tipo_ligante}` : ""}
                </Link>
                <span className="text-app-label text-lichen">
                  ligante {d.teor_ligante_alvo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}%
                  {d.teor_rap_alvo > 0
                    ? ` · RAP ${d.teor_rap_alvo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}%`
                    : ""}
                  {!d.ativo ? " · inativa" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-paper border border-subtle rounded-lg p-5" data-testid="estudos-solo">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-sans font-bold text-forest-ink text-lg">Solo — Jazidas, pedreiras e empréstimos</h2>
          <CadastroFlutuante title="Novo estudo de solo" ctaLabel="+ Novo estudo" chave="solo" testId="estudo-solo-cadastro">
            <EstudoSoloFormPanel jazidas={jazidas} />
          </CadastroFlutuante>
        </div>
        {solos.length === 0 ? (
          <p className="text-app-label text-lichen">Nenhum estudo de solo cadastrado.</p>
        ) : (
          <ul className="divide-y divide-subtle">
            {solos.map((s) => (
              <li key={s.id} className="py-2">
                <Link href={`/estudos/solo/${s.id}`} className="text-forest-ink hover:underline font-semibold text-app-body">
                  {s.numero} · {s.nome_fonte}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-paper border border-subtle rounded-lg p-5" data-testid="estudos-concreto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-sans font-bold text-forest-ink text-lg">Concreto — Traços</h2>
          <CadastroFlutuante title="Novo traço de concreto" ctaLabel="+ Novo estudo" chave="concreto" testId="estudo-concreto-cadastro">
            <EstudoConcretoFormPanel />
          </CadastroFlutuante>
        </div>
        {concretos.length === 0 ? (
          <p className="text-app-label text-lichen">Nenhum traço de concreto cadastrado.</p>
        ) : (
          <ul className="divide-y divide-subtle">
            {concretos.map((c) => (
              <li key={c.id} className="py-2">
                <Link href={`/estudos/concreto/${c.id}`} className="text-forest-ink hover:underline font-semibold text-app-body">
                  {c.numero} {c.tipo_concreto ? `· ${c.tipo_concreto}` : ""}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
