package br.eng.vdcstudio.pavitrack.campo

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class CofrePackage : BaseReactPackage() {

  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    when (name) {
      CofreModule.NAME -> CofreModule(reactContext)
      AparelhoModule.NAME -> AparelhoModule(reactContext)
      FotoModule.NAME -> FotoModule(reactContext)
      ImpressoraModule.NAME -> ImpressoraModule(reactContext)
      else -> null
    }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    listOf(CofreModule.NAME, AparelhoModule.NAME, FotoModule.NAME, ImpressoraModule.NAME).associateWith {
      ReactModuleInfo(
        name = it,
        className = it,
        canOverrideExistingModule = false,
        needsEagerInit = false,
        isCxxModule = false,
        isTurboModule = true,
      )
    }
  }
}
