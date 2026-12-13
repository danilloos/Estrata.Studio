"use client";

import { CONSISTENCIAS as CONSISTENCIAS_NBR, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import type { SondagemUnidadeRow } from "@/lib/sondagem/schema";
import { BotaoLinha, BotaoRemover, ErrosDeLinhas, cabecalhoCls, celulaCls, type Opcao } from "./campos";
import { temPavimento, novaCamada, type CamadaLinha } from "./estado";

/** §Sondagens §3.2 — camadas do furo (AGS4 GEOL), gravadas por substituição integral. */

const CONSISTENCIAS: Opcao[] = CONSISTENCIAS_NBR.map(({ valor, rotulo }) => ({ valor, rotulo }));
const ORIGENS: Opcao[] = [
  { valor: "aterro", rotulo: "Aterro" },
  { valor: "transportado", rotulo: "Transportado" },
  { valor: "residual", rotulo: "Residual" },
  { valor: "saprolito", rotulo: "Saprolito" },
  { valor: "rocha_alterada", rotulo: "Rocha alterada" },
  { valor: "rocha_sa", rotulo: "Rocha sã" },
  { valor: "pavimento", rotulo: "Pavimento" },
];
const FUNCOES: Opcao[] = [
  { valor: "revestimento", rotulo: "Revestimento" },
  { valor: "base", rotulo: "Base" },
  { valor: "sub_base", rotulo: "Sub-base" },
  { valor: "reforco", rotulo: "Reforço" },
  { valor: "subleito", rotulo: "Subleito" },
];

const ROTULOS: Record<string, string> = {
  prof_de_m: "De", prof_ate_m: "Até", descricao: "Descrição", cor: "Cor",
  consistencia_compacidade: "Consistência", origem: "Origem", funcao_pavimento: "Função",
  material_pavimento: "Material", unidade_id: "Unidade", amostra_codigo: "Amostra",
};

function Select({ opcoes, vazio = "—", ...props }: { opcoes: Opcao[]; vazio?: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props}>
      <option value="">{vazio}</option>
      {opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.rotulo}
        </option>
      ))}
    </select>
  );
}

export interface AbaCamadasProps {
  tipo: TipoSondagem;
  linhas: CamadaLinha[];
  onLinhas: (l: CamadaLinha[]) => void;
  unidades: SondagemUnidadeRow[];
  erros: Record<string, string>;
  /** Admin do tenant: mostra o atalho para o catálogo de unidades (padrão: não). */
  podeGerenciarUnidades?: boolean;
}

export function AbaCamadas({ tipo, linhas, onLinhas, unidades, erros, podeGerenciarUnidades = false }: AbaCamadasProps) {
  const comPavimento = temPavimento(tipo);
  const opcoesUnidade = unidades.map((u) => ({ valor: u.id, rotulo: u.nome }));
  const atualizar = (i: number, patch: Partial<CamadaLinha>) =>
    onLinhas(linhas.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const temErro = (i: number, campo: string) => Boolean(erros[`camadas.${i}.${campo}`]);
  const texto = (i: number, campo: keyof CamadaLinha, rotulo: string, numerico = false) => (
    <input
      aria-label={`Camada ${i + 1}: ${rotulo}`}
      aria-invalid={temErro(i, campo) || undefined}
      value={linhas[i][campo] as string}
      inputMode={numerico ? "decimal" : undefined}
      onChange={(e) => atualizar(i, { [campo]: e.target.value })}
      className={celulaCls(temErro(i, campo), numerico)}
    />
  );
  const select = (i: number, campo: keyof CamadaLinha, rotulo: string, opcoes: Opcao[], vazio?: string) => (
    <Select
      aria-label={`Camada ${i + 1}: ${rotulo}`}
      aria-invalid={temErro(i, campo) || undefined}
      value={linhas[i][campo] as string}
      onChange={(e) => atualizar(i, { [campo]: e.target.value })}
      opcoes={opcoes}
      vazio={vazio}
      className={celulaCls(temErro(i, campo))}
    />
  );

  return (
    <div>
      <p className="text-app-label text-lichen mb-3 max-w-2xl">
        Do topo ao fundo, sem lacuna até a profundidade final. Unidade em branco = não classificada: a camada
        não se correlaciona no perfil longitudinal.
      </p>
      {unidades.length === 0 && (
        <p className="text-app-label text-status-warn-text bg-status-warn-bg rounded-input px-3 py-2 mb-3 max-w-2xl">
          Esta concessão ainda não tem unidades geotécnicas. O catálogo-padrão de unidades geotécnicas é criado
          quando a primeira sondagem for salva; depois disso o seletor de unidade passa a listá-lo.
        </p>
      )}
      {linhas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-separate border-spacing-x-1 border-spacing-y-1">
            <thead>
              <tr>
                <th scope="col" className={cabecalhoCls("right")}>De (m)</th>
                <th scope="col" className={cabecalhoCls("right")}>Até (m)</th>
                <th scope="col" className={cabecalhoCls()}>Descrição</th>
                <th scope="col" className={cabecalhoCls()}>Cor</th>
                <th scope="col" className={cabecalhoCls()}>Consistência</th>
                <th scope="col" className={cabecalhoCls()}>Origem</th>
                {comPavimento && <th scope="col" className={cabecalhoCls()}>Função</th>}
                {comPavimento && <th scope="col" className={cabecalhoCls()}>Material</th>}
                <th scope="col" className={cabecalhoCls()}>
                  Unidade
                  {podeGerenciarUnidades && (
                    <a
                      href="/admin/sondagens/unidades"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-2 font-normal text-saffron underline"
                    >
                      Gerenciar unidades
                    </a>
                  )}
                </th>
                <th scope="col" className={cabecalhoCls()}>Lente</th>
                <th scope="col" className={cabecalhoCls()}>Amostra</th>
                <th scope="col"><span className="sr-only">Remover</span></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.chave}>
                  <td className="w-20">{texto(i, "prof_de_m", "de (m)", true)}</td>
                  <td className="w-20">{texto(i, "prof_ate_m", "até (m)", true)}</td>
                  <td className="min-w-[200px]">{texto(i, "descricao", "descrição")}</td>
                  <td className="w-24">{texto(i, "cor", "cor")}</td>
                  <td className="w-36">{select(i, "consistencia_compacidade", "consistência", CONSISTENCIAS)}</td>
                  <td className="w-32">{select(i, "origem", "origem", ORIGENS)}</td>
                  {comPavimento && <td className="w-32">{select(i, "funcao_pavimento", "função no pavimento", FUNCOES)}</td>}
                  {comPavimento && <td className="w-24">{texto(i, "material_pavimento", "material")}</td>}
                  <td className="w-40">{select(i, "unidade_id", "unidade geotécnica", opcoesUnidade, "Não classificada")}</td>
                  <td className="w-14 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Camada ${i + 1}: lente`}
                      checked={l.lente}
                      onChange={(e) => atualizar(i, { lente: e.target.checked })}
                      className="h-5 w-5 accent-forest-ink"
                    />
                  </td>
                  <td className="w-24">{texto(i, "amostra_codigo", "amostra")}</td>
                  <td>
                    <BotaoRemover rotulo={`Remover camada ${i + 1}`} onClick={() => onLinhas(linhas.filter((_, j) => j !== i))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrosDeLinhas erros={erros} prefixo="camadas" rotulos={ROTULOS} />
      <BotaoLinha rotulo="+ camada" onClick={() => onLinhas([...linhas, novaCamada(linhas)])} />
    </div>
  );
}
