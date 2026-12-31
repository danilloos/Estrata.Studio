package br.eng.vdcstudio.pavitrack.campo

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/**
 * O que a impressora portátil de 58 mm entende (ESC/POS): a etiqueta vai como imagem, deitada no papel contínuo. Sem código do
 * Android, para o teste rodar no computador.
 */
object EscPos {
  /** 48 mm de cabeça a 8 pontos por milímetro. */
  const val PONTOS_DA_CABECA = 384
  /** O que sobra depois da etiqueta, para ela passar da serrilha (15 mm). */
  private const val AVANCO = 120
  private const val ESPERA_RESPOSTA_MS = 600L

  /** A impressora respondeu que não pode imprimir. `motivo` é o código que chega à tela. */
  class Recusa(val motivo: String) : IOException(motivo)

  /** Bytes da imagem girada um quarto de volta e centrada na cabeça. `preto` responde por ponto da etiqueta em pé de leitura. */
  fun imagem(largura: Int, altura: Int, preto: (x: Int, y: Int) -> Boolean): ByteArray {
    require(altura <= PONTOS_DA_CABECA) { "Etiqueta mais alta que o papel" }
    val porLinha = PONTOS_DA_CABECA / 8
    val margem = (PONTOS_DA_CABECA - altura) / 2
    val pontos = ByteArray(porLinha * largura)
    for (x in 0 until largura) for (y in 0 until altura) {
      if (!preto(x, y)) continue
      val coluna = margem + altura - 1 - y
      val i = x * porLinha + coluna / 8
      pontos[i] = (pontos[i].toInt() or (0x80 shr coluna % 8)).toByte()
    }
    // ESC @ limpa o que sobrou de antes; GS v 0 imprime a imagem; ESC J avança o papel.
    return bytes(0x1b, 0x40, 0x1d, 0x76, 0x30, 0, porLinha, 0, largura and 0xff, largura shr 8) + pontos + bytes(0x1b, 0x4a, AVANCO)
  }

  fun enviar(entrada: InputStream, saida: OutputStream, dados: ByteArray) {
    if (situacao(entrada, saida, 2) and 0x04 != 0) throw Recusa("TAMPA")
    if (situacao(entrada, saida, 4) and 0x60 != 0) throw Recusa("SEM_PAPEL")
    saida.write(dados)
    saida.flush()
  }

  /** DLE EOT n. Muita impressora barata não responde: sem resposta válida, vale zero e a impressão segue. */
  private fun situacao(entrada: InputStream, saida: OutputStream, n: Int): Int {
    while (entrada.available() > 0) entrada.read()
    saida.write(bytes(0x10, 0x04, n))
    saida.flush()
    val fim = System.nanoTime() + ESPERA_RESPOSTA_MS * 1_000_000
    while (entrada.available() == 0) {
      if (System.nanoTime() > fim) return 0
      Thread.sleep(20)
    }
    val r = entrada.read()
    // Toda resposta a este comando tem os bits 1 e 4 ligados e os bits 0 e 7 desligados.
    return if (r and 0x93 == 0x12) r else 0
  }

  private fun bytes(vararg b: Int) = ByteArray(b.size) { b[it].toByte() }
}
