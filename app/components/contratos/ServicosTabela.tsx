import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import { formatPreco, rotuloValor } from "@/lib/domain/contrato";
import { ROTULO_UNIDADE, type UnidadeServico } from "@/lib/contratos/schema";

/**
 * Serviços do contrato com o preço vigente e o histórico de preços (data-base de cada um). Aditivo é linha própria, com o aditivo
 * escrito. Sem acesso ao valor, preço, data-base e histórico somem e a linha diz "sem acesso ao valor"; serviço sem nenhum preço
 * cadastrado diz "sem preço": as duas frases são coisas diferentes.
 */
export interface ServicoLinha {
  id: string;
  codigo: string;
  aditivo: string | null;
  descricao: string;
  unidade: UnidadeServico;
  quantidade: number;
  preco: number | null;
  data_base: string | null;
  /** Do mais recente para o mais antigo. */
  precos: { data_base: string; preco: number }[];
}

const TH = "px-3 py-2 text-left text-app-eyebrow font-mono";
const TD = "px-3 py-2.5 align-top";

export function ServicosTabela({ servicos, podeVer }: { servicos: ServicoLinha[]; podeVer: boolean }) {
  return (
    <div className="overflow-x-auto rounded-card border border-data bg-paper">
      <table aria-label="Serviços do contrato" data-testid="contrato-servicos" className="w-full min-w-[760px] text-app-cell text-forest-ink">
        <thead className="bg-hover-row">
          <tr>
            <th scope="col" className={TH}>Código</th>
            <th scope="col" className={TH}>Descrição</th>
            <th scope="col" className={TH}>Unidade</th>
            <th scope="col" className={`${TH} text-right`}>Quantidade</th>
            <th scope="col" className={`${TH} text-right`}>Preço vigente</th>
            <th scope="col" className={TH}>Data-base</th>
            <th scope="col" className={TH}>Histórico de preços</th>
          </tr>
        </thead>
        <tbody>
          {servicos.map((s) => (
            <tr key={s.id} className="border-t border-data">
              <td className={`${TD} font-semibold`}>
                {s.codigo}
                {s.aditivo && <span className="block text-app-label font-normal text-lichen">{s.aditivo}</span>}
              </td>
              <td className={TD}>{s.descricao}</td>
              <td className={TD}>{ROTULO_UNIDADE[s.unidade]}</td>
              <td className={`${TD} text-right tnum`}>{formatDecimalAte(s.quantidade, 3)}</td>
              <td className={`${TD} text-right tnum`}>{rotuloValor(s.preco, podeVer, formatPreco)}</td>
              <td className={`${TD} tnum`}>{podeVer ? (formatDate(s.data_base) ?? "—") : "—"}</td>
              <td className={TD}>
                {podeVer && s.precos.length > 0 ? (
                  <ul aria-label={`Histórico de preços do serviço ${s.codigo}${s.aditivo ? `, ${s.aditivo}` : ""}`} className="space-y-0.5 tnum">
                    {s.precos.map((p) => (
                      <li key={p.data_base}>{`${formatDate(p.data_base)}: ${formatPreco(p.preco)}`}</li>
                    ))}
                  </ul>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
