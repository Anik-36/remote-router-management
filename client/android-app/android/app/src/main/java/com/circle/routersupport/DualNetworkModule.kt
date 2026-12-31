package com.circle.routersupport

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings
import android.telephony.TelephonyManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

class DualNetworkModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private data class ScannedDevice(
        val ip: String,
        val mac: String,
        val method: String,
        val role: String,
        val rttMs: Double
    )

    private val cm = reactContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    private val wifiMgr = reactContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private val ioPool = Executors.newCachedThreadPool()
    private val cellSendPool = Executors.newSingleThreadExecutor()

    @Volatile
    private var cellularNetwork: Network? = null
    private var cellularCallback: ConnectivityManager.NetworkCallback? = null

    private val cellSocketRunning = AtomicBoolean(false)
    private val cellSidRef = AtomicReference<String?>(null)
    private val cellBaseUrlRef = AtomicReference<String?>(null)
    private val activePollConnRef = AtomicReference<HttpURLConnection?>(null)

    override fun getName(): String = "DualNetworkModule"

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for React Native NativeEventEmitter
    }

    override fun invalidate() {
        stopCellularSocketInternal()
        releaseCellularInternal()
        ioPool.shutdownNow()
        cellSendPool.shutdownNow()
        super.invalidate()
    }

    private fun emitSocketEvent(map: com.facebook.react.bridge.WritableMap) {
        try {
            if (reactContext.hasActiveReactInstance()) {
                reactContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("DualNetSocketEvent", map)
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseCellularInternal() {
        val cb = cellularCallback
        if (cb != null) {
            try {
                cm.unregisterNetworkCallback(cb)
            } catch (_: Exception) {
            }
            cellularCallback = null
        }
        cellularNetwork = null
    }

    private fun findNetworkByTransport(transport: Int): Network? {
        if (transport == NetworkCapabilities.TRANSPORT_CELLULAR && cellularNetwork != null) {
            return cellularNetwork
        }
        return cm.allNetworks.firstOrNull { net ->
            val caps = cm.getNetworkCapabilities(net)
            caps != null && caps.hasTransport(transport)
        }
    }

    private fun ensureCellularNetwork(waitMs: Long = 3500): Network? {
        val existing = findNetworkByTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
        if (existing != null) {
            cellularNetwork = existing
            return existing
        }

        releaseCellularInternal()
        val readyLatch = CountDownLatch(1)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                cellularNetwork = network
                readyLatch.countDown()
            }

            override fun onLost(network: Network) {
                if (cellularNetwork == network) {
                    cellularNetwork = null
                }
            }
        }

        return try {
            val req = NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cellularCallback = callback
            cm.requestNetwork(req, callback)
            readyLatch.await(waitMs, TimeUnit.MILLISECONDS)
            findNetworkByTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
        } catch (_: Exception) {
            null
        }
    }

    private fun isMobileDataSettingOn(): Boolean {
        val resolver = reactContext.contentResolver
        val keys = listOf("mobile_data", "mobile_data0", "mobile_data1", "mobile_data2")
        for (k in keys) {
            try {
                if (Settings.Global.getInt(resolver, k, 0) == 1) return true
            } catch (_: Exception) {
            }
        }
        return false
    }

    private fun isSimReady(): Boolean {
        return try {
            tm?.simState == TelephonyManager.SIM_STATE_READY
        } catch (_: Exception) {
            false
        }
    }

    private fun extractGatewayIp(props: LinkProperties?): String? {
        if (props == null) return null
        return props.routes
            .firstOrNull { route ->
                route.destination.prefixLength == 0 &&
                    route.gateway != null &&
                    route.gateway is Inet4Address
            }
            ?.gateway
            ?.hostAddress
    }

    private fun extractWifiIpv4(props: LinkProperties?): String? {
        if (props == null) return null
        return props.linkAddresses
            .map { it.address }
            .firstOrNull { it is Inet4Address && !it.isLoopbackAddress }
            ?.hostAddress
    }

    private fun extractWifiBandInfo(wifiCaps: NetworkCapabilities?): Triple<Int, String, Int> {
        return try {
            val info: WifiInfo? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                (wifiCaps?.transportInfo as? WifiInfo) ?: @Suppress("DEPRECATION") wifiMgr?.connectionInfo
            } else {
                @Suppress("DEPRECATION") wifiMgr?.connectionInfo
            }
            val freq = info?.frequency ?: -1
            val linkSpeed = info?.linkSpeed ?: -1
            val band = when (freq) {
                in 2400..2500 -> "2.4 GHz"
                in 5000..5900 -> "5 GHz"
                in 5925..7125 -> "6 GHz"
                else -> "Unknown"
            }
            Triple(freq, band, linkSpeed)
        } catch (_: Exception) {
            Triple(-1, "Unknown", -1)
        }
    }

    private fun isPrivateLanHost(urlStr: String): Boolean {
        return try {
            val host = URL(urlStr).host
            host == "localhost" ||
                host.startsWith("127.") ||
                host.startsWith("192.168.") ||
                host.startsWith("10.") ||
                Regex("^172\\.(1[6-9]|2[0-9]|3[0-1])\\.").containsMatchIn(host)
        } catch (_: Exception) {
            false
        }
    }

    private fun postCellularPacketSync(cellNet: Network, baseUrl: String, sid: String, body: String): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("$baseUrl/socket.io/?EIO=4&transport=polling&sid=$sid")
            conn = cellNet.openConnection(url) as HttpURLConnection
            conn.requestMethod = "POST"
            conn.connectTimeout = 8000
            conn.readTimeout = 12000
            conn.doOutput = true
            conn.useCaches = false
            conn.setRequestProperty("Content-Type", "text/plain;charset=UTF-8")
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(body)
                writer.flush()
            }
            val code = conn.responseCode
            try {
                conn.inputStream.use { it.readBytes() }
            } catch (_: Exception) {
                try {
                    conn.errorStream?.use { it.readBytes() }
                } catch (_: Exception) {
                }
            }
            code in 200..299
        } catch (_: Exception) {
            false
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    private fun stopCellularSocketInternal() {
        cellSocketRunning.set(false)
        cellSidRef.set(null)
        cellBaseUrlRef.set(null)
        try {
            activePollConnRef.getAndSet(null)?.disconnect()
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun startCellularSocket(serverUrl: String, promise: Promise) {
        val cleanBase = serverUrl.trim().trimEnd('/')
        if (isPrivateLanHost(cleanBase)) {
            promise.resolve(Arguments.createMap().apply {
                putBoolean("ok", false)
                putString("error", "PRIVATE_URL_UNREACHABLE_VIA_CELLULAR")
            })
            return
        }

        stopCellularSocketInternal()

        ioPool.execute {
            val cellNet = ensureCellularNetwork(4000)
            if (cellNet == null) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("error", "CELLULAR_NETWORK_NOT_READY")
                })
                return@execute
            }

            var handshakeConn: HttpURLConnection? = null
            try {
                val url = URL("$cleanBase/socket.io/?EIO=4&transport=polling&t=${System.currentTimeMillis()}")
                handshakeConn = cellNet.openConnection(url) as HttpURLConnection
                handshakeConn.requestMethod = "GET"
                handshakeConn.connectTimeout = 8000
                handshakeConn.readTimeout = 10000
                handshakeConn.useCaches = false

                val code = handshakeConn.responseCode
                if (code !in 200..299) {
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ok", false)
                        putString("error", "HANDSHAKE_HTTP_$code")
                    })
                    return@execute
                }

                val body = handshakeConn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                val firstPacket = body.split('\u001e').firstOrNull { it.startsWith("0") }
                    ?: throw IllegalStateException("INVALID_EIO_HANDSHAKE")
                val sid = JSONObject(firstPacket.substring(1)).getString("sid")

                val connectedNs = postCellularPacketSync(cellNet, cleanBase, sid, "40")
                if (!connectedNs) {
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ok", false)
                        putString("error", "NAMESPACE_CONNECT_FAILED")
                    })
                    return@execute
                }

                cellSidRef.set(sid)
                cellBaseUrlRef.set(cleanBase)
                cellSocketRunning.set(true)

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putString("sid", sid)
                    putString("transport", "CELLULAR_EIO_POLLING")
                })

                while (cellSocketRunning.get()) {
                    var pollConn: HttpURLConnection? = null
                    try {
                        val pollUrl = URL("$cleanBase/socket.io/?EIO=4&transport=polling&sid=$sid&t=${System.currentTimeMillis()}")
                        pollConn = cellNet.openConnection(pollUrl) as HttpURLConnection
                        pollConn.requestMethod = "GET"
                        pollConn.connectTimeout = 8000
                        pollConn.readTimeout = 35000
                        pollConn.useCaches = false
                        activePollConnRef.set(pollConn)

                        val pCode = pollConn.responseCode
                        if (pCode !in 200..299) {
                            throw IllegalStateException("POLL_HTTP_$pCode")
                        }

                        val raw = pollConn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                        val packets = raw.split('\u001e')
                        for (pkt in packets) {
                            if (pkt.isEmpty()) continue
                            when {
                                pkt == "2" -> {
                                    cellSendPool.execute {
                                        if (cellSocketRunning.get()) {
                                            postCellularPacketSync(cellNet, cleanBase, sid, "3")
                                        }
                                    }
                                }
                                pkt.startsWith("40") -> {
                                    emitSocketEvent(Arguments.createMap().apply {
                                        putString("type", "open")
                                        putString("sid", sid)
                                    })
                                }
                                pkt.startsWith("41") -> {
                                    stopCellularSocketInternal()
                                    emitSocketEvent(Arguments.createMap().apply {
                                        putString("type", "close")
                                        putString("reason", "server_disconnect")
                                    })
                                }
                                pkt.startsWith("42") -> {
                                    val arr = JSONArray(pkt.substring(2))
                                    val evtName = arr.optString(0, "")
                                    val payloadStr = if (arr.length() > 1) arr.opt(1)?.toString() ?: "null" else "null"
                                    emitSocketEvent(Arguments.createMap().apply {
                                        putString("type", "event")
                                        putString("event", evtName)
                                        putString("payload", payloadStr)
                                    })
                                }
                                pkt.startsWith("43") -> {
                                    val idx = pkt.indexOf('[')
                                    if (idx > 2) {
                                        val ackId = pkt.substring(2, idx).toIntOrNull() ?: -1
                                        val arr = JSONArray(pkt.substring(idx))
                                        val dataStr = if (arr.length() > 0) arr.opt(0)?.toString() ?: "null" else "null"
                                        emitSocketEvent(Arguments.createMap().apply {
                                            putString("type", "ack")
                                            putInt("ackId", ackId)
                                            putString("payload", dataStr)
                                        })
                                    }
                                }
                            }
                        }
                    } catch (e: Exception) {
                        if (cellSocketRunning.get()) {
                            stopCellularSocketInternal()
                            emitSocketEvent(Arguments.createMap().apply {
                                putString("type", "error")
                                putString("message", e.message ?: "CELLULAR_POLL_ERROR")
                            })
                            emitSocketEvent(Arguments.createMap().apply {
                                putString("type", "close")
                                putString("reason", e.message ?: "poll_error")
                            })
                        }
                        break
                    } finally {
                        try {
                            pollConn?.disconnect()
                        } catch (_: Exception) {
                        }
                        activePollConnRef.compareAndSet(pollConn, null)
                    }
                }
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("error", e.message ?: "CELLULAR_SOCKET_START_FAILED")
                })
            } finally {
                try {
                    handshakeConn?.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    @ReactMethod
    fun sendCellularPacket(packet: String, promise: Promise) {
        val sid = cellSidRef.get()
        val baseUrl = cellBaseUrlRef.get()
        val cellNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
        if (!cellSocketRunning.get() || sid == null || baseUrl == null || cellNet == null) {
            promise.resolve(false)
            return
        }
        cellSendPool.execute {
            val ok = postCellularPacketSync(cellNet, baseUrl, sid, packet)
            promise.resolve(ok)
        }
    }

    @ReactMethod
    fun stopCellularSocket(promise: Promise) {
        stopCellularSocketInternal()
        promise.resolve(true)
    }

    @ReactMethod
    fun requestCellularNetwork(promise: Promise) {
        ioPool.execute {
            val activeNet = ensureCellularNetwork(3500)
            val iface = activeNet?.let { cm.getLinkProperties(it)?.interfaceName }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("ok", true)
                putBoolean("cellularReady", activeNet != null)
                putBoolean("mobileDataEnabled", isMobileDataSettingOn())
                putBoolean("simReady", isSimReady())
                putString("cellularInterface", iface)
            })
        }
    }

    @ReactMethod
    fun releaseCellularNetwork(promise: Promise) {
        stopCellularSocketInternal()
        releaseCellularInternal()
        promise.resolve(Arguments.createMap().apply { putBoolean("ok", true) })
    }

    @ReactMethod
    fun getNetworkStatus(promise: Promise) {
        ioPool.execute {
            try {
                val cellNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                val cellProps = cellNet?.let { cm.getLinkProperties(it) }
                val wifiNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_WIFI)
                val wifiCaps = wifiNet?.let { cm.getNetworkCapabilities(it) }
                val wifiProps = wifiNet?.let { cm.getLinkProperties(it) }
                val wifiHasInternet = wifiCaps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
                val (freqMhz, wifiBand, linkSpeedMbps) = extractWifiBandInfo(wifiCaps)

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putBoolean("simReady", isSimReady())
                    putBoolean("mobileDataEnabled", isMobileDataSettingOn())
                    putBoolean("cellularReady", cellNet != null)
                    putString("cellularInterface", cellProps?.interfaceName)
                    putBoolean("wifiReady", wifiNet != null)
                    putBoolean("wifiHasInternet", wifiHasInternet)
                    putString("gatewayIp", extractGatewayIp(wifiProps) ?: "192.168.0.1")
                    putString("wifiLocalIp", extractWifiIpv4(wifiProps))
                    putString("wifiInterface", wifiProps?.interfaceName)
                    putString("wifiBand", wifiBand)
                    if (freqMhz > 0) putInt("wifiFrequencyMhz", freqMhz)
                    if (linkSpeedMbps > 0) putInt("wifiLinkSpeedMbps", linkSpeedMbps)
                    putString("mode", "NATIVE_ANDROID")
                })
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("mode", "NATIVE_ANDROID")
                    putString("error", e.message ?: "NETWORK_STATUS_FAILED")
                })
            }
        }
    }

    @ReactMethod
    fun pingHostViaWifi(host: String, timeoutMs: Int, promise: Promise) {
        ioPool.execute {
            val cleanHost = host.trim()
            if (!Regex("^[a-zA-Z0-9.\\-:]+$").matches(cleanHost)) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("host", cleanHost)
                    putString("error", "INVALID_HOST")
                })
                return@execute
            }

            try {
                val wifiNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_WIFI)
                val iface = wifiNet?.let { cm.getLinkProperties(it)?.interfaceName }
                val count = 4
                val waitSec = ((timeoutMs.coerceIn(1000, 5000)) / 1000).coerceAtLeast(1)

                fun execPing(useIface: Boolean): Pair<Int, String> {
                    val cmd = mutableListOf("/system/bin/ping")
                    if (useIface && !iface.isNullOrBlank()) {
                        cmd.addAll(listOf("-I", iface))
                    }
                    cmd.addAll(listOf("-c", "$count", "-W", "$waitSec", cleanHost))

                    val proc = ProcessBuilder(cmd).redirectErrorStream(true).start()
                    var exitCode = -1
                    var output = ""
                    val done = CountDownLatch(1)

                    ioPool.execute {
                        try {
                            output = BufferedReader(InputStreamReader(proc.inputStream)).readText()
                            exitCode = proc.waitFor()
                        } catch (_: Exception) {
                        } finally {
                            done.countDown()
                        }
                    }

                    val finished = done.await((waitSec * count + 3).toLong(), TimeUnit.SECONDS)
                    if (!finished) {
                        proc.destroyForcibly()
                        return -1 to "PING_TIMEOUT"
                    }
                    return exitCode to output
                }

                var (exitCode, out) = execPing(!iface.isNullOrBlank())
                if (exitCode != 0 && !iface.isNullOrBlank() && out.contains("Operation not permitted", ignoreCase = true)) {
                    val retry = execPing(false)
                    exitCode = retry.first
                    out = retry.second
                }

                val lossMatch = Regex("(\\d+(?:\\.\\d+)?)%\\s+packet loss").find(out)
                val rttMatch = Regex("rtt min/avg/max/mdev = ([0-9.]+)/([0-9.]+)/([0-9.]+)/([0-9.]+)\\s*ms").find(out)

                val packetLoss = lossMatch?.groupValues?.get(1)?.toDoubleOrNull() ?: if (exitCode == 0) 0.0 else 100.0
                val minMs = rttMatch?.groupValues?.get(1)?.toDoubleOrNull()
                val avgMs = rttMatch?.groupValues?.get(2)?.toDoubleOrNull()
                val maxMs = rttMatch?.groupValues?.get(3)?.toDoubleOrNull()
                val jitterMs = rttMatch?.groupValues?.get(4)?.toDoubleOrNull()

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", exitCode == 0 && avgMs != null)
                    putString("host", cleanHost)
                    putString("mode", "NATIVE_ICMP_PING")
                    putString("interface", iface)
                    putDouble("packetLossPercent", packetLoss)
                    if (avgMs != null) putDouble("rttMs", avgMs)
                    if (minMs != null) putDouble("minMs", minMs)
                    if (maxMs != null) putDouble("maxMs", maxMs)
                    if (jitterMs != null) putDouble("jitterMs", jitterMs)
                    if (exitCode != 0) putString("rawOutput", out.take(300))
                })
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("host", cleanHost)
                    putString("mode", "NATIVE_ICMP_PING")
                    putString("error", e.message ?: "PING_FAILED")
                })
            }
        }
    }

    @ReactMethod
    fun probeRouterAdmin(gatewayIp: String, promise: Promise) {
        ioPool.execute {
            val started = System.currentTimeMillis()
            try {
                val wifiNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_WIFI)
                val url = URL("http://${gatewayIp.trim()}/")
                val conn = (if (wifiNet != null) wifiNet.openConnection(url) else url.openConnection()) as HttpURLConnection
                conn.connectTimeout = 4000
                conn.readTimeout = 4000
                conn.requestMethod = "GET"
                val code = conn.responseCode
                conn.disconnect()

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putString("gatewayIp", gatewayIp)
                    putInt("httpStatus", code)
                    putDouble("rttMs", (System.currentTimeMillis() - started).toDouble())
                    putString("mode", if (wifiNet != null) "NATIVE_WIFI_BOUND" else "NATIVE_DEFAULT")
                })
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("gatewayIp", gatewayIp)
                    putDouble("rttMs", (System.currentTimeMillis() - started).toDouble())
                    putString("error", e.message ?: "PROBE_FAILED")
                })
            }
        }
    }

    @ReactMethod
    fun runLocalSpeedTest(serverBaseUrl: String, promise: Promise) {
        ioPool.execute {
            val cleanBase = serverBaseUrl.trim().trimEnd('/')
            val isCloudflare = cleanBase.contains("speed.cloudflare.com", ignoreCase = true)
            val wifiNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_WIFI)
            val useWifiNet = wifiNet != null && isPrivateLanHost(cleanBase)

            val dlStreams = 6
            val bytesPerStream = 40_000_000
            val totalDownloaded = AtomicLong(0)
            val activeDlStreams = AtomicInteger(0)
            val dlStopFlag = AtomicBoolean(false)
            val dlErrorRef = AtomicReference<String?>(null)
            val dlPool = Executors.newFixedThreadPool(dlStreams)

            val ulStreams = 2
            val ulStopFlag = AtomicBoolean(false)
            val ulBytesWritten = AtomicLong(0)
            val ulErrorRef = AtomicReference<String?>(null)
            val ulPool = Executors.newFixedThreadPool(ulStreams)

            try {
                // Step 1: Server HTTP Latency check
                var serverPingMs = -1.0
                if (!isCloudflare) {
                    var best = Double.MAX_VALUE
                    repeat(3) {
                        try {
                            val t0 = System.nanoTime()
                            val pUrl = URL("$cleanBase/api/speedtest/ping")
                            val pConn = (if (useWifiNet) wifiNet!!.openConnection(pUrl) else pUrl.openConnection()) as HttpURLConnection
                            pConn.connectTimeout = 3000
                            pConn.readTimeout = 3000
                            pConn.requestMethod = "GET"
                            pConn.useCaches = false
                            pConn.responseCode
                            pConn.disconnect()
                            val ms = (System.nanoTime() - t0) / 1e6
                            if (ms < best) best = ms
                        } catch (_: Exception) {
                        }
                    }
                    if (best < Double.MAX_VALUE) {
                        serverPingMs = Math.round(best * 100.0) / 100.0
                    }
                }

                // Step 2: Time-boxed multi-stream download (1s warmup + 6s active measurement)
                val dlLatch = CountDownLatch(dlStreams)
                val dlStartNs = System.nanoTime()

                for (idx in 0 until dlStreams) {
                    dlPool.execute {
                        var conn: HttpURLConnection? = null
                        try {
                            val dlUrlStr = if (isCloudflare) {
                                "https://speed.cloudflare.com/__down?bytes=$bytesPerStream&s=$idx"
                            } else {
                                "$cleanBase/api/speedtest/download?bytes=$bytesPerStream&s=$idx"
                            }
                            val url = URL(dlUrlStr)
                            conn = (if (useWifiNet) wifiNet!!.openConnection(url) else url.openConnection()) as HttpURLConnection
                            conn.connectTimeout = 5000
                            conn.readTimeout = 6000
                            conn.requestMethod = "GET"
                            conn.useCaches = false
                            activeDlStreams.incrementAndGet()

                            val buf = ByteArray(65536)
                            conn.inputStream.use { input ->
                                while (!dlStopFlag.get()) {
                                    val read = input.read(buf)
                                    if (read == -1) break
                                    totalDownloaded.addAndGet(read.toLong())
                                }
                            }
                        } catch (e: Exception) {
                            if (!dlStopFlag.get()) {
                                dlErrorRef.compareAndSet(null, e.message ?: "DL_STREAM_ERROR")
                            }
                        } finally {
                            try {
                                conn?.disconnect()
                            } catch (_: Exception) {
                            }
                            dlLatch.countDown()
                        }
                    }
                }

                dlLatch.await(1000, TimeUnit.MILLISECONDS)
                val measureStartBytes = totalDownloaded.get()
                val measureStartNs = System.nanoTime()

                dlLatch.await(6000, TimeUnit.MILLISECONDS)
                val measureEndBytes = totalDownloaded.get()
                val measureEndNs = System.nanoTime()
                dlStopFlag.set(true)

                val overallBytes = totalDownloaded.get()
                val steadyBytes = measureEndBytes - measureStartBytes
                val steadySec = ((measureEndNs - measureStartNs) / 1e9).coerceAtLeast(0.05)
                val overallSec = ((measureEndNs - dlStartNs) / 1e9).coerceAtLeast(0.05)
                val dlMbps = if (steadyBytes > 0) {
                    (steadyBytes * 8.0) / (steadySec * 1_000_000.0)
                } else {
                    (overallBytes * 8.0) / (overallSec * 1_000_000.0)
                }

                // Step 3: Time-boxed chunked upload (real bytes counted continuously for 6s)
                val ulLatch = CountDownLatch(ulStreams)
                val ulStartNs = System.nanoTime()
                val ulDeadlineMs = System.currentTimeMillis() + 6000L

                for (idx in 0 until ulStreams) {
                    ulPool.execute {
                        var ulConn: HttpURLConnection? = null
                        try {
                            val ulUrlStr = if (isCloudflare) {
                                "https://speed.cloudflare.com/__up"
                            } else {
                                "$cleanBase/api/speedtest/upload"
                            }
                            val ulUrl = URL(ulUrlStr)
                            ulConn = (if (useWifiNet) wifiNet!!.openConnection(ulUrl) else ulUrl.openConnection()) as HttpURLConnection
                            ulConn.connectTimeout = 5000
                            ulConn.readTimeout = 8000
                            ulConn.requestMethod = "POST"
                            ulConn.doOutput = true
                            ulConn.useCaches = false
                            ulConn.setRequestProperty("Content-Type", "application/octet-stream")
                            ulConn.setChunkedStreamingMode(32768)

                            val ulChunk = ByteArray(32768) { 0x42 }
                            var streamSent = 0L
                            ulConn.outputStream.use { out ->
                                while (!ulStopFlag.get() && System.currentTimeMillis() < ulDeadlineMs && streamSent < 12_000_000L) {
                                    out.write(ulChunk)
                                    streamSent += ulChunk.size
                                    ulBytesWritten.addAndGet(ulChunk.size.toLong())
                                }
                                out.flush()
                            }

                            val code = ulConn.responseCode
                            if (code in 200..299) {
                                try {
                                    ulConn.inputStream.use { it.readBytes() }
                                } catch (_: Exception) {
                                }
                            } else {
                                ulErrorRef.compareAndSet(null, "HTTP $code")
                            }
                        } catch (e: Exception) {
                            ulErrorRef.compareAndSet(null, e.message ?: "UPLOAD_FAILED")
                        } finally {
                            try {
                                ulConn?.disconnect()
                            } catch (_: Exception) {
                            }
                            ulLatch.countDown()
                        }
                    }
                }

                ulLatch.await(8500, TimeUnit.MILLISECONDS)
                ulStopFlag.set(true)
                val ulSec = ((System.nanoTime() - ulStartNs) / 1e9).coerceAtLeast(0.05)
                val ulBytes = ulBytesWritten.get()
                val ulMbps = if (ulBytes > 0) (ulBytes * 8.0) / (ulSec * 1_000_000.0) else 0.0

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", overallBytes > 0)
                    putString("mode", if (isCloudflare) "NATIVE_MULTI_STREAM_CLOUDFLARE" else "NATIVE_MULTI_STREAM_LOCAL")
                    putString("serverUrl", cleanBase)
                    if (serverPingMs >= 0) putDouble("serverPingMs", serverPingMs)
                    putInt("streamsStarted", activeDlStreams.get())
                    putDouble("downloadedBytes", overallBytes.toDouble())
                    putDouble("approxDownloadMbps", Math.round(dlMbps * 100.0) / 100.0)
                    putDouble("uploadedBytes", ulBytes.toDouble())
                    putDouble("uploadMbps", Math.round(ulMbps * 100.0) / 100.0)
                    putDouble("durationSec", Math.round(overallSec * 100.0) / 100.0)
                    val dlErr = dlErrorRef.get()
                    if (dlErr != null && overallBytes == 0L) putString("error", dlErr)
                    val ulErr = ulErrorRef.get()
                    if (ulErr != null && ulBytes == 0L) putString("uploadError", ulErr)
                })
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("mode", "NATIVE_MULTI_STREAM_LOCAL")
                    putString("error", e.message ?: "SPEED_TEST_FAILED")
                })
            } finally {
                dlStopFlag.set(true)
                ulStopFlag.set(true)
                dlPool.shutdownNow()
                ulPool.shutdownNow()
            }
        }
    }

    @ReactMethod
    fun scanLanDevices(gatewayIpInput: String, promise: Promise) {
        ioPool.execute {
            val scanPool = Executors.newFixedThreadPool(64)
            try {
                val wifiNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_WIFI)
                val wifiProps = wifiNet?.let { cm.getLinkProperties(it) }
                val selfIp = extractWifiIpv4(wifiProps)
                val gwIp = gatewayIpInput.trim().ifEmpty { extractGatewayIp(wifiProps) ?: "192.168.0.1" }
                val parts = gwIp.split(".")
                if (parts.size != 4) {
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ok", false)
                        putString("error", "INVALID_GATEWAY_IP")
                    })
                    return@execute
                }
                val prefix = "${parts[0]}.${parts[1]}.${parts[2]}"
                val foundMap = ConcurrentHashMap<String, ScannedDevice>()

                fun roleFor(ip: String): String {
                    return when (ip) {
                        gwIp -> "ROUTER"
                        selfIp -> "SELF_PHONE"
                        else -> "CLIENT"
                    }
                }

                val arpMap = mutableMapOf<String, String>()
                try {
                    val arpFile = File("/proc/net/arp")
                    if (arpFile.exists() && arpFile.canRead()) {
                        arpFile.readLines().drop(1).forEach { line ->
                            val cols = line.trim().split(Regex("\\s+"))
                            if (cols.size >= 4 && cols[3] != "00:00:00:00:00:00") {
                                arpMap[cols[0]] = cols[3]
                            }
                        }
                    }
                } catch (_: Exception) {
                }

                var ssdpSock: DatagramSocket? = null
                try {
                    ssdpSock = DatagramSocket()
                    ssdpSock.soTimeout = 1000
                    try {
                        wifiNet?.bindSocket(ssdpSock)
                    } catch (_: Exception) {
                    }
                    val ssdpMsg = (
                        "M-SEARCH * HTTP/1.1\r\n" +
                            "HOST: 239.255.255.250:1900\r\n" +
                            "MAN: \"ssdp:discover\"\r\n" +
                            "MX: 1\r\n" +
                            "ST: ssdp:all\r\n\r\n"
                        ).toByteArray(Charsets.UTF_8)
                    val packet = DatagramPacket(
                        ssdpMsg,
                        ssdpMsg.size,
                        InetAddress.getByName("239.255.255.250"),
                        1900
                    )
                    ssdpSock.send(packet)

                    val recvBuf = ByteArray(1024)
                    val deadline = System.currentTimeMillis() + 1200
                    while (System.currentTimeMillis() < deadline) {
                        try {
                            val resp = DatagramPacket(recvBuf, recvBuf.size)
                            ssdpSock.receive(resp)
                            val ip = resp.address.hostAddress ?: continue
                            if (ip.startsWith("$prefix.")) {
                                foundMap.putIfAbsent(
                                    ip,
                                    ScannedDevice(ip = ip, mac = arpMap[ip] ?: "", method = "SSDP", role = roleFor(ip), rttMs = 0.0)
                                )
                            }
                        } catch (_: Exception) {
                            break
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    try {
                        ssdpSock?.close()
                    } catch (_: Exception) {
                    }
                }

                val ports = listOf(80, 443, 135, 445, 62078, 5353, 22, 8080, 8008, 53)
                val latch = CountDownLatch(254)

                for (hostOctet in 1..254) {
                    val ip = "$prefix.$hostOctet"
                    scanPool.execute {
                        try {
                            if (ip == selfIp) {
                                foundMap[ip] = ScannedDevice(
                                    ip = ip,
                                    mac = arpMap[ip] ?: "",
                                    method = "SELF_DEVICE",
                                    role = "SELF_PHONE",
                                    rttMs = 0.0
                                )
                                return@execute
                            }

                            val t0 = System.currentTimeMillis()
                            var reachable = false
                            var method = ""

                            try {
                                val addr = InetAddress.getByName(ip)
                                if (addr.isReachable(180)) {
                                    reachable = true
                                    method = "ICMP"
                                }
                            } catch (_: Exception) {
                            }

                            if (!reachable) {
                                for (p in ports) {
                                    try {
                                        val sock = wifiNet?.socketFactory?.createSocket() ?: Socket()
                                        sock.use {
                                            it.connect(InetSocketAddress(ip, p), 80)
                                        }
                                        reachable = true
                                        method = "TCP:$p"
                                        break
                                    } catch (_: Exception) {
                                    }
                                }
                            }

                            if (reachable || arpMap.containsKey(ip)) {
                                foundMap.putIfAbsent(
                                    ip,
                                    ScannedDevice(
                                        ip = ip,
                                        mac = arpMap[ip] ?: "",
                                        method = if (method.isNotEmpty()) method else "ARP",
                                        role = roleFor(ip),
                                        rttMs = (System.currentTimeMillis() - t0).toDouble()
                                    )
                                )
                            }
                        } finally {
                            latch.countDown()
                        }
                    }
                }

                latch.await(10, TimeUnit.SECONDS)

                val sorted = foundMap.values.sortedBy { dev ->
                    dev.ip.substringAfterLast(".").toIntOrNull() ?: 999
                }
                val found = Arguments.createArray()
                for (item in sorted) {
                    found.pushMap(Arguments.createMap().apply {
                        putString("ip", item.ip)
                        if (item.mac.isNotEmpty()) putString("mac", item.mac)
                        putString("method", item.method)
                        putString("role", item.role)
                        putDouble("rttMs", item.rttMs)
                    })
                }

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putString("mode", "NATIVE_LAN_SWEEP_SSDP")
                    putString("gatewayIp", gwIp)
                    putArray("devices", found)
                    putString("note", "Other devices' 2.4G/5G band is only visible inside the logged-in Router panel.")
                })
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putString("mode", "NATIVE_LAN_SWEEP_SSDP")
                    putString("error", e.message ?: "SCAN_FAILED")
                })
            } finally {
                scanPool.shutdownNow()
            }
        }
    }
}