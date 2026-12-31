/** Impressora portátil de 58 mm por Bluetooth (`ImpressoraModule.kt`). */
import { TurboModuleRegistry, type TurboModule } from "react-native";

export interface CampoImpresso {
  rotulo: string;
  /** `null`: sai a linha para escrever à mão. */
  valor: string | null;
  grande: boolean;
}

/** O que a etiqueta de 60 x 40 mm mostra. */
export interface EtiquetaImpressa {
  codigo: string;
  /** Tipo da peça, na faixa preta. Quebra de linha no texto quebra na etiqueta. */
  tipo: string;
  qr: string;
  concessionaria: string;
  /** Ao lado do QR. */
  campos: ReadonlyArray<CampoImpresso>;
  /** Embaixo, dois por linha; o que sobra ocupa a linha inteira. */
  pe: ReadonlyArray<CampoImpresso>;
}

/** As falhas chegam com um destes códigos: SEM_BLUETOOTH, DESLIGADO, PERMISSAO, CONEXAO, TAMPA, SEM_PAPEL, IMPRESSAO. */
export interface Spec extends TurboModule {
  /** Aparelhos já pareados nos ajustes do Android. As que se declaram impressora vêm primeiro. */
  listar(): Promise<Array<{ nome: string; endereco: string }>>;
  /** Imagem da etiqueta, igual à que sai no papel, para mostrar na tela. */
  desenhar(etiqueta: EtiquetaImpressa): Promise<string>;
  imprimir(endereco: string, etiqueta: EtiquetaImpressa): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("Impressora");
