package br.eng.vdcstudio.pavitrack.campo

import android.annotation.SuppressLint
import android.app.Activity
import android.app.KeyguardManager
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.location.LocationManager
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.UUID

/** Id novo, posição e bloqueio de tela. A posição vem do satélite (GPS), que funciona sem sinal de celular; não usa serviço do Google. */
class AparelhoModule(private val contexto: ReactApplicationContext) : NativeAparelhoSpec(contexto) {

  private val tranca = contexto.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
  private var esperando: Promise? = null

  init {
    contexto.addActivityEventListener(
        object : BaseActivityEventListener() {
          override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != PEDIDO) return
            esperando?.resolve(resultCode == Activity.RESULT_OK)
            esperando = null
          }
        }
    )
  }

  override fun getName() = NAME

  override fun temBloqueio(): Boolean = tranca.isDeviceSecure

  // A tela é a do próprio Android e aceita digital, rosto ou PIN. O substituto dela exige biblioteca nova ou Android 11.
  @Suppress("DEPRECATION")
  override fun desbloquear(promise: Promise) {
    try {
      val tela = checkNotNull(contexto.currentActivity) { "Aplicativo sem tela" }
      val pedido = checkNotNull(tranca.createConfirmDeviceCredentialIntent("PaviTrack.Studio Campo", null)) { "Celular sem bloqueio" }
      esperando?.resolve(false)
      esperando = promise
      tela.startActivityForResult(pedido, PEDIDO)
    } catch (e: Exception) {
      esperando = null
      promise.reject("BLOQUEIO", e)
    }
  }

  override fun configurarBloqueio(promise: Promise) {
    try {
      contexto.startActivity(Intent(DevicePolicyManager.ACTION_SET_NEW_PASSWORD).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("AJUSTES", e)
    }
  }

  override fun novoId(): String = UUID.randomUUID().toString()

  // A tela pede a permissão antes; sem ela, o Android lança SecurityException e a promessa falha.
  @SuppressLint("MissingPermission")
  override fun posicao(promise: Promise) {
    try {
      val local = contexto.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      if (!local.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        promise.reject("DESLIGADA", "Localização desligada no aparelho")
        return
      }
      LocationManagerCompat.getCurrentLocation(
          local,
          LocationManager.GPS_PROVIDER,
          null as CancellationSignal?,
          ContextCompat.getMainExecutor(contexto),
      ) { p ->
        promise.resolve(
            p?.let {
              Arguments.createMap().apply {
                putDouble("latitude", it.latitude)
                putDouble("longitude", it.longitude)
                putDouble("precisaoM", it.accuracy.toDouble())
              }
            }
        )
      }
    } catch (e: Exception) {
      promise.reject("POSICAO", e)
    }
  }

  companion object {
    const val NAME = "Aparelho"
    private const val PEDIDO = 4102
  }
}
