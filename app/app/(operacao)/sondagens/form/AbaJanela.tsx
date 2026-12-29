"use client";

import { CorteJanela } from "@/components/sondagem/CorteJanela";
import { lerNumero } from "@/lib/domain/malha/numeros";
import { DEFEITOS_SUPERFICIE, rotuloEstados, SEM_DEFEITO, type GrupoDefeito } from "@/lib/domain/sondagem/janela_pavimento";
import { alternar, Campo, Marca } from "./campos";
import type { CamadaLinha, DadosJanela } from "./estado";

/** Janela de pavimento: tamanho da abertura, defeitos da superfície e o corte em caixa com as camadas já digitadas. */

const GRUPOS: { grupo: GrupoDefeito; titulo: string }[] = [
  { grupo: "fendas", titulo: "Fendas" },
  { grupo: "outros", titulo: "Outros defeitos" },
];

export interface AbaJanelaProps {
  codigo: string;
  janela: DadosJanela;
  onJanela: (j: Partial<DadosJanela>) => void;
  camadas: CamadaLinha[];
  erro: (campo: string) => string | undefined;
}

export function AbaJanela({ codigo, janela, onJanela, camadas, erro }: AbaJanelaProps) {
  const defeitos = janela.janela_defeitos;
  const marcar = (c: string, v: boolean) => onJanela({ janela_defeitos: alternar(defeitos, c, v, SEM_DEFEITO) });
  const erroDefeitos = erro("janela_defeitos");
  return (
    <div className="space-y-5">
      <p className="text-app-label text-lichen max-w-2xl">
        Pode salvar em rascunho sem estes campos. Para conferir a janela, informe o tamanho e os defeitos, ou marque &quot;Sem defeito&quot;, e anexe uma
        foto.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Campo
          id="sond-janela-comprimento"
          rotulo="Comprimento (cm)"
          valor={janela.janela_comprimento_cm}
          onChange={(v) => onJanela({ janela_comprimento_cm: v })}
          numerico
          erro={erro("janela_comprimento_cm")}
        />
        <Campo
          id="sond-janela-largura"
          rotulo="Largura (cm)"
          valor={janela.janela_largura_cm}
          onChange={(v) => onJanela({ janela_largura_cm: v })}
          numerico
          erro={erro("janela_largura_cm")}
        />
      </div>

      <div className="space-y-4 pt-4 border-t border-subtle">
        <h3 className="text-app-card font-medium text-forest-ink">Defeitos da superfície</h3>
        <Marca marcado={defeitos.includes(SEM_DEFEITO)} onChange={(v) => marcar(SEM_DEFEITO, v)}>
          Sem defeito
        </Marca>
        {erroDefeitos && (
          <p role="alert" className="text-app-label text-status-block-text">
            {erroDefeitos}
          </p>
        )}
        {GRUPOS.map(({ grupo, titulo }) => (
          <fieldset key={grupo}>
            <legend className="text-label-sm font-semibold text-lichen">{titulo}</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
              {DEFEITOS_SUPERFICIE.filter((d) => d.grupo === grupo).map((d) => (
                <Marca key={d.codigo} marcado={defeitos.includes(d.codigo)} onChange={(v) => marcar(d.codigo, v)}>
                  <span>
                    <span className="font-mono font-semibold">{d.codigo}</span> {d.nome}
                  </span>
                </Marca>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="space-y-2 pt-4 border-t border-subtle">
        <h3 className="text-app-card font-medium text-forest-ink">Corte da janela</h3>
        <CorteJanela
          codigo={codigo || "janela sem código"}
          rascunho
          camadas={camadas.map((c) => ({
            funcao: c.funcao_pavimento || null,
            materialCod: c.material_pavimento_cod || null,
            materialTexto: c.material_pavimento || null,
            de: lerNumero(c.prof_de_m),
            ate: lerNumero(c.prof_ate_m),
            estados: rotuloEstados({ estados: c.estados_pavimento, outroTexto: c.estado_outro_texto, visuais: c.estados_visuais }, false),
          }))}
        />
      </div>
    </div>
  );
}
