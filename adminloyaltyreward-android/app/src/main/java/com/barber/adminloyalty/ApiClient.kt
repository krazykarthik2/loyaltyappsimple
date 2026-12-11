package com.barber.adminloyalty

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object ApiClient {
    const val BASE_URL = "http://barberloyalty.local:3000"
    var token: String = ""

    suspend fun request(path: String, method: String = "GET", body: JSONObject? = null): String =
        withContext(Dispatchers.IO) {
            val conn = (URL("$BASE_URL$path").openConnection() as HttpURLConnection).apply {
                requestMethod = method
                setRequestProperty("Content-Type", "application/json")
                if (token.isNotEmpty()) setRequestProperty("Authorization", "Bearer $token")
                doInput = true
                if (body != null) {
                    doOutput = true
                    outputStream.use { it.write(body.toString().toByteArray()) }
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.readText() ?: "{}"
            if (code !in 200..299) {
                val err = runCatching { JSONObject(text).optString("error", "Request failed") }.getOrDefault("Request failed")
                throw RuntimeException(err)
            }
            text
        }

    suspend fun getJson(path: String) = JSONObject(request(path))
    suspend fun getArray(path: String) = JSONArray(request(path))
    suspend fun postJson(path: String, body: JSONObject? = null) = JSONObject(request(path, "POST", body))
}
