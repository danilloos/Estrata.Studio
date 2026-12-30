"use client";

import { useState } from "react";

import { setActiveObraIdAction } from "@/lib/obra/actions";
import { entrarNaObraDoForm } from "@/lib/obra/entrar_form";
import { ROTULO_PROVISORIA } from "@/lib/domain/obra/localizacao";

/**
 * T-281 G — acessos na home.
 * - `AcessosDaObra`: na home da obra principal, lista os acessos dela; "Abrir" troca a obra ativa
 *   para o acesso (mesma action do seletor da topbar) e volta para `/home`. Os dados do acesso
 *   ficam no acesso e se alcançam por aqui; somar acessos nos indicadores da principal não faz
 *   parte desta entrega.
 * - `AvisoAcesso`: na home de um acesso, avisa a obra principal e oferece o retorno.
 */

const BOTAO =
  "min-h-[44px] shrink-0 rounded-pill border border-data bg-paper px-4 text-app-body font-semibold text-forest-ink " +
  "transition-colors hover:bg-parchment disabled:opacity-60";

function useTrocarObra() {
  const [pendente, setPendente] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function trocar(obraId: string) {
    setPendente(obraId);
    setErro(null);
    try {
      // Sucesso redireciona (NEXT_REDIRECT); só a falha volta como resultado.
      const r = await setActiveObraIdAction(obraId, "/home");
      if (r && !r.ok) {
        setErro(r.error);
        setPendente(null);
      }
    } catch {
      // NEXT_REDIRECT do redirect() server-side: a navegação já ocorre.
    }
  }
  return { pendente, erro, trocar };
}

/**
 * Botão de trocar de obra como formulário nativo: o toque antes de a parte interativa carregar troca a obra mesmo
 * assim (o navegador envia sozinho, para `entrarNaObraDoForm`). Depois de carregar, o `onSubmit` cancela o envio e
 * segue o caminho da tela (mensagem de erro, botões em espera).
 */
function FormTrocar({ obraId, onTrocar, className, desabilitado, ariaLabel, children }: {
  obraId: string;
  onTrocar: (id: string) => void;
  className: string;
  desabilitado: boolean;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <form action={entrarNaObraDoForm} onSubmit={(e) => { e.preventDefault(); onTrocar(obraId); }} className="shrink-0">
      <input type="hidden" name="obraId" value={obraId} />
      <input type="hidden" name="destino" value="/home" />
      <button type="submit" className={className} disabled={desabilitado} aria-label={ariaLabel}>
        {children}
      </button>
    </form>
  );
}

/** T-282 (DECISÃO-134): texto da segunda linha dos avisos de acesso com localização provisória. */
const TEXTO_PROVISORIA = `${ROTULO_PROVISORIA}: pode mudar depois do estudo de tráfego.`;

export interface AcessosDaObraProps {
  acessos: { id: string; nome: string; km: string | null; provisoria?: boolean }[];
  /** Título do bloco; padrão "Acessos desta obra". */
  titulo?: string;
}

export function AcessosDaObra({ acessos, titulo = "Acessos desta obra" }: AcessosDaObraProps) {
  const { pendente, erro, trocar } = useTrocarObra();
  if (acessos.length === 0) return null;
  return (
    <section
      data-acessos-da-obra
      aria-labelledby="acessos-da-obra-titulo"
      className="rounded-card bg-paper p-4 elev-lattice"
    >
      <h2 id="acessos-da-obra-titulo" className="font-bold text-[15px] text-forest-ink mb-2">
        {titulo}
      </h2>
      <ul className="divide-y divide-subtle">
        {acessos.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block wrap-break-word text-app-body text-forest-ink">{a.nome}</span>
              {a.km && <span className="block truncate font-mono text-app-label text-lichen">{a.km}</span>}
              {a.provisoria && (
                <span className="mt-0.5 block text-app-label font-semibold text-status-draft-text">
                  <span aria-hidden className="amostra amostra-estudado mr-1.5 align-[-1px]" />
                  {ROTULO_PROVISORIA}
                </span>
              )}
            </span>
            <FormTrocar obraId={a.id} onTrocar={(id) => void trocar(id)} className={BOTAO} desabilitado={pendente !== null} ariaLabel={`Abrir ${a.nome}`}>
              Abrir
            </FormTrocar>
          </li>
        ))}
      </ul>
      {erro && (
        <p role="alert" className="mt-2 text-app-label text-status-block-text">
          {erro}
        </p>
      )}
    </section>
  );
}

export interface AvisoAcessoProps {
  principal: { id: string; nome: string };
  /** Localização do acesso ainda provisória: segunda linha de aviso. */
  provisoria?: boolean;
}

/** T-282: acesso do pacote do trecho (sem obra principal): os lançamentos ficam em cada acesso. */
export function AvisoPacote({ rotulo, provisoria }: { rotulo: string; provisoria?: boolean }) {
  return (
    <aside
      data-aviso-pacote
      className="rounded-card bg-section-overview px-4 py-3 text-forest-ink"
    >
      <p className="text-app-body">Este acesso faz parte dos {rotulo}. Os lançamentos ficam em cada acesso.</p>
      {provisoria && <p className="mt-1 text-app-label text-lichen">{TEXTO_PROVISORIA}</p>}
    </aside>
  );
}

export function AvisoAcesso({ principal, provisoria }: AvisoAcessoProps) {
  const { pendente, erro, trocar } = useTrocarObra();
  return (
    <aside
      data-aviso-acesso
      className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-section-overview px-4 py-3 text-forest-ink"
    >
      <div>
        <p className="text-app-body">Este acesso faz parte da obra {principal.nome}.</p>
        {provisoria && <p className="mt-1 text-app-label text-lichen">{TEXTO_PROVISORIA}</p>}
      </div>
      <FormTrocar obraId={principal.id} onTrocar={(id) => void trocar(id)} className={BOTAO} desabilitado={pendente !== null}>
        Voltar para a obra principal
      </FormTrocar>
      {erro && (
        <p role="alert" className="w-full text-app-label text-status-block-text">
          {erro}
        </p>
      )}
    </aside>
  );
}
