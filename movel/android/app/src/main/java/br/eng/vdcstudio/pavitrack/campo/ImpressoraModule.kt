package br.eng.vdcstudio.pavitrack.campo

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.UUID
import kotlin.concurrent.thread

/**
 * Impressora portátil de 58 mm por Bluetooth. Só enxerga o que já foi pareado nos ajustes do Android: o aplicativo não procura
 * aparelhos em volta e não pede a permissão para isso.
 */
// A tela pede a permissão antes; sem ela, o Android lança SecurityException, que vira o código PERMISSAO.
@SuppressLint("MissingPermission")
class ImpressoraModule(private val contexto: ReactApplicationContext) : NativeImpressoraSpec(contexto) {

  private val desenho = DesenhoEtiqueta(contexto)

  override fun getName() = NAME

  override fun listar(promise: Promise) = responder(promise) {
    val pareados = ligado().bondedDevices.filter { it.type != BluetoothDevice.DEVICE_TYPE_LE }
    Arguments.createArray().apply {
      // As que se declaram impressora vêm primeiro; as baratas nem sempre se declaram, e por isso as outras também aparecem.
      pareados.sortedWith(compareBy({ it.bluetoothClass?.majorDeviceClass != BluetoothClass.Device.Major.IMAGING }, { it.name.orEmpty() })).forEach {
        pushMap(
            Arguments.createMap().apply {
              putString("nome", it.name ?: it.address)
              putString("endereco", it.address)
            }
        )
      }
    }
  }

  override fun desenhar(etiqueta: ReadableMap, promise: Promise) = responder(promise) {
    val png = ByteArrayOutputStream().also { desenho.desenhar(etiqueta).compress(Bitmap.CompressFormat.PNG, 100, it) }
    "data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)
  }

  override fun imprimir(endereco: String, etiqueta: ReadableMap, promise: Promise) = responder(promise) {
    val dados = desenho.desenhar(etiqueta).let { e -> EscPos.imagem(e.width, e.height) { x, y -> e.getPixel(x, y) == Color.BLACK } }
    ligado().getRemoteDevice(endereco).createRfcommSocketToServiceRecord(PORTA_SERIAL).use { porta ->
      try {
        porta.connect()
      } catch (e: IOException) {
        throw EscPos.Recusa("CONEXAO")
      }
      EscPos.enviar(porta.inputStream, porta.outputStream, dados)
      // Fechar logo depois de escrever corta a etiqueta no meio: a impressora ainda está recebendo.
      Thread.sleep(ESPERA_FIM_MS)
    }
    null
  }

  private fun ligado(): BluetoothAdapter {
    val radio = (contexto.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter ?: throw EscPos.Recusa("SEM_BLUETOOTH")
    if (!radio.isEnabled) throw EscPos.Recusa("DESLIGADO")
    return radio
  }

  /** Fora da fila dos outros módulos: a conexão pode levar mais de dez segundos. */
  private fun responder(promise: Promise, fazer: () -> Any?) {
    thread {
      try {
        promise.resolve(fazer())
      } catch (e: EscPos.Recusa) {
        promise.reject(e.motivo, e)
      } catch (e: SecurityException) {
        promise.reject("PERMISSAO", e)
      } catch (e: Exception) {
        promise.reject("IMPRESSAO", e)
      }
    }
  }

  companion object {
    const val NAME = "Impressora"
    /** Perfil de porta serial, o que as impressoras de recibo oferecem. */
    private val PORTA_SERIAL = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private const val ESPERA_FIM_MS = 2_500L
  }
}
