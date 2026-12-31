package br.eng.vdcstudio.pavitrack.campo

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.media.ExifInterface
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Foto do registro. A câmera é a do próprio celular, chamada por este aplicativo, que por isso não pede permissão de
 * câmera. A foto cai direto na pasta privada; não entra na galeria nem na cópia de segurança do Android.
 */
class FotoModule(private val contexto: ReactApplicationContext) : NativeFotoSpec(contexto) {

  private val fotos = File(contexto.filesDir, "fotos")
  private val logos = File(contexto.filesDir, "logos")

  /** A câmera aberta agora: quem espera e o arquivo que ela vai preencher. */
  private var esperando: Pair<Promise, File>? = null

  /** A escolha de onde salvar, aberta agora: quem espera e o que escrever no arquivo. */
  private var salvando: Pair<Promise, (ZipOutputStream) -> Int>? = null

  init {
    contexto.addActivityEventListener(
        object : BaseActivityEventListener() {
          override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode == PEDIDO_SALVAR) return salvar(if (resultCode == Activity.RESULT_OK) data?.data else null)
            if (requestCode != PEDIDO && requestCode != PEDIDO_QR) return
            val (promise, arquivo) = esperando ?: return
            esperando = null
            val tirou = resultCode == Activity.RESULT_OK && arquivo.length() > 0
            if (!tirou) arquivo.delete()
            if (requestCode == PEDIDO) promise.resolve(tirou) else if (tirou) decifrar(arquivo, promise) else promise.resolve(null)
          }
        }
    )
  }

  override fun getName() = NAME

  override fun fotografar(id: String, promise: Promise) = abrirCamera(arquivoOriginal(id), PEDIDO, promise)

  override fun lerQr(promise: Promise) = abrirCamera(File(fotos, "etiqueta.jpg"), PEDIDO_QR, promise)

  private fun abrirCamera(arquivo: File, pedido: Int, promise: Promise) {
    try {
      val tela = checkNotNull(contexto.currentActivity) { "Aplicativo sem tela" }
      check(esperando == null) { "A câmera já está aberta" }
      fotos.mkdirs()
      val destino = FileProvider.getUriForFile(contexto, "${contexto.packageName}.fotos", arquivo)
      esperando = promise to arquivo
      tela.startActivityForResult(
          Intent(MediaStore.ACTION_IMAGE_CAPTURE)
              .putExtra(MediaStore.EXTRA_OUTPUT, destino)
              .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION),
          pedido,
      )
    } catch (e: ActivityNotFoundException) {
      esperando = null
      promise.reject("SEM_CAMERA", e)
    } catch (e: Exception) {
      promise.reject("CAMERA", e)
    }
  }

  /** Tenta com a foto em `LADO_MAIOR` e depois pela metade, que perdoa a etiqueta um pouco fora de foco. */
  private fun decifrar(arquivo: File, promise: Promise) {
    thread {
      try {
        val foto = abrirReduzida(arquivo)
        promise.resolve(qrDe(foto) ?: qrDe(Bitmap.createScaledBitmap(foto, foto.width / 2, foto.height / 2, true)) ?: "")
      } catch (e: Throwable) {
        promise.reject("QR", e)
      } finally {
        arquivo.delete()
      }
    }
  }

  private fun qrDe(foto: Bitmap): String? {
    val pontos = IntArray(foto.width * foto.height)
    foto.getPixels(pontos, 0, foto.width, 0, 0, foto.width, foto.height)
    val imagem = BinaryBitmap(HybridBinarizer(RGBLuminanceSource(foto.width, foto.height, pontos)))
    return try {
      QRCodeReader().decode(imagem, mapOf(DecodeHintType.TRY_HARDER to true)).text
    } catch (e: ReaderException) {
      null
    }
  }

  override fun original(id: String): String = Uri.fromFile(arquivoOriginal(id)).toString()

  override fun estampar(id: String, linhas: ReadableArray, nome: String, logo: String?, ponto: ReadableMap?, promise: Promise) {
    try {
      val original = arquivoOriginal(id)
      val foto = abrirReduzida(original)
      desenhar(foto, List(linhas.size()) { linhas.getString(it).orEmpty() }, nome, logo?.let { BitmapFactory.decodeFile(arquivoLogo(it).path) })
      // Grava ao lado e troca no fim: uma falha no meio não deixa foto pela metade no lugar da boa.
      val pronta = File(fotos, "$id.jpg")
      val parcial = File(fotos, "$id.parcial")
      parcial.outputStream().use { check(foto.compress(Bitmap.CompressFormat.JPEG, QUALIDADE, it)) { "Foto não gravada" } }
      foto.recycle()
      copiarDados(original, parcial, ponto)
      check(parcial.renameTo(pronta)) { "Foto não gravada" }
      promise.resolve(Uri.fromFile(pronta).toString())
    } catch (e: Exception) {
      promise.reject("ESTAMPA", e)
    } catch (e: OutOfMemoryError) {
      promise.reject("ESTAMPA", e)
    }
  }

  // Fora da fila dos outros módulos: a rede pode demorar.
  override fun guardarLogo(url: String, promise: Promise) {
    thread {
      try {
        val arquivo = arquivoLogo(url)
        if (!arquivo.exists()) baixar(url, arquivo)
        promise.resolve(null)
      } catch (e: Exception) {
        promise.reject("LOGO", e)
      }
    }
  }

  override fun limpar(emUso: ReadableArray, promise: Promise) {
    val ficam = List(emUso.size()) { emUso.getString(it) }.toSet()
    fotos.listFiles()?.filter { it.name.substringBefore('.') !in ficam }?.forEach { it.delete() }
    promise.resolve(null)
  }

  override fun exportar(nome: String, texto: String, dados: String, fotos: ReadableArray, promise: Promise) {
    if (salvando != null) return promise.reject("SALVAR", "Já há um arquivo sendo salvo")
    try {
      val tela = checkNotNull(contexto.currentActivity) { "Aplicativo sem tela" }
      val lista = List(fotos.size()) { fotos.getMap(it)!!.let { f -> File(this.fotos, "${f.getString("id")}.jpg") to f.getString("nome")!! } }
      salvando = promise to { zip ->
        for ((entrada, conteudo) in listOf("registros.txt" to texto, "registros.json" to dados)) {
          zip.putNextEntry(ZipEntry(entrada))
          zip.write(conteudo.toByteArray())
        }
        val prontas = lista.filter { (arquivo) -> arquivo.exists() }
        for ((arquivo, entrada) in prontas) {
          zip.putNextEntry(ZipEntry("fotos/$entrada"))
          arquivo.inputStream().use { it.copyTo(zip) }
        }
        prontas.size
      }
      tela.startActivityForResult(
          Intent(Intent.ACTION_CREATE_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE)
              .setType("application/zip")
              .putExtra(Intent.EXTRA_TITLE, nome),
          PEDIDO_SALVAR,
      )
    } catch (e: Exception) {
      salvando = null
      promise.reject("SALVAR", e)
    }
  }

  private fun salvar(destino: Uri?) {
    val (promise, escrever) = salvando ?: return
    salvando = null
    if (destino == null) return promise.resolve(-1)
    thread {
      try {
        val saida = checkNotNull(contexto.contentResolver.openOutputStream(destino)) { "Destino não abriu" }
        promise.resolve(ZipOutputStream(saida.buffered()).use(escrever))
      } catch (e: Throwable) {
        // Arquivo pela metade parece bom e não é: some.
        runCatching { DocumentsContract.deleteDocument(contexto.contentResolver, destino) }
        promise.reject("SALVAR", e)
      }
    }
  }

  private fun arquivoOriginal(id: String) = File(fotos, "$id.original.jpg")

  /** O site põe a versão no endereço: logo trocada é outro arquivo. */
  private fun arquivoLogo(url: String) = File(logos, Integer.toHexString(url.hashCode()))

  private fun baixar(url: String, destino: File) {
    logos.mkdirs()
    val rede = URL(url).openConnection() as HttpURLConnection
    rede.instanceFollowRedirects = false
    rede.connectTimeout = ESPERA_MS
    rede.readTimeout = ESPERA_MS
    try {
      check(rede.responseCode == 200) { "Logo: resposta ${rede.responseCode}" }
      val parcial = File.createTempFile("logo", null, logos)
      parcial.outputStream().use { saida -> rede.inputStream.use { it.copyTo(saida) } }
      check(parcial.renameTo(destino)) { "Logo não gravada" }
    } finally {
      rede.disconnect()
    }
  }

  /** Em pé, com o lado maior em `LADO_MAIOR`. Lê já reduzida: a foto inteira não cabe na memória de celular simples. */
  private fun abrirReduzida(arquivo: File): Bitmap {
    val medida = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(arquivo.path, medida)
    val maior = max(medida.outWidth, medida.outHeight)
    check(maior > 0) { "Foto ilegível" }
    val lida =
        checkNotNull(
            BitmapFactory.decodeFile(
                arquivo.path,
                BitmapFactory.Options().apply { inSampleSize = Integer.highestOneBit(max(1, maior / LADO_MAIOR)) },
            )
        ) { "Foto ilegível" }
    val escala = min(1f, LADO_MAIOR.toFloat() / max(lida.width, lida.height))
    val giro =
        when (ExifInterface(arquivo.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
          ExifInterface.ORIENTATION_ROTATE_90 -> 90f
          ExifInterface.ORIENTATION_ROTATE_180 -> 180f
          ExifInterface.ORIENTATION_ROTATE_270 -> 270f
          else -> 0f
        }
    val ajuste = Matrix().apply { postScale(escala, escala); postRotate(giro) }
    val emPe = Bitmap.createBitmap(lida, 0, 0, lida.width, lida.height, ajuste, true)
    return if (emPe.isMutable) emPe else emPe.copy(Bitmap.Config.ARGB_8888, true)
  }

  /** Mesmo desenho da foto do caminhão no site (`estamparFoto.ts`): logo no alto à esquerda, texto numa faixa embaixo. */
  private fun desenhar(foto: Bitmap, linhas: List<String>, nome: String, logo: Bitmap?) {
    val tela = Canvas(foto)
    val largura = foto.width.toFloat()
    val altura = foto.height.toFloat()
    val letra = max(16f, min(largura, altura) / 34f)
    val margem = letra * 0.6f
    val fundo = Paint()
    val texto = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { typeface = Typeface.DEFAULT_BOLD }

    fundo.color = Color.argb(224, 255, 255, 255)
    if (logo != null) {
      val escala = min(altura * 0.12f / logo.height, largura * 0.35f / logo.width)
      val w = logo.width * escala
      val h = logo.height * escala
      tela.drawRect(margem, margem, margem * 2 + w, margem * 2 + h, fundo)
      tela.drawBitmap(logo, null, RectF(margem * 1.5f, margem * 1.5f, margem * 1.5f + w, margem * 1.5f + h), texto)
    } else {
      texto.color = Color.rgb(16, 36, 31)
      caber(texto, nome, letra * 1.1f, largura - margem * 4)
      tela.drawRect(margem, margem, margem * 3 + texto.measureText(nome), margem * 3 + texto.textSize, fundo)
      tela.drawText(nome, margem * 2, margem * 2 + texto.textSize * 0.85f, texto)
    }

    val passo = letra * 1.35f
    val alto = altura - linhas.size * passo - margem * 2
    fundo.color = Color.argb(153, 0, 0, 0)
    tela.drawRect(0f, alto, largura, altura, fundo)
    texto.color = Color.WHITE
    linhas.forEachIndexed { i, linha ->
      caber(texto, linha, letra, largura - margem * 2)
      tela.drawText(linha, margem, alto + margem + passo * i + letra, texto)
    }
  }

  /** Diminui a letra da linha que passaria da borda: nome comprido sai inteiro. */
  private fun caber(texto: Paint, linha: String, tamanho: Float, espaco: Float) {
    texto.textSize = tamanho
    val ocupa = texto.measureText(linha)
    if (ocupa > espaco) texto.textSize = tamanho * espaco / ocupa
  }

  /** Data, aparelho e ajustes da câmera seguem na foto final, para auditoria. A posição é a lida pelo aplicativo. */
  private fun copiarDados(de: File, para: File, ponto: ReadableMap?) {
    val origem = ExifInterface(de.path)
    ExifInterface(para.path).apply {
      DADOS.forEach { campo -> origem.getAttribute(campo)?.let { setAttribute(campo, it) } }
      ponto?.let {
        val latitude = it.getDouble("latitude")
        val longitude = it.getDouble("longitude")
        setAttribute(ExifInterface.TAG_GPS_LATITUDE, grausMinutosSegundos(latitude))
        setAttribute(ExifInterface.TAG_GPS_LATITUDE_REF, if (latitude < 0) "S" else "N")
        setAttribute(ExifInterface.TAG_GPS_LONGITUDE, grausMinutosSegundos(longitude))
        setAttribute(ExifInterface.TAG_GPS_LONGITUDE_REF, if (longitude < 0) "W" else "E")
      }
      saveAttributes()
    }
  }

  private fun grausMinutosSegundos(valor: Double): String {
    val milesimos = (abs(valor) * 3_600_000).roundToInt()
    return "${milesimos / 3_600_000}/1,${milesimos / 60_000 % 60}/1,${milesimos % 60_000}/1000"
  }

  companion object {
    const val NAME = "Foto"
    private const val PEDIDO = 4101
    private const val PEDIDO_SALVAR = 4103
    private const val PEDIDO_QR = 4104
    private const val ESPERA_MS = 20_000
    private const val LADO_MAIOR = 2000
    private const val QUALIDADE = 85
    private val DADOS =
        listOf(
            ExifInterface.TAG_DATETIME,
            ExifInterface.TAG_DATETIME_ORIGINAL,
            ExifInterface.TAG_DATETIME_DIGITIZED,
            ExifInterface.TAG_MAKE,
            ExifInterface.TAG_MODEL,
            ExifInterface.TAG_EXPOSURE_TIME,
            ExifInterface.TAG_F_NUMBER,
            ExifInterface.TAG_ISO_SPEED_RATINGS,
            ExifInterface.TAG_FOCAL_LENGTH,
        )
  }
}
