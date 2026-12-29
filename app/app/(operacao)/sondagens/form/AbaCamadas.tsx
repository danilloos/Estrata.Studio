"use client";

import { Fragment } from "react";
import { CONSISTENCIAS as CONSISTENCIAS_NBR, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import {
  ESTADO_OUTRO,
  ESTADO_SEM_ALTERACAO,
  ESTADOS_VISUAIS,
  estadosDaCamada,
  FUNCAO_PAVIMENTO_ROTULO,
  FUNCOES_PAVIMENTO,
  MATERIAIS_PAVIMENTO,
  MATERIAL_OUTRO,
  type TipoCamada,
} from "@/lib/domain/sondagem/janela_pavimento";
import type { SondagemUnidadeRow } from "@/lib/sondagem/schema";
import { alternar, BotaoLinha, BotaoRemover, ErrosDeLinhas, Marca, cabecalhoCls, celulaCls, type Opcao } from "./campos";
import { comEstadosValidos, temPavimento, novaCamada, type CamadaLinha } from "./estado";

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
const FUNCOES: Opcao[] = FUNCOES_PAVIMENTO.map((valor) => ({ valor, rotulo: FUNCAO_PAVIMENTO_ROTULO[valor] }));
const MATERIAIS: Opcao[] = MATERIAIS_PAVIMENTO.map(({ codigo, rotulo }) => ({ valor: codigo, rotulo }));
const TIPO_ROTULO: Record<TipoCamada, string> = { asfaltica: "Asfáltica", granular: "Granular", cimentada: "Cimentada", solo: "Solo" };
const TIPOS_OUTRO: Opcao[] = Object.entries(TIPO_ROTULO).map(([valor, rotulo]) => ({ valor, rotulo }));

const ROTULOS: Record<string, string> = {
  prof_de_m: "De", prof_ate_m: "Até", descricao: "Descrição", cor: "Cor",
  consistencia_compacidade: "Consistência", origem: "Origem", funcao_pavimento: "Função",
  material_pavimento: "Material", material_pavimento_cod: "Material", tipo_camada_outro: "Tipo do material",
  estados_pavimento: "Estado", estado_outro_texto: "Estado", estados_visuais: "Estado", unidade_id: "Unidade", amostra_codigo: "Amostra",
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
  const atualizar = (i: number, patch: Partial<CamadaLinha>) => {
    // Outra função ou outro material muda os estados que valem para a camada.
    const revisa = "funcao_pavimento" in patch || "material_pavimento_cod" in patch || "tipo_camada_outro" in patch;
    onLinhas(linhas.map((l, j) => (j !== i ? l : revisa ? comEstadosValidos({ ...l, ...patch }) : { ...l, ...patch })));
  };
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

  // Registro antigo sem código: a opção vazia mostra o texto gravado, até alguém escolher na lista.
  const material = (i: number) => {
    const l = linhas[i];
    const outro = l.material_pavimento_cod === MATERIAL_OUTRO;
    return (
      <div className="space-y-1">
        <Select
          aria-label={`Camada ${i + 1}: material`}
          aria-invalid={temErro(i, "material_pavimento_cod") || undefined}
          value={l.material_pavimento_cod}
          onChange={(e) => atualizar(i, { material_pavimento_cod: e.target.value, ...(e.target.value === MATERIAL_OUTRO ? {} : { tipo_camada_outro: "" }) })}
          opcoes={MATERIAIS}
          vazio={!l.material_pavimento_cod && l.material_pavimento ? `${l.material_pavimento} (fora da lista)` : undefined}
          className={celulaCls(temErro(i, "material_pavimento_cod"))}
        />
        {outro && texto(i, "material_pavimento", "qual material")}
        {outro && select(i, "tipo_camada_outro", "tipo do material", TIPOS_OUTRO, "Tipo do material")}
      </div>
    );
  };

  const estados = (i: number) => {
    const l = linhas[i];
    const marcar = (codigo: string, v: boolean) => atualizar(i, comEstadosValidos({ ...l, estados_pavimento: alternar(l.estados_pavimento, codigo, v, ESTADO_SEM_ALTERACAO) }));
    const opcoes = [...estadosDaCamada(l.funcao_pavimento, l.material_pavimento_cod, l.tipo_camada_outro), { codigo: ESTADO_OUTRO, rotulo: "Outro" }];
    return (
      <fieldset className="sticky left-0 w-[calc(100cqw-1rem)] pb-3">
        <legend className="text-label-sm font-semibold text-lichen">Camada {i + 1}: estado</legend>
        <div className="flex flex-wrap items-center gap-x-5">
          {opcoes.map(({ codigo, rotulo }) => {
            const marcado = l.estados_pavimento.includes(codigo);
            return (
              <div key={codigo} className="flex flex-wrap items-center gap-x-3">
                <Marca marcado={marcado} onChange={(v) => marcar(codigo, v)}>
                  {rotulo}
                </Marca>
                {marcado && ESTADOS_VISUAIS.includes(codigo) && (
                  <Marca
                    aria-label={`${rotulo}: visual, a confirmar`}
                    marcado={l.estados_visuais.includes(codigo)}
                    onChange={(v) => atualizar(i, { estados_visuais: v ? [...l.estados_visuais, codigo] : l.estados_visuais.filter((c) => c !== codigo) })}
                  >
                    <span className="text-lichen">visual, a confirmar</span>
                  </Marca>
                )}
                {marcado && codigo === ESTADO_OUTRO && <div className="w-56">{texto(i, "estado_outro_texto", "qual estado")}</div>}
              </div>
            );
          })}
        </div>
      </fieldset>
    );
  };

  return (
    <div>
      <p className="text-app-label text-lichen mb-3 max-w-2xl">
        Do topo ao fundo, sem lacuna até a profundidade final. Unidade em branco = não classificada: a camada
        não se correlaciona no perfil longitudinal.
      </p>
      {comPavimento && (
        <p className="text-app-label text-lichen mb-3 max-w-2xl">
          Os estados mudam com a função e o material. A lista é uma proposta tirada de publicações técnicas, não é uma lista de norma. Marque
          &quot;visual, a confirmar&quot; quando o estado foi visto só a olho e ainda depende de ensaio.
        </p>
      )}
      {unidades.length === 0 && (
        <p className="text-app-label text-status-warn-text bg-status-warn-bg rounded-input px-3 py-2 mb-3 max-w-2xl">
          Esta concessão ainda não tem unidades geotécnicas. O catálogo-padrão de unidades geotécnicas é criado
          quando a primeira sondagem for salva; depois disso o seletor de unidade passa a listá-lo.
        </p>
      )}
      {linhas.length > 0 && (
        <div className="overflow-x-auto [container-type:inline-size]">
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
                <Fragment key={l.chave}>
                  <tr>
                    <td className="w-20">{texto(i, "prof_de_m", "de (m)", true)}</td>
                    <td className="w-20">{texto(i, "prof_ate_m", "até (m)", true)}</td>
                    <td className="min-w-[200px]">{texto(i, "descricao", "descrição")}</td>
                    <td className="w-24">{texto(i, "cor", "cor")}</td>
                    <td className="w-36">{select(i, "consistencia_compacidade", "consistência", CONSISTENCIAS)}</td>
                    <td className="w-32">{select(i, "origem", "origem", ORIGENS)}</td>
                    {comPavimento && <td className="min-w-[132px]">{select(i, "funcao_pavimento", "função no pavimento", FUNCOES)}</td>}
                    {comPavimento && <td className="min-w-[180px]">{material(i)}</td>}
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
                  {comPavimento && (
                    <tr>
                      <td colSpan={12}>{estados(i)}</td>
                    </tr>
                  )}
                </Fragment>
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
