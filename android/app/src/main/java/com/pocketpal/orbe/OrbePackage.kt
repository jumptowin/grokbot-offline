package com.pocketpal.orbe

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class OrbePackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
    return if (name == OrbeExtrasModule.NAME) OrbeExtrasModule(reactContext) else null
  }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    return ReactModuleInfoProvider {
      mapOf(
        OrbeExtrasModule.NAME to ReactModuleInfo(
          OrbeExtrasModule.NAME,
          OrbeExtrasModule.NAME,
          false,
          false,
          false,
          false,
          false,
        ),
      )
    }
  }
}
