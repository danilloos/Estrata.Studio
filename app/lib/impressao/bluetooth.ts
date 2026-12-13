/**
 * Envio de bytes ESC/POS para térmica Bluetooth pelo navegador (T-250 fatia 8, SPECS §Lote-Usina L9/L40).
 * - Web Bluetooth (BLE): Chrome do Android. iPhone/Safari não têm; aí o fiscal mostra o QR na tela (L7).
 * - RawBT: ponte para impressora só com Bluetooth clássico no Android (o app RawBT recebe o link).
 * Tipos mínimos do Web Bluetooth declarados aqui (sem dependência nova, Princípio VI).
 */

/** Bytes por escrita BLE: cabe no MTU das térmicas comuns e mantém o ticket em poucas dezenas de envios. */
export const TAMANHO_PEDACO = 100;

/** Serviços BLE das térmicas baratas (PT-210 e família); o navegador só expõe os listados aqui. */
const SERVICOS_IMPRESSORA = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
];

interface Caracteristica {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue?: (v: Uint8Array) => Promise<void>;
  writeValueWithoutResponse?: (v: Uint8Array) => Promise<void>;
}
interface Servico {
  getCharacteristics: () => Promise<Caracteristica[]>;
}
interface Gatt {
  connect: () => Promise<Gatt>;
  getPrimaryServices: () => Promise<Servico[]>;
  disconnect: () => void;
  connected: boolean;
}
interface Dispositivo {
  name?: string;
  gatt?: Gatt;
}
interface BluetoothNavegador {
  requestDevice: (o: { acceptAllDevices: boolean; optionalServices: string[] }) => Promise<Dispositivo>;
}

function bluetooth(): BluetoothNavegador | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as unknown as { bluetooth?: BluetoothNavegador }).bluetooth;
}

/** Há Web Bluetooth neste navegador? (Chrome do Android sim; iPhone não.) */
export function suportaBluetooth(): boolean {
  return bluetooth() !== undefined;
}

/** Android: o RawBT é a ponte para impressora só com Bluetooth clássico. */
export function ehAndroid(): boolean {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent ?? "");
}

export function dividirEmPedacos(bytes: Uint8Array, tamanho: number = TAMANHO_PEDACO): Uint8Array[] {
  const pedacos: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += tamanho) pedacos.push(bytes.slice(i, i + tamanho));
  return pedacos;
}

/** Link que abre o app RawBT com os bytes do ticket. */
export function urlRawBt(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `rawbt:base64,${btoa(bin)}`;
}

async function caracteristicaDeEscrita(gatt: Gatt): Promise<Caracteristica | null> {
  for (const servico of await gatt.getPrimaryServices()) {
    for (const c of await servico.getCharacteristics()) {
      if (c.properties.writeWithoutResponse || c.properties.write) return c;
    }
  }
  return null;
}

/**
 * Pede ao usuário para escolher a impressora, envia os bytes e desconecta.
 * Devolve o nome do aparelho. Lança erro com frase para a tela quando não dá.
 */
export async function imprimirBluetooth(bytes: Uint8Array): Promise<string> {
  const bt = bluetooth();
  if (!bt) throw new Error("Este navegador não imprime por Bluetooth. No Android, use o Chrome.");
  const dispositivo = await bt.requestDevice({ acceptAllDevices: true, optionalServices: SERVICOS_IMPRESSORA });
  if (!dispositivo.gatt) throw new Error("A impressora escolhida não aceitou a conexão.");
  const gatt = await dispositivo.gatt.connect();
  try {
    const c = await caracteristicaDeEscrita(gatt);
    if (!c) throw new Error("Esta impressora não aceita impressão por Bluetooth do navegador. Tente pelo RawBT.");
    for (const pedaco of dividirEmPedacos(bytes)) {
      if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) await c.writeValueWithoutResponse(pedaco);
      else if (c.writeValue) await c.writeValue(pedaco);
    }
    return dispositivo.name ?? "impressora";
  } finally {
    gatt.disconnect();
  }
}
