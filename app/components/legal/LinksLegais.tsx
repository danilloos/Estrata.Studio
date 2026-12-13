import Link from "next/link";
import { ROTA_PRIVACIDADE, ROTA_TERMOS } from "@/lib/lgpd/termos";

/**
 * Links para a privacidade e os Termos (rodapé do login, do convite e do ticket público). `politicaHref` leva à
 * política do cliente dono do dado (T-269); sem ele, vale a nota da VDC (operadora).
 */
export function LinksLegais({ className = "", politicaHref }: { className?: string; politicaHref?: string }) {
  return (
    <p className={`text-center text-[11.5px] text-stone ${className}`} data-links-legais>
      <Link href={politicaHref ?? ROTA_PRIVACIDADE} className="underline">Privacidade</Link>
      {" · "}
      <Link href={ROTA_TERMOS} className="underline">Termos</Link>
    </p>
  );
}
