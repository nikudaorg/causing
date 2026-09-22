package app.causing.sync

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContract
import androidx.appcompat.app.AppCompatActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import app.causing.sync.databinding.ActivityMainBinding
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMainBinding
    private lateinit var settings: Settings

    private val requestPermissions = registerForActivityResult(permissionContract()) { granted ->
        lifecycleScope.launch { refreshStatus(if (granted.containsAll(Permissions.read)) "Health Connect access granted." else "Some permissions were not granted: ${Permissions.read - granted}") }
    }

    private fun permissionContract(): ActivityResultContract<Set<String>, Set<String>> = PermissionController.createRequestPermissionResultContract()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        settings = Settings(this)

        binding.siteUrl.setText(settings.siteUrl)
        binding.passphrase.setText(settings.passphrase)
        binding.deviceName.setText(settings.deviceName)
        binding.background.isChecked = settings.backgroundEnabled

        if (intent?.action == "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" || intent?.action == Intent.ACTION_VIEW_PERMISSION_USAGE) {
            binding.subtitle.text = getString(R.string.rationale)
        }

        val status = HealthConnectClient.getSdkStatus(this)
        if (status != HealthConnectClient.SDK_AVAILABLE) {
            binding.hcMissing.visibility = android.view.View.VISIBLE
            binding.openStore.visibility = android.view.View.VISIBLE
            binding.grant.isEnabled = false
            binding.syncNow.isEnabled = false
            binding.openStore.setOnClickListener {
                val uri = Uri.parse("market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding")
                startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending").putExtra("overlay", true).putExtra("callerId", packageName))
            }
        }

        binding.save.setOnClickListener {
            settings.siteUrl = binding.siteUrl.text?.toString() ?: ""
            settings.passphrase = binding.passphrase.text?.toString() ?: ""
            settings.deviceName = binding.deviceName.text?.toString() ?: ""
            lifecycleScope.launch { refreshStatus(if (settings.isConfigured) "Saved." else "The site URL must start with https:// and the passphrase must not be empty.") }
        }

        binding.grant.setOnClickListener {
            lifecycleScope.launch {
                val client = HealthConnectClient.getOrCreate(this@MainActivity)
                val wanted = HashSet(Permissions.read)
                val features = client.features
                if (features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE) wanted.add(Permissions.background)
                if (features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_HISTORY) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE) wanted.add(Permissions.history)
                requestPermissions.launch(wanted)
            }
        }

        binding.syncNow.setOnClickListener {
            binding.syncNow.isEnabled = false
            lifecycleScope.launch {
                try {
                    val report = Sync.run(this@MainActivity)
                    val detail = report.perKind.entries.joinToString(", ") { "${it.key} ${it.value}" }
                    settings.lastStatus = "${SyncWorker.stamp()} pushed ${report.samples} samples, ${report.sessions} sessions ($detail)"
                } catch (e: Exception) {
                    settings.lastStatus = "${SyncWorker.stamp()} failed: ${e.message}"
                } finally {
                    binding.syncNow.isEnabled = true
                    refreshStatus(null)
                }
            }
        }

        binding.background.setOnCheckedChangeListener { _, checked ->
            settings.backgroundEnabled = checked
            if (checked) SyncWorker.schedule(this) else SyncWorker.cancel(this)
        }

        lifecycleScope.launch { refreshStatus(null) }
    }

    override fun onResume() {
        super.onResume()
        lifecycleScope.launch { refreshStatus(null) }
    }

    private suspend fun refreshStatus(message: String?) {
        val lines = ArrayList<String>()
        if (message != null) lines.add(message)
        if (HealthConnectClient.getSdkStatus(this) == HealthConnectClient.SDK_AVAILABLE) {
            val granted = HealthConnectClient.getOrCreate(this).permissionController.getGrantedPermissions()
            val readOk = granted.containsAll(Permissions.read)
            lines.add("Read access: " + if (readOk) "granted" else "missing")
            lines.add("Background reads: " + if (granted.contains(Permissions.background)) "granted" else "not granted (sync runs when the app is open)")
            lines.add("History beyond 30 days: " + if (granted.contains(Permissions.history)) "granted" else "not granted")
        }
        lines.add("Backend: " + if (settings.isConfigured) settings.siteUrl else "not configured")
        if (settings.lastStatus.isNotEmpty()) lines.add(settings.lastStatus)
        binding.status.text = lines.joinToString("\n")
    }
}
