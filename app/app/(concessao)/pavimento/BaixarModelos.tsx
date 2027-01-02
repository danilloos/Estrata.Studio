import { BaixarIcon } from "@/components/icons/acao";

/** Os dois arquivos que a executora precisa para preencher as leituras. Ficam em `public/modelos`. */
export function BaixarModelos() {
  return (
    <div className="flex flex-wrap gap-2">
      <a href="/modelos/modelo-monitoracao-pavimento.xlsx" download className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap">
        <BaixarIcon width={20} height={20} />
        Baixar planilha-modelo
      </a>
      <a href="/modelos/manual-monitoracao-pavimento.pdf" download className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap">
        <BaixarIcon width={20} height={20} />
        Baixar manual para terceiros
      </a>
    </div>
  );
}
