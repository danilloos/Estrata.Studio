package br.eng.vdcstudio.pavitrack.campo

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Cofre do aparelho: um texto por chave, cifrado (AES-256-GCM) com uma chave que nasce e fica no Android Keystore.
 * O arquivo é privado do aplicativo e não entra na cópia de segurança do Android (`allowBackup="false"`).
 */
class CofreModule(contexto: ReactApplicationContext) : NativeCofreSpec(contexto) {

  private val guarda = contexto.getSharedPreferences("cofre", Context.MODE_PRIVATE)

  override fun getName() = NAME

  override fun ler(chave: String, promise: Promise) {
    val guardado = guarda.getString(chave, null)
    // Chave do aparelho perdida ou valor corrompido: não há o que recuperar, a pessoa entra de novo.
    promise.resolve(guardado?.let { runCatching { decifrar(it) }.getOrNull() })
  }

  override fun gravar(chave: String, valor: String, promise: Promise) = responder(promise) {
    check(guarda.edit().putString(chave, cifrar(valor)).commit()) { "Gravação recusada pelo aparelho" }
  }

  override fun apagar(chave: String, promise: Promise) = responder(promise) {
    check(guarda.edit().remove(chave).commit()) { "Gravação recusada pelo aparelho" }
  }

  private fun responder(promise: Promise, fazer: () -> Unit) {
    try {
      fazer()
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("COFRE", e)
    }
  }

  private fun cifrar(texto: String): String {
    val cifra = Cipher.getInstance(CIFRA).apply { init(Cipher.ENCRYPT_MODE, segredo()) }
    return Base64.encodeToString(cifra.iv + cifra.doFinal(texto.toByteArray()), Base64.NO_WRAP)
  }

  private fun decifrar(guardado: String): String {
    val bytes = Base64.decode(guardado, Base64.NO_WRAP)
    val cifra = Cipher.getInstance(CIFRA)
    cifra.init(Cipher.DECRYPT_MODE, segredo(), GCMParameterSpec(128, bytes, 0, TAMANHO_IV))
    return String(cifra.doFinal(bytes, TAMANHO_IV, bytes.size - TAMANHO_IV))
  }

  @Synchronized
  private fun segredo(): SecretKey {
    val cofre = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (cofre.getKey(NAME, null) as? SecretKey)?.let { return it }
    val uso = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(
        KeyGenParameterSpec.Builder(NAME, uso)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .build()
      )
      generateKey()
    }
  }

  companion object {
    const val NAME = "Cofre"
    private const val CIFRA = "AES/GCM/NoPadding"
    private const val TAMANHO_IV = 12
  }
}
