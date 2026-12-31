/** Câmera do celular, estampa e arquivos das fotos (`FotoModule.kt`). Tudo numa pasta que só este aplicativo lê. */
import { TurboModuleRegistry, type TurboModule } from "react-native";

export interface Spec extends TurboModule {
  /** Abre a câmera do celular e guarda a foto original com este id. `false`: a pessoa desistiu. */
  fotografar(id: string): Promise<boolean>;
  /**
   * Abre a câmera do celular para a etiqueta e devolve o texto do QR. Vazio: não havia QR legível na foto. `null`: a pessoa
   * desistiu. A foto da etiqueta não é guardada.
   */
  lerQr(): Promise<string | null>;
  /** Endereço da foto original, para mostrar na tela. */
  original(id: string): string;
  /**
   * Desenha as linhas e a logo sobre a original e devolve o endereço da foto pronta para enviar. Logo que ainda não foi
   * baixada dá lugar ao nome.
   */
  estampar(
    id: string,
    linhas: ReadonlyArray<string>,
    nome: string,
    logo: string | null,
    ponto: { latitude: number; longitude: number } | null,
  ): Promise<string>;
  /** Baixa a logo uma vez, para a estampa funcionar sem sinal. */
  guardarLogo(url: string): Promise<void>;
  /**
   * Salva um .zip com o texto, os dados e as fotos estampadas, onde a pessoa escolher. Devolve quantas fotos entraram, ou
   * -1 se ela desistiu.
   */
  exportar(nome: string, texto: string, dados: string, fotos: ReadonlyArray<{ id: string; nome: string }>): Promise<number>;
  /** Apaga as fotos que não estão na lista. */
  limpar(emUso: ReadonlyArray<string>): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("Foto");
