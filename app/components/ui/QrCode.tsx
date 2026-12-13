import { QRCodeSVG } from "qrcode.react";
import clsx from "clsx";

/**
 * QrCode (T-17)
 *
 * Wrapper server-renderable de `QRCodeSVG` com defaults de marca PaviCycle.
 *
 * Cores fixas preto-em-branco (NÃO usa tokens de marca):
 * contraste verde sobre verde (#045820 sobre #72d516) é insuficiente para
 * scanners de baixa qualidade. Branding fica no caption/aria-label.
 *
 * Uso típico:
 * <QrCode
 * value={`${APP_URL}/lotes/${lote.id}`}
 * label={lote.ticket}
 * size={120}
 * ariaLabel={`QR Code do lote ${lote.ticket}`}
 * />
 *
 * Encoding: URLs absolutas apontando para /lotes/{id}. Em dev local sem
 * NEXT_PUBLIC_APP_URL configurado, o QR aponta para produção — esperado,
 * o QR é artifact de produção (scan via PWA no campo).
 */
export interface QrCodeProps {
/** URL ou texto a codificar no QR. */
value: string;
/** Tamanho em pixels (default 128). */
size?: number;
/** Nível de correção de erro (default "M"). L=7%, M=15%, Q=25%, H=30%. */
level?: "L" | "M" | "Q" | "H";
/** Legenda visível abaixo do QR (figcaption). Omitir para sem legenda. */
label?: string;
/** aria-label do SVG (default "QR Code para {value}"). */
ariaLabel?: string;
/** Class adicional no wrapper `<figure>`. */
className?: string;
}

export function QrCode({
value,
size = 128,
level = "M",
label,
ariaLabel,
className,
}: QrCodeProps) {
const resolvedAriaLabel = ariaLabel ?? `QR Code para ${value}`;

return (
<figure
data-testid="qr-code"
data-qr-value={value}
className={clsx(
"inline-flex flex-col items-center gap-1.5",
"p-2 bg-white rounded-md",
className
)}
>
<QRCodeSVG
value={value}
size={size}
level={level}
bgColor="#ffffff"
fgColor="#000000"
role="img"
aria-label={resolvedAriaLabel}
/>
{label ? (
<figcaption className="font-mono text-[11px] text-lichen leading-tight max-w-full truncate">
{label}
</figcaption>
) : null}
</figure>
);
}
