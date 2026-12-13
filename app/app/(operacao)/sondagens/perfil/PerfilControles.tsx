"use client";

import { useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { urlPerfil } from "./parametros";

/**
 * Controles do perfil (trecho, corredor, exagero, vão). Tudo vai para a URL,
 * então o link é compartilhável; com JS a troca é navegação suave
 * (`router.replace`), sem JS o form GET faz o mesmo.
 */

const campo = `${inputCls(false)} min-h-[44px]`;

export interface PerfilControlesProps {
  ids: string[] | null;
  rodovia: string;
  kmDe: string;
  kmAte: string;
  corredorM: number;
  exagero: number;
  vaoMaxM: number;
}

export function PerfilControles({ ids, rodovia, kmDe, kmAte, corredorM, exagero, vaoMaxM }: PerfilControlesProps) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();

  function aplicar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const n = (k: string) => {
      const v = String(f.get(k) ?? "").trim().replace(",", ".");
      return v === "" ? undefined : Number(v);
    };
    const comum = { exagero: n("exagero"), vao: n("vao") };
    const url = ids
      ? urlPerfil({ ids, ...comum })
      : urlPerfil({
          rodovia: String(f.get("rodovia") ?? "").trim(),
          km_de: String(f.get("km_de") ?? "").trim(),
          km_ate: String(f.get("km_ate") ?? "").trim(),
          corredor: n("corredor"),
          ...comum,
        });
    iniciar(() => router.replace(url, { scroll: false }));
  }

  return (
    <form
      method="get"
      action="/sondagens/perfil"
      onSubmit={aplicar}
      aria-label="Parâmetros do perfil longitudinal"
      aria-busy={pendente}
      className="flex flex-wrap items-end gap-3"
    >
      {ids ? (
        <div className="min-h-[44px] flex items-center gap-3 text-app-label text-lichen">
          <input type="hidden" name="ids" value={ids.join(",")} />
          <span>
            Seleção do mapa: <span className="font-mono tnum text-forest-ink">{ids.length}</span> furos
          </span>
          <Link href="/sondagens" className="underline underline-offset-2 hover:text-forest-ink">
            Trocar seleção
          </Link>
        </div>
      ) : (
        <>
          <FieldGroup label="Rodovia" htmlFor="p-rodovia">
            <input id="p-rodovia" name="rodovia" defaultValue={rodovia} placeholder="BR-116/BA" required className={`${campo} w-36`} />
          </FieldGroup>
          <FieldGroup label="Km de" htmlFor="p-km-de">
            <input id="p-km-de" name="km_de" defaultValue={kmDe} placeholder="50+000" inputMode="decimal" required className={`${campo} w-28 font-mono`} />
          </FieldGroup>
          <FieldGroup label="Km até" htmlFor="p-km-ate">
            <input id="p-km-ate" name="km_ate" defaultValue={kmAte} placeholder="60+000" inputMode="decimal" required className={`${campo} w-28 font-mono`} />
          </FieldGroup>
          <FieldGroup label="Corredor ± (m)" htmlFor="p-corredor">
            <input id="p-corredor" name="corredor" type="number" min={0} max={500} step={1} defaultValue={corredorM} className={`${campo} w-24 font-mono tnum`} />
          </FieldGroup>
        </>
      )}
      <FieldGroup label="Exagero vertical (×)" htmlFor="p-exagero">
        <input id="p-exagero" name="exagero" type="number" min={1} max={50} step={1} defaultValue={exagero} className={`${campo} w-24 font-mono tnum`} />
      </FieldGroup>
      <FieldGroup label="Vão máximo (m)" htmlFor="p-vao">
        <input id="p-vao" name="vao" type="number" min={50} max={5000} step={50} defaultValue={vaoMaxM} className={`${campo} w-28 font-mono tnum`} />
      </FieldGroup>
      <button type="submit" disabled={pendente} className="btn btn-fill btn-sm min-h-[44px] disabled:opacity-60">
        {pendente ? "Montando…" : "Montar perfil"}
      </button>
    </form>
  );
}
