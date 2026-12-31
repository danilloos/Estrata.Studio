package br.eng.vdcstudio.pavitrack.campo

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class EscPosTest {
  private fun bytes(vararg b: Int) = ByteArray(b.size) { b[it].toByte() }

  @Test
  fun imagemGiraUmQuartoDeVoltaECentra() {
    // Etiqueta de 480 x 320 só com o canto de cima à esquerda preto: no papel, é a primeira linha, na borda direita da etiqueta.
    val b = EscPos.imagem(480, 320) { x, y -> x == 0 && y == 0 }
    assertArrayEquals(bytes(0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0, 0xe0, 1), b.copyOf(10))
    assertEquals(10 + 48 * 480 + 3, b.size)
    val pontos = b.copyOfRange(10, 10 + 48 * 480)
    // 32 de margem + 319: ponto 351.
    val esperado = ByteArray(48 * 480).also { it[43] = 0x01 }
    assertArrayEquals(esperado, pontos)
  }

  @Test
  fun ultimoPontoCaiNaUltimaLinha() {
    val b = EscPos.imagem(480, 320) { x, y -> x == 479 && y == 319 }
    assertEquals(0x80.toByte(), b[10 + 479 * 48 + 4])
  }

  /** Impressora de mentira: responde a cada pergunta de situação com o próximo byte da lista. */
  private class Impressora(vararg respostas: Int) {
    private val fila = ArrayDeque(respostas.toList())
    private var pronta = -1
    val recebido = ByteArrayOutputStream()
    val saida =
        object : ByteArrayOutputStream() {
          override fun write(b: ByteArray, de: Int, n: Int) {
            recebido.write(b, de, n)
            if (n == 3 && b[0].toInt() == 0x10) pronta = fila.removeFirstOrNull() ?: -1
          }

          override fun write(b: ByteArray) = write(b, 0, b.size)
        }
    val entrada =
        object : InputStream() {
          override fun available() = if (pronta >= 0) 1 else 0

          override fun read() = pronta.also { pronta = -1 }
        }
  }

  private val dados = bytes(1, 2, 3, 4)

  @Test
  fun imprimeComPapelETampaFechada() {
    val i = Impressora(0x12, 0x12)
    EscPos.enviar(i.entrada, i.saida, dados)
    assertArrayEquals(bytes(0x10, 4, 2, 0x10, 4, 4) + dados, i.recebido.toByteArray())
  }

  @Test
  fun semPapelETampaAbertaNaoImprimem() {
    val semPapel = Impressora(0x12, 0x72)
    assertEquals("SEM_PAPEL", assertThrows(EscPos.Recusa::class.java) { EscPos.enviar(semPapel.entrada, semPapel.saida, dados) }.motivo)
    val tampa = Impressora(0x16)
    assertEquals("TAMPA", assertThrows(EscPos.Recusa::class.java) { EscPos.enviar(tampa.entrada, tampa.saida, dados) }.motivo)
    assertArrayEquals(bytes(0x10, 4, 2), tampa.recebido.toByteArray())
  }

  @Test
  fun impressoraMudaOuComRespostaEstranhaImprime() {
    val muda = ByteArrayOutputStream()
    EscPos.enviar(ByteArrayInputStream(ByteArray(0)), muda, dados)
    assertEquals(10, muda.size())
    val estranha = Impressora(0xff, 0xff)
    EscPos.enviar(estranha.entrada, estranha.saida, dados)
    assertEquals(10, estranha.recebido.size())
  }
}
