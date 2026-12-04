package com.ofln

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule

class BuildFlavorModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "BuildFlavor"

  override fun getConstants(): Map<String, Any> =
      mapOf("IS_FOSS_BUILD" to BuildConfig.IS_FOSS_BUILD)
}
