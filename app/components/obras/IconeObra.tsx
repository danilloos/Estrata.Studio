import { ICONES, iconeDe } from "@/lib/domain/obra/icones";

export interface IconeObraProps {
  chave: string | null;
  size?: number;
  className?: string;
  /** Com título vira imagem nomeada; sem título é decorativo. */
  title?: string;
}

export function IconeObra({ chave, size = 20, className, title }: IconeObraProps) {
  const { traco, cheio } = ICONES[iconeDe(chave)];
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="square" strokeLinejoin="miter" className={className}
      aria-hidden={title ? undefined : true} role={title ? "img" : undefined}
    >
      {title ? <title>{title}</title> : null}
      <path d={cheio} fill="currentColor" fillRule="evenodd" stroke="none" />
      <path d={traco} />
    </svg>
  );
}
