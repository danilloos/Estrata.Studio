import Link from "next/link";
import { SITUACAO_LABEL, type ObraEscolha } from "@/lib/domain/obra/escolha";
import { CAMADA_ICONE, CAMADA_LABEL, type AcaoAbrir, type PontoMaterial } from "@/lib/domain/obra/pontos";
import { formatKm } from "@/lib/trecho/format";
import { subtituloObra } from "@/lib/domain/obra/rotulo";
import { ROTULO_PROVISORIA } from "@/lib/domain/obra/localizacao";
import { ROLE_LABEL } from "./EscolhaObraLista";
import { BalaoFixo } from "@/components/ui/BalaoFixo";
import { CartaoFuro } from "@/components/sondagem/CartaoFuro";
import { IconeObra } from "./IconeObra";
import { COR_CAMADA, COR_SITUACAO } from "./mapa_icones";

export interface BalaoObraProps {
  obra: ObraEscolha;
  fixada: boolean;
  entrando: string | null;
  onEntrar: (id: string) => void;
  onFechar: () => void;
}

/** Cartão da obra destacada ou fixada no mapa. */
export function BalaoObra({ obra, fixada, entrando, onEntrar, onFechar }: BalaoObraProps) {
  const tipo = [...new Set([obra.tipo_rotulo, obra.tipo_detalhe].filter(Boolean))].join(": ");
  return (
    <BalaoFixo rotulo="Obra selecionada" onFechar={onFechar}>
      <div className="flex items-start gap-2">
        <IconeObra chave={obra.tipo_chave} size={20} className="mt-0.5 shrink-0 text-forest-ink" />
        <div className="min-w-0">
          <div className="text-app-card font-bold text-forest-ink">{obra.nome}</div>
          {tipo && <div className="text-app-label text-forest-ink">{tipo}</div>}
          <div className="text-app-label text-lichen">
            {obra.codigo ? `${obra.codigo} · ` : ""}{obra.projeto_nome}
          </div>
        </div>
      </div>
      <div className="mt-1 text-app-label text-forest-ink">{subtituloObra(obra)}</div>
      <div className="mt-1 flex items-center gap-1.5 text-app-label text-lichen">
        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COR_SITUACAO[obra.situacao] }} aria-hidden="true" />
        {SITUACAO_LABEL[obra.situacao]} · {ROLE_LABEL[obra.role] ?? obra.role}
      </div>
      {obra.localizacao === "provisoria" && (
        <div className="mt-1 text-app-label font-medium text-saffron">{ROTULO_PROVISORIA}</div>
      )}
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn btn-fill btn-sm" disabled={entrando !== null} onClick={() => onEntrar(obra.id)}>
          Entrar nesta obra
        </button>
        {fixada && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onFechar}>Fechar</button>
        )}
      </div>
    </BalaoFixo>
  );
}

export interface BalaoPontoProps {
  ponto: PontoMaterial;
  acao: AcaoAbrir;
  fixado: boolean;
  onAbrir: (a: AcaoAbrir) => void;
  onFechar: () => void;
  onVerObras?: () => void;
}

/** Cartão do furo/jazida/pedreira/usina destacado ou fixado no mapa. */
export function BalaoPonto({ ponto, acao, fixado, onAbrir, onFechar, onVerObras }: BalaoPontoProps) {
  if (ponto.camada === "furos") {
    return (
      <BalaoFixo rotulo="Furo de sondagem" onFechar={onFechar}>
        <CartaoFuro id={ponto.id} fixado={fixado} onFechar={onFechar} previa={{ codigo: ponto.titulo }} />
      </BalaoFixo>
    );
  }
  const local = [ponto.rodovia, ponto.km !== null ? `km ${formatKm(ponto.km)}` : null].filter(Boolean).join(" · ");
  return (
    <BalaoFixo rotulo="Ponto selecionado" onFechar={onFechar}>
      <div className="flex items-start gap-2">
        <span className="inline-grid h-7 w-7 shrink-0 place-items-center rounded-full text-white" style={{ backgroundColor: COR_CAMADA[ponto.camada] }} aria-hidden="true">
          <IconeObra chave={CAMADA_ICONE[ponto.camada]} size={16} />
        </span>
        <div className="min-w-0">
          <div className="text-app-label text-lichen">{CAMADA_LABEL[ponto.camada]}</div>
          <div className="text-app-card font-bold text-forest-ink">{ponto.titulo}</div>
          {ponto.codigo && ponto.codigo !== ponto.titulo && <div className="text-app-label text-lichen">{ponto.codigo}</div>}
        </div>
      </div>
      {ponto.detalhe && <div className="mt-1 text-app-label text-forest-ink">{ponto.detalhe}</div>}
      {local && <div className="text-app-label text-lichen">{local}</div>}
      {acao.tipo === "sem_obra" && (
        <p className="mt-2 text-app-label text-forest-ink">Escolha uma obra para abrir este registro.</p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {acao.tipo === "link" && <Link href={acao.href} className="btn btn-fill btn-sm">{acao.rotulo ?? "Abrir"}</Link>}
        {acao.tipo === "entrar" && (
          <button type="button" className="btn btn-fill btn-sm" onClick={() => onAbrir(acao)}>Entrar na obra e abrir</button>
        )}
        {acao.tipo === "sem_obra" && onVerObras && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onVerObras}>Ver obras</button>
        )}
        {fixado && <button type="button" className="btn btn-outline btn-sm" onClick={onFechar}>Fechar</button>}
      </div>
    </BalaoFixo>
  );
}
