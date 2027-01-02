// O leitor XML mínimo mora em `../xml/ler` (compartilhado com a nota fiscal eletrônica).
// Aqui só se reexporta, para o LandXML seguir importando de "./xml".
export { decodificarEntidades, filho, filhos, lerXml, type NoXml } from "../xml/ler";
