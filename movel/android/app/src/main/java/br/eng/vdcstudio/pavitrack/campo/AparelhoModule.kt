package br.eng.vdcstudio.pavitrack.campo

import android.annotation.SuppressLint
import android.content.Context
import android.location.LocationManager
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.UUID

/** Id novo e posição. A posição vem do satélite (GPS), que funciona sem sinal de celular; não usa serviço do Google. */
class AparelhoModule(private val contexto: ReactApplicationContext) : NativeAparelhoSpec(contexto) {

  override fun getName() = NAME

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
  }
}
