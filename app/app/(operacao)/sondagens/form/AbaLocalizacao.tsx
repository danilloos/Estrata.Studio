"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { COTA_ORIGEM_ROTULO } from "@/lib/sondagem/status";
import { COTA_ORIGENS_INFORMADAS, PAV_FAIXAS } from "@/lib/sondagem/schema";
import { SENTIDOS_PAV } from "@/lib/domain/sondagem/janela_pavimento";
import { FAIXA_ROTULO, SENTIDO_ROTULO } from "@/lib/domain/testemunho/reserva";
import type { TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { SEGMENTO_TIPOS_PISTA, SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { TRECHO_PISTAS, TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import { Campo } from "./campos";
import { ehTestemunho, temLocal, type CampoLocal, type LocalPavimento, type ModoPosicao, type Posicao, type Rastreio } from "./estado";

/** §Sondagens §4 — posição por km da malha, UTM ou lat/long (D3). */

const MODOS: { value: ModoPosicao; label: string }[] = [
  { value: "km", label: "Km da rodovia" },
  { value: "utm", label: "UTM" },
  { value: "latlng", label: "Lat/long" },
];

const LADOS = [
  { valor: "LD", rotulo: "LD — lado direito" },
  { valor: "LE", rotulo: "LE — lado esquerdo" },
  { valor: "eixo", rotulo: "Eixo" },
  { valor: "canteiro", rotulo: "Canteiro central" },
];
const DATUNS = [
  { valor: "sirgas2000", rotulo: "SIRGAS 2000" },
  { valor: "sad69", rotulo: "SAD 69" },
  { valor: "wgs84", rotulo: "WGS 84" },
];
const COTA_ORIGENS = COTA_ORIGENS_INFORMADAS.map((v) => ({ valor: v, rotulo: COTA_ORIGEM_ROTULO[v] }));

const VIAS = TRECHO_PISTAS.map((v) => ({ valor: v, rotulo: TRECHO_PISTA_LABEL[v] }));
const PISTAS = SEGMENTO_TIPOS_PISTA.map((v) => ({ valor: v, rotulo: SEGMENTO_TIPO_PISTA_LABEL[v] }));
const FAIXAS = PAV_FAIXAS.map((v) => ({ valor: v, rotulo: FAIXA_ROTULO[v] ?? v }));
const SENTIDOS = SENTIDOS_PAV.map((v) => ({ valor: v, rotulo: SENTIDO_ROTULO[v] ?? v }));

export interface AbaLocalizacaoProps {
  /** Janela de pavimento e testemunho: mostra o local no pavimento (via, pista, faixa e sentido). */
  tipo?: TipoSondagem;
  local?: LocalPavimento;
  onLocal?: (campo: CampoLocal, v: string) => void;
  posicao: Posicao;
  onPosicao: (p: Partial<Posicao>) => void;
  cota: string;
  cotaOrigem: string;
  onCota: (campo: "cota_boca_m" | "cota_origem", v: string) => void;
  rastreio: Rastreio;
  onRastreio: (r: Partial<Rastreio>) => void;
  erro: (campo: string) => string | undefined;
}

export function AbaLocalizacao({ tipo, local, onLocal, posicao: p, onPosicao, cota, cotaOrigem, onCota, rastreio: r, onRastreio, erro }: AbaLocalizacaoProps) {
  const kmOpcional = p.modo !== "km";
  const campoRodoviaKm = (
    <>
      <Campo
        id="sond-rodovia"
        rotulo={kmOpcional ? "Rodovia (opcional)" : "Rodovia *"}
        valor={p.rodovia}
        onChange={(v) => onPosicao({ rodovia: v })}
        placeholder="BR-116/BA"
        erro={erro("posicao.rodovia")}
      />
      <Campo
        id="sond-km"
        rotulo={kmOpcional ? "Km (opcional)" : "Km *"}
        valor={p.km}
        onChange={(v) => onPosicao({ km: v })}
        placeholder="56+300"
        numerico
        erro={erro("posicao.km")}
        dica={kmOpcional ? "Em branco: projetado sobre o eixo da malha." : undefined}
      />
    </>
  );

  // Por coordenada, o lado só é digitado na janela e no testemunho: no acostamento ele é obrigatório para conferir.
  const campoLado = tipo && temLocal(tipo) && (
    <Campo
      id="sond-lado"
      rotulo="Lado (opcional)"
      valor={p.lado}
      onChange={(v) => onPosicao({ lado: v })}
      opcoes={LADOS}
      erro={erro("posicao.lado")}
      dica="Em branco: calculado pela coordenada."
    />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-label-sm font-semibold text-lichen">
          Posição por
        </span>
        <SegmentedControl
          options={MODOS}
          value={p.modo}
          onChange={(modo) => onPosicao({ modo })}
          ariaLabel="Posição por"
          className="[&_button]:min-h-[44px] [&_button]:px-4"
        />
      </div>

      {p.modo === "km" && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {campoRodoviaKm}
          <Campo id="sond-lado" rotulo="Lado" valor={p.lado} onChange={(v) => onPosicao({ lado: v })} opcoes={LADOS} erro={erro("posicao.lado")} />
          <Campo
            id="sond-afastamento"
            rotulo="Afastamento do eixo (m)"
            valor={p.afastamento_m}
            onChange={(v) => onPosicao({ afastamento_m: v })}
            numerico
            erro={erro("posicao.afastamento_m")}
          />
        </div>
      )}

      {p.modo === "utm" && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <Campo id="sond-utm-e" rotulo="E (m) *" valor={p.utm_e} onChange={(v) => onPosicao({ utm_e: v })} placeholder="485284,00" numerico erro={erro("posicao.utm_e")} />
          <Campo id="sond-utm-n" rotulo="N (m) *" valor={p.utm_n} onChange={(v) => onPosicao({ utm_n: v })} placeholder="8642310,50" numerico erro={erro("posicao.utm_n")} />
          <Campo id="sond-utm-fuso" rotulo="Fuso *" valor={p.utm_fuso} onChange={(v) => onPosicao({ utm_fuso: v })} placeholder="24" numerico erro={erro("posicao.utm_fuso")} />
          <Campo id="sond-datum" rotulo="Datum *" valor={p.datum} onChange={(v) => onPosicao({ datum: v })} opcoes={DATUNS} erro={erro("posicao.datum")} />
          {campoRodoviaKm}
          {campoLado}
        </div>
      )}

      {p.modo === "latlng" && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <Campo id="sond-lat" rotulo="Latitude *" valor={p.lat} onChange={(v) => onPosicao({ lat: v })} placeholder="-12,2500" numerico erro={erro("posicao.lat")} />
          <Campo id="sond-lng" rotulo="Longitude *" valor={p.lng} onChange={(v) => onPosicao({ lng: v })} placeholder="-41,5000" numerico erro={erro("posicao.lng")} />
          {campoRodoviaKm}
          {campoLado}
        </div>
      )}

      {tipo && temLocal(tipo) && local && onLocal && (
        <div className="space-y-2 pt-4 border-t border-subtle" data-testid="local-pavimento">
          <p className="text-label-sm font-semibold text-lichen">Local no pavimento</p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Campo id="sond-pav-pista" rotulo="Via" valor={local.pav_pista} onChange={(v) => onLocal("pav_pista", v)} opcoes={VIAS} erro={erro("pav_pista")} />
            <Campo id="sond-pav-tipo-pista" rotulo="Pista" valor={local.pav_tipo_pista} onChange={(v) => onLocal("pav_tipo_pista", v)} opcoes={PISTAS} erro={erro("pav_tipo_pista")} />
            <Campo
              id="sond-pav-faixa"
              rotulo="Faixa"
              valor={local.pav_faixa}
              onChange={(v) => onLocal("pav_faixa", v)}
              opcoes={FAIXAS}
              erro={erro("pav_faixa")}
              dica="A faixa 1 é a mais próxima do eixo."
            />
            <Campo id="sond-pav-sentido" rotulo="Sentido" valor={local.pav_sentido} onChange={(v) => onLocal("pav_sentido", v)} opcoes={SENTIDOS} erro={erro("pav_sentido")} />
          </div>
          <p className="text-app-label text-lichen max-w-2xl">
            Pode salvar em rascunho sem estes campos. Para conferir {ehTestemunho(tipo) ? "o testemunho" : "a janela"}, via, pista, faixa e sentido são
            obrigatórios; no acostamento, informe também o lado (LD ou LE) da posição.
          </p>
        </div>
      )}

      {p.km.trim() !== "" && (
        <Marcar id="sond-km-estimado" marcado={r.km_estimado} onChange={(v) => onRastreio({ km_estimado: v })}>
          Estimado por correlação (estaca × km), não medido
        </Marcar>
      )}
      {p.modo === "utm" && (
        <Marcar id="sond-datum-inferido" marcado={r.datum_inferido} onChange={(v) => onRastreio({ datum_inferido: v })}>
          Fuso e datum não declarados na fonte (supostos)
        </Marcar>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-4 border-t border-subtle">
        <Campo id="sond-estaca" rotulo="Estaca de projeto" valor={r.estaca} onChange={(v) => onRastreio({ estaca: v })} placeholder="4420+10,00" numerico erro={erro("estaca")} />
        <div className="sm:col-span-2">
          <Campo
            id="sond-estaqueamento"
            rotulo="Referencial do estaqueamento"
            valor={r.estaqueamento}
            onChange={(v) => onRastreio({ estaqueamento: v })}
            placeholder="DNIT Lote 04 — via lateral VL09"
            erro={erro("estaqueamento")}
          />
        </div>
        <Campo id="sond-km-snv" rotulo="SNV (km)" valor={r.km_snv} onChange={(v) => onRastreio({ km_snv: v })} placeholder="291,193" numerico erro={erro("km_snv")} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-4 border-t border-subtle">
        <Campo
          id="sond-cota"
          rotulo="Cota da boca (m)"
          valor={cota}
          onChange={(v) => onCota("cota_boca_m", v)}
          numerico
          erro={erro("cota_boca_m")}
          dica="Em branco: estimada pela topografia do projeto ou pelo MDT."
        />
        <Campo
          id="sond-cota-origem"
          rotulo="Origem da cota"
          valor={cotaOrigem}
          onChange={(v) => onCota("cota_origem", v)}
          opcoes={COTA_ORIGENS}
          erro={erro("cota_origem")}
        />
      </div>
    </div>
  );
}

function Marcar({ id, marcado, onChange, children }: { id: string; marcado: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex min-h-[44px] items-center gap-2 text-app-body text-forest-ink">
      <input id={id} type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4" />
      {children}
    </label>
  );
}
