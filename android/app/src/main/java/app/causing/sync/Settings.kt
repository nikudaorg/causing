package app.causing.sync

import android.content.Context
import android.os.Build

/** Persisted configuration and last-sync status. Plain SharedPreferences; single user, single phone. */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("causing-sync", Context.MODE_PRIVATE)

    var siteUrl: String
        get() = prefs.getString("siteUrl", "") ?: ""
        set(v) = prefs.edit().putString("siteUrl", v.trim().trimEnd('/')).apply()

    var passphrase: String
        get() = prefs.getString("passphrase", "") ?: ""
        set(v) = prefs.edit().putString("passphrase", v).apply()

    var deviceName: String
        get() = prefs.getString("deviceName", "") ?: ""
        set(v) = prefs.edit().putString("deviceName", v.trim()).apply()

    var backgroundEnabled: Boolean
        get() = prefs.getBoolean("background", false)
        set(v) = prefs.edit().putBoolean("background", v).apply()

    var lastStatus: String
        get() = prefs.getString("lastStatus", "") ?: ""
        set(v) = prefs.edit().putString("lastStatus", v).apply()

    var lastSyncAt: Long
        get() = prefs.getLong("lastSyncAt", 0L)
        set(v) = prefs.edit().putLong("lastSyncAt", v).apply()

    val isConfigured: Boolean get() = siteUrl.startsWith("https://") && passphrase.isNotEmpty()

    fun effectiveDeviceName(): String = deviceName.ifBlank { "${Build.MANUFACTURER} ${Build.MODEL}".trim() }
}
