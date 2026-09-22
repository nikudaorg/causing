package app.causing.sync

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import java.time.Duration
import java.time.Instant

object Permissions {
    val read: Set<String> = setOf(
        HealthPermission.getReadPermission(HeartRateRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
        HealthPermission.getReadPermission(OxygenSaturationRecord::class),
    )
    val background: String = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
    val history: String = HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY
}

/**
 * One sync: ask the backend where each stream ends, read everything newer from
 * Health Connect (with a day of overlap so late-arriving samples are corrected),
 * and push it in batches. Safe to run repeatedly; the backend upserts.
 */
object Sync {
    private const val FIRST_SYNC_DAYS = 30L
    private const val OVERLAP_HOURS = 24L
    private const val BATCH = 4000

    data class Report(val samples: Int, val sessions: Int, val perKind: Map<String, Int>)

    suspend fun run(context: Context): Report {
        val settings = Settings(context)
        require(settings.isConfigured) { "Enter the Convex site URL and passphrase first." }
        val client = HealthConnectClient.getOrCreate(context)
        val granted = client.permissionController.getGrantedPermissions()
        require(granted.containsAll(Permissions.read)) { "Health Connect access has not been granted." }

        val reader = HealthReader(client)
        val uploader = Uploader(settings.siteUrl, settings.passphrase)
        val now = Instant.now()
        val cursor = uploader.cursor()
        fun since(kind: String): Instant {
            val last = cursor[kind]
            return if (last == null) now.minus(Duration.ofDays(FIRST_SYNC_DAYS)) else Instant.ofEpochMilli(last).minus(Duration.ofHours(OVERLAP_HOURS))
        }

        val samples = ArrayList<Sample>()
        val perKind = LinkedHashMap<String, Int>()
        fun add(kind: String, list: List<Sample>) {
            samples.addAll(list)
            perKind[kind] = list.size
        }
        add("heartRate", reader.heartRate(since("heartRate"), now))
        add("hrv", reader.hrv(since("hrv"), now))
        add("spo2", reader.spo2(since("spo2"), now))
        add("steps", reader.steps(since("steps"), now))
        val sessions = reader.sleep(since("sleepSession").minus(Duration.ofDays(1)), now)
        perKind["sleepSession"] = sessions.size

        var pushedSamples = 0
        var pushedSessions = 0
        val name = settings.effectiveDeviceName()
        val chunks = samples.chunked(BATCH)
        if (chunks.isEmpty()) {
            val r = uploader.push(name, emptyList(), sessions, now.toEpochMilli())
            pushedSessions += r.sessions
        } else {
            chunks.forEachIndexed { i, chunk ->
                val r = uploader.push(name, chunk, if (i == 0) sessions else emptyList(), now.toEpochMilli())
                pushedSamples += r.samples
                pushedSessions += r.sessions
            }
        }
        settings.lastSyncAt = now.toEpochMilli()
        return Report(pushedSamples, pushedSessions, perKind)
    }
}
