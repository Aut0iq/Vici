package expo.modules.audioroute

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AudioRouteModule : Module() {
  private var deviceCallback: AudioDeviceCallback? = null
  private var skipFirstCallback = true
  private val handler = Handler(Looper.getMainLooper())

  private val audioManager: AudioManager?
    get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private fun isExternal(type: Int): Boolean = when (type) {
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
    AudioDeviceInfo.TYPE_WIRED_HEADSET,
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_USB_HEADSET,
    AudioDeviceInfo.TYPE_USB_DEVICE -> true
    else -> false
  }

  private fun typeName(type: Int): String = when (type) {
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "bluetooth"
    AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE -> "usb"
    else -> "wired"
  }

  private fun startSystemScreen(intent: Intent): Boolean {
    val activity = appContext.currentActivity
    val context = activity ?: appContext.reactContext ?: return false
    if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return try {
      context.startActivity(intent)
      true
    } catch (error: Throwable) {
      false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AudioRoute")

    Events("onDeviceConnected")

    AsyncFunction("isIgnoringBatteryOptimizations") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
      power?.isIgnoringBatteryOptimizations(context.packageName) ?: false
    }

    AsyncFunction("openBatteryOptimizationSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val fallbacks = listOf(
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.fromParts("package", context.packageName, null)
        )
      )
      fallbacks.any { startSystemScreen(it) }
    }

    Function("setPlayOnConnect") { enabled: Boolean ->
      appContext.reactContext?.let { Headphones.setEnabled(it, enabled) }
    }

    AsyncFunction("isExternalConnected") {
      if (audioManager?.mode != AudioManager.MODE_NORMAL) return@AsyncFunction false
      val devices = audioManager?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      devices?.any { isExternal(it.type) } ?: false
    }

    OnStartObserving {
      val manager = audioManager ?: return@OnStartObserving
      skipFirstCallback = true
      val callback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
          if (skipFirstCallback) {
            skipFirstCallback = false
            return
          }
          if (manager.mode != AudioManager.MODE_NORMAL) return
          val device = addedDevices?.firstOrNull { isExternal(it.type) } ?: return
          val context = appContext.reactContext
          if (typeName(device.type) == "bluetooth" && context != null &&
            Headphones.isEnabled(context) && Headphones.canReceive(context)) return
          sendEvent(
            "onDeviceConnected",
            mapOf(
              "type" to typeName(device.type),
              "name" to (device.productName?.toString() ?: "")
            )
          )
        }
      }
      manager.registerAudioDeviceCallback(callback, handler)
      deviceCallback = callback
    }

    OnStopObserving {
      deviceCallback?.let { audioManager?.unregisterAudioDeviceCallback(it) }
      deviceCallback = null
    }
  }
}
