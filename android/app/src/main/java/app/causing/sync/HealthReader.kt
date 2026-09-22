package app.causing.sync

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Instant
import kotlin.reflect.KClass

/** One 5-minute bucket of a continuous stream. */
data class Sample(val kind: String, val bucketStart: Long, val value: Double, val count: Int)

/** One sleep session. */
data class Session(val externalId: String, val kind: String, val start: Long, val end: Long, val note: String?)

const val BUCKET_MS = 5 * 60_000L

/** Reads Health Connect records and reduces them to Causing's shapes. */
class HealthReader(private val client: HealthConnectClient) {

    private suspend fun <T : Record> readAll(type: KClass<T>, start: Instant, end: Instant): List<T> {
        val out = ArrayList<T>()
        var token: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(recordType = type, timeRangeFilter = TimeRangeFilter.between(start, end), pageSize = 1000, pageToken = token)
            )
            out.addAll(response.records)
            token = response.pageToken
        } while (token != null)
        return out
    }

    private class Acc {
        var sum = 0.0
        var count = 0
    }

    private fun bucketOf(t: Instant): Long = (t.toEpochMilli() / BUCKET_MS) * BUCKET_MS

    private fun means(kind: String, points: Sequence<Pair<Instant, Double>>): List<Sample> {
        val acc = HashMap<Long, Acc>()
        for ((t, v) in points) {
            val a = acc.getOrPut(bucketOf(t)) { Acc() }
            a.sum += v
            a.count += 1
        }
        return acc.entries.sortedBy { it.key }.map { (b, a) -> Sample(kind, b, a.sum / a.count, a.count) }
    }

    suspend fun heartRate(start: Instant, end: Instant): List<Sample> {
        val records = readAll(HeartRateRecord::class, start, end)
        return means("heartRate", records.asSequence().flatMap { r -> r.samples.asSequence().map { s -> s.time to s.beatsPerMinute.toDouble() } })
    }

    suspend fun hrv(start: Instant, end: Instant): List<Sample> {
        val records = readAll(HeartRateVariabilityRmssdRecord::class, start, end)
        return means("hrv", records.asSequence().map { it.time to it.heartRateVariabilityMillis })
    }

    suspend fun spo2(start: Instant, end: Instant): List<Sample> {
        val records = readAll(OxygenSaturationRecord::class, start, end)
        return means("spo2", records.asSequence().map { it.time to it.percentage.value })
    }

    /** Steps are intervals with a count; spread each proportionally over the buckets it overlaps, then sum. */
    suspend fun steps(start: Instant, end: Instant): List<Sample> {
        val records = readAll(StepsRecord::class, start, end)
        val sums = HashMap<Long, Double>()
        for (r in records) {
            val s = r.startTime.toEpochMilli()
            val e = r.endTime.toEpochMilli()
            if (e <= s || r.count <= 0) continue
            var b = (s / BUCKET_MS) * BUCKET_MS
            while (b < e) {
                val overlap = (minOf(e, b + BUCKET_MS) - maxOf(s, b)).toDouble() / (e - s)
                sums[b] = (sums[b] ?: 0.0) + r.count * overlap
                b += BUCKET_MS
            }
        }
        return sums.entries.sortedBy { it.key }.map { (b, v) -> Sample("steps", b, Math.round(v).toDouble(), 1) }
    }

    suspend fun sleep(start: Instant, end: Instant): List<Session> {
        val records = readAll(SleepSessionRecord::class, start, end)
        return records.map { r ->
            val byStage = HashMap<Int, Long>()
            for (st in r.stages) {
                val ms = st.endTime.toEpochMilli() - st.startTime.toEpochMilli()
                byStage[st.stage] = (byStage[st.stage] ?: 0L) + ms
            }
            val parts = ArrayList<String>()
            fun add(label: String, stage: Int) {
                val ms = byStage[stage] ?: return
                if (ms > 0) parts.add("$label ${formatDuration(ms)}")
            }
            add("deep", SleepSessionRecord.STAGE_TYPE_DEEP)
            add("light", SleepSessionRecord.STAGE_TYPE_LIGHT)
            add("rem", SleepSessionRecord.STAGE_TYPE_REM)
            add("awake", SleepSessionRecord.STAGE_TYPE_AWAKE)
            Session(
                externalId = "hc:" + r.metadata.id,
                kind = "sleepSession",
                start = r.startTime.toEpochMilli(),
                end = r.endTime.toEpochMilli(),
                note = if (parts.isEmpty()) null else parts.joinToString(" · ")
            )
        }
    }

    private fun formatDuration(ms: Long): String {
        val min = ms / 60_000
        return if (min < 60) "${min}m" else "${min / 60}h${(min % 60).toString().padStart(2, '0')}"
    }
}
