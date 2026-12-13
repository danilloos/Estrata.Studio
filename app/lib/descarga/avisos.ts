import type { AvisoNc } from "@/lib/carga/avisos";
import type { RegistrarDescargaResultado } from "./queries";

/** NCs que a descarga abriu e que avisam por e-mail: recusa na pista e NC de localização NOVA (online e fila). */
export function avisosDaDescarga(r: Extract<RegistrarDescargaResultado, { ok: true }>): AvisoNc[] {
  return [
    r.status === "recusada_pista" && r.nc ? { ncId: r.nc.id, numero: r.nc.numero } : null,
    r.ncLocalizacao?.nova ? { ncId: r.ncLocalizacao.id, numero: r.ncLocalizacao.numero } : null,
  ].filter((a): a is AvisoNc => !!a);
}
