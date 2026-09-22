package app.causing.sync

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Talks to the Convex HTTP endpoints. Bearer token is the app passphrase. */
class Uploader(private val siteUrl: String, private val passphrase: String) {

    class HttpError(val code: Int, message: String) : IOException("HTTP $code: $message")

    /** Latest covered time per stream (epoch ms), or empty when nothing was pushed yet. */
    suspend fun cursor(): Map<String, Long> = withContext(Dispatchers.IO) {
        val body = request("GET", "/ingest/cursor", null)
        val obj = JSONObject(body)
        val out = HashMap<String, Long>()
        for (key in obj.keys()) out[key] = obj.getLong(key)
        out
    }

    data class Result(val samples: Int, val sessions: Int)

    suspend fun push(deviceName: String, samples: List<Sample>, sessions: List<Session>, coveredUntil: Long): Result =
        withContext(Dispatchers.IO) {
            val payload = JSONObject()
                .put("deviceName", deviceName)
                .put("coveredUntil", coveredUntil)
                .put("samples", JSONArray().apply {
                    for (s in samples) put(JSONObject().put("kind", s.kind).put("bucketStart", s.bucketStart).put("value", s.value).put("count", s.count))
                })
                .put("sessions", JSONArray().apply {
                    for (s in sessions) put(
                        JSONObject().put("externalId", s.externalId).put("kind", s.kind).put("start", s.start).put("end", s.end).apply {
                            if (s.note != null) put("note", s.note)
                        }
                    )
                })
            val body = request("POST", "/ingest", payload.toString())
            val obj = JSONObject(body)
            Result(obj.optInt("samples", 0), obj.optInt("sessions", 0))
        }

    private fun request(method: String, path: String, body: String?): String {
        val conn = URL(siteUrl + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 15_000
            conn.readTimeout = 60_000
            conn.setRequestProperty("Authorization", "Bearer $passphrase")
            conn.setRequestProperty("Accept", "application/json")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) throw HttpError(code, text.take(200))
            return text
        } finally {
            conn.disconnect()
        }
    }
}
