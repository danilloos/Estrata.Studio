package br.eng.vdcstudio.pavitrack.campo

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder

/**
 * Etiqueta de 60 x 40 mm, com o mesmo desenho da do site (`EtiquetaTestemunho.tsx`), a 8 pontos por milímetro. Sai já em preto e
 * branco: o que a tela mostra é o que a impressora queima.
 */
class DesenhoEtiqueta(private val contexto: Context) {

  private class Campo(val rotulo: String, val valor: String?, val grande: Boolean)

  private val letra by lazy { Typeface.createFromAsset(contexto.assets, "fonts/Overpass-Bold.ttf") }

  fun desenhar(e: ReadableMap): Bitmap {
    val imagem = Bitmap.createBitmap(LARGURA, ALTURA, Bitmap.Config.ARGB_8888)
    val tela = Canvas(imagem)
    tela.drawColor(Color.WHITE)
    tarja(tela, e.getString("codigo")!!, e.getString("tipo")!!)
    qr(tela, e.getString("qr")!!)

    val direita = QR_LADO + QR_MARGEM * 2f
    val fim = LARGURA - 16f
    var y = TARJA + 10f
    e.getString("concessionaria")?.let {
      val texto =
          StaticLayout.Builder.obtain(it, 0, it.length, pincel(NORMAL), (fim - direita).toInt())
              .setAlignment(Layout.Alignment.ALIGN_NORMAL)
              .setIncludePad(false)
              .setMaxLines(2)
              .setEllipsize(TextUtils.TruncateAt.END)
              .build()
      tela.save()
      tela.translate(direita, y)
      texto.draw(tela)
      tela.restore()
      y += texto.height + 4
    }
    for (campo in campos(e.getArray("campos")!!)) {
      y += if (campo.grande) 32 else 27
      escrever(tela, campo, direita, fim, y)
    }

    // Dois campos por linha; o que sobra ocupa a linha inteira.
    val pares = campos(e.getArray("pe")!!).chunked(2)
    pares.forEachIndexed { i, par ->
      val base = ALTURA - 13f - (pares.size - 1 - i) * 25f
      val metade = (LARGURA - 38f - 16f) / 2
      par.forEachIndexed { j, campo ->
        val x = 19f + j * (metade + 16f)
        escrever(tela, campo, x, if (par.size == 1) LARGURA - 19f else x + metade, base)
      }
    }
    return pretoEBranco(imagem)
  }

  private fun campos(lista: ReadableArray) =
      List(lista.size()) { i -> lista.getMap(i)!!.let { Campo(it.getString("rotulo")!!, it.getString("valor"), it.getBoolean("grande")) } }

  /** Faixa preta com o código, o tipo da peça e o símbolo. */
  private fun tarja(tela: Canvas, codigo: String, tipo: String) {
    tela.drawRect(0f, 0f, LARGURA.toFloat(), TARJA, Paint().apply { color = Color.BLACK })
    val alto = 40
    val largo = 35
    val x = LARGURA - 19 - largo
    val y = ((TARJA - alto) / 2).toInt()
    checkNotNull(ContextCompat.getDrawable(contexto, R.drawable.simbolo)).apply { setBounds(x, y, x + largo, y + alto) }.draw(tela)

    val p = pincel(NORMAL).apply { color = Color.WHITE; textAlign = Paint.Align.RIGHT }
    val linhas = tipo.split("\n")
    val passo = NORMAL * 1.05f
    linhas.forEachIndexed { i, linha -> tela.drawText(linha, x - 10f, TARJA / 2 + NORMAL * 0.35f + (i - (linhas.size - 1) / 2f) * passo, p) }

    val espaco = x - 20f - linhas.maxOf(p::measureText) - 19f
    p.textAlign = Paint.Align.LEFT
    caber(p, codigo, 40f, espaco)
    tela.drawText(codigo, 19f, TARJA / 2 + p.textSize * 0.36f, p)
  }

  /** Módulo de 7 pontos cheios: sem meio-tom e com os 4 módulos de branco que a leitura exige. */
  private fun qr(tela: Canvas, texto: String) {
    val matriz = Encoder.encode(texto, ErrorCorrectionLevel.M).matrix
    val modulo = QR_LADO / matriz.width
    check(modulo >= MODULO_MINIMO) { "Código longo demais para a etiqueta" }
    val sobra = (QR_LADO - modulo * matriz.width) / 2
    val preto = Paint().apply { color = Color.BLACK }
    for (linha in 0 until matriz.height) for (coluna in 0 until matriz.width) {
      if (matriz.get(coluna, linha).toInt() != 1) continue
      val x = (QR_MARGEM + sobra + coluna * modulo).toFloat()
      val y = TARJA + QR_MARGEM + sobra + linha * modulo
      tela.drawRect(x, y, x + modulo, y + modulo, preto)
    }
  }

  /** Rótulo e valor na mesma linha. Sem valor, a linha para escrever à mão. */
  private fun escrever(tela: Canvas, campo: Campo, x: Float, fim: Float, base: Float) {
    val p = pincel(ROTULO)
    tela.drawText(campo.rotulo, x, base, p)
    val inicio = x + p.measureText(campo.rotulo) + 9f
    if (campo.valor == null) return tela.drawRect(inicio, base, fim, base + 2, p)
    caber(p, campo.valor, if (campo.grande) GRANDE else NORMAL, fim - inicio)
    tela.drawText(campo.valor, inicio, base, p)
  }

  private fun pincel(tamanho: Float) =
      TextPaint(Paint.ANTI_ALIAS_FLAG).apply { typeface = letra; textSize = tamanho; color = Color.BLACK }

  /** Diminui a letra do que passaria do espaço: valor comprido sai inteiro. */
  private fun caber(p: Paint, texto: String, tamanho: Float, espaco: Float) {
    p.textSize = tamanho
    val ocupa = p.measureText(texto)
    if (ocupa > espaco) p.textSize = tamanho * espaco / ocupa
  }

  private fun pretoEBranco(imagem: Bitmap): Bitmap {
    val pontos = IntArray(LARGURA * ALTURA)
    imagem.getPixels(pontos, 0, LARGURA, 0, 0, LARGURA, ALTURA)
    for (i in pontos.indices) pontos[i] = if (Color.red(pontos[i]) < 128) Color.BLACK else Color.WHITE
    imagem.setPixels(pontos, 0, LARGURA, 0, 0, LARGURA, ALTURA)
    return imagem
  }

  companion object {
    const val LARGURA = 480
    const val ALTURA = 320
    private const val TARJA = 59f
    private const val QR_LADO = 147
    private const val QR_MARGEM = 28
    private const val MODULO_MINIMO = 5
    private const val ROTULO = 19f
    private const val NORMAL = 21.6f
    private const val GRANDE = 28f
  }
}
