/** Cofre do aparelho (`CofreModule.kt`): um texto por chave, cifrado com chave do Android Keystore. */
import { TurboModuleRegistry, type TurboModule } from "react-native";

export interface Spec extends TurboModule {
  /** `null` quando não há valor. Falha quando há e ele não pode ser decifrado. */
  ler(chave: string): Promise<string | null>;
  gravar(chave: string, valor: string): Promise<void>;
  apagar(chave: string): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("Cofre");
