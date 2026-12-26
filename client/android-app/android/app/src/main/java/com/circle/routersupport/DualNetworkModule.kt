package com.circle.routersupport

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.provider.Settings
import android.telephony.TelephonyManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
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
        val rttMs: Double
    )

    private val cm = reactContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    private val ioPool = Executors.newCachedThreadPool()

    @Volatile
    private var cellularNetwork: Network? = null
    private var cellularCallback: ConnectivityManager.NetworkCallback? = null

    override fun getName(): String = "DualNetworkModule"

    override fun invalidate() {
        releaseCellularInternal()
        ioPool.shutdownNow()
        super.invalidate()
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

    private fun isMobileDataSettingOn(): Boolean {
        val resolver = reactContext.contentResolver
        val keys = listOf("mobile_data", "mobile_data0", "mobile_data1", "mobile_data2")
        for (k in keys) {
            try {
                if (Settings.Global.getInt(resolver, k, 0) == 1) {
                    return true
                }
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

    private fun isPrivateLanHost(urlStr: String): Boolean {
        return try {
            val host = URL(urlStr).host
            host.startsWith("192.168.") ||
                host.startsWith("10.") ||
                Regex("^172\\.(1[6-9]|2[0-9]|3[0-1])\\.").containsMatchIn(host)
        } catch (_: Exception) {
            false
        }
    }

    @ReactMethod
    fun requestCellularNetwork(promise: Promise) {
        ioPool.execute {
            try {
                if (cellularNetwork != null) {
                    val caps = cellularNetwork?.let { cm.getNetworkCapabilities(it) }
                    promise.resolve(Arguments.createMap().apply {
                        putBoolean("ok", true)
                        putBoolean("cellularReady", caps != null)
                        putBoolean("mobileDataEnabled", isMobileDataSettingOn())
                    })
                    return@execute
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

                val req = NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()

                cellularCallback = callback
                cm.requestNetwork(req, callback)
                readyLatch.await(3500, TimeUnit.MILLISECONDS)

                val activeNet = findNetworkByTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                val iface = activeNet?.let { cm.getLinkProperties(it)?.interfaceName }

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putBoolean("cellularReady", activeNet != null)
                    putBoolean("mobileDataEnabled", isMobileDataSettingOn())
                    putBoolean("simReady", isSimReady())
                    putString("cellularInterface", iface)
                })
            } catch (e: Exception) {
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", false)
                    putBoolean("cellularReady", false)
                    putBoolean("mobileDataEnabled", isMobileDataSettingOn())
                    putString("error", e.message ?: "CELLULAR_REQUEST_FAILED")
                })
            }
        }
    }

    @ReactMethod
    fun releaseCellularNetwork(promise: Promise) {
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
                val wifiProps = wifiNet?.let { cm.getLinkProperties(it) }

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putBoolean("simReady", isSimReady())
                    putBoolean("mobileDataEnabled", isMobileDataSettingOn())
                    putBoolean("cellularReady", cellNet != null)
                    putString("cellularInterface", cellProps?.interfaceName)
                    putBoolean("wifiReady", wifiNet != null)
                    putString("gatewayIp", extractGatewayIp(wifiProps) ?: "192.168.0.1")
                    putString("wifiLocalIp", extractWifiIpv4(wifiProps))
                    putString("wifiInterface", wifiProps?.interfaceName)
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

            val streams = 6
            val bytesPerStream = 25_000_000
            val totalDownloaded = AtomicLong(0)
            val activeStreams = AtomicInteger(0)
            val stopFlag = AtomicBoolean(false)
            val dlErrorRef = AtomicReference<String?>(null)
            val dlPool = Executors.newFixedThreadPool(streams)
            val ulPool = Executors.newFixedThreadPool(2)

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
                val allDoneLatch = CountDownLatch(streams)
                val overallStartNs = System.nanoTime()

                for (idx in 0 until streams) {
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
                            conn.connectTimeout = 6000
                            conn.readTimeout = 10000
                            conn.requestMethod = "GET"
                            conn.useCaches = false
                            activeStreams.incrementAndGet()

                            val buf = ByteArray(65536)
                            conn.inputStream.use { input ->
                                while (!stopFlag.get()) {
                                    val read = input.read(buf)
                                    if (read == -1) break
                                    totalDownloaded.addAndGet(read.toLong())
                                }
                            }
                        } catch (e: Exception) {
                            if (!stopFlag.get()) {
                                dlErrorRef.compareAndSet(null, e.message ?: "DL_STREAM_ERROR")
                            }
                        } finally {
                            try {
                                conn?.disconnect()
                            } catch (_: Exception) {
                            }
                            allDoneLatch.countDown()
                        }
                    }
                }

                allDoneLatch.await(1000, TimeUnit.MILLISECONDS)
                val measureStartBytes = totalDownloaded.get()
                val measureStartNs = System.nanoTime()

                allDoneLatch.await(6000, TimeUnit.MILLISECONDS)
                val measureEndBytes = totalDownloaded.get()
                val measureEndNs = System.nanoTime()
                stopFlag.set(true)

                val overallBytes = totalDownloaded.get()
                val steadyBytes = measureEndBytes - measureStartBytes
                val steadySec = ((measureEndNs - measureStartNs) / 1e9).coerceAtLeast(0.05)
                val overallSec = ((measureEndNs - overallStartNs) / 1e9).coerceAtLeast(0.05)

                val dlMbps = if (steadyBytes > 0) {
                    (steadyBytes * 8.0) / (steadySec * 1_000_000.0)
                } else {
                    (overallBytes * 8.0) / (overallSec * 1_000_000.0)
                }

                // Step 3: 2-stream upload test with explicit error reporting
                val ulBytesTotal = AtomicLong(0)
                val ulErrorRef = AtomicReference<String?>(null)
                val ulTargetPerStream = 4_000_000
                val ulStreams = 2
                val ulLatch = CountDownLatch(ulStreams)
                val ulStartNs = System.nanoTime()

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
                            ulConn.connectTimeout = 8000
                            ulConn.readTimeout = 20000
                            ulConn.requestMethod = "POST"
                            ulConn.doOutput = true
                            ulConn.useCaches = false
                            ulConn.setRequestProperty("Content-Type", "application/octet-stream")
                            ulConn.setFixedLengthStreamingMode(ulTargetPerStream)

                            val ulChunk = ByteArray(65536) { 0x42 }
                            ulConn.outputStream.use { out ->
                                var sent = 0
                                while (sent < ulTargetPerStream) {
                                    val n = minOf(ulChunk.size, ulTargetPerStream - sent)
                                    out.write(ulChunk, 0, n)
                                    sent += n
                                }
                                out.flush()
                            }

                            val code = ulConn.responseCode
                            if (code in 200..299) {
                                ulBytesTotal.addAndGet(ulTargetPerStream.toLong())
                                try {
                                    ulConn.inputStream.use { it.readBytes() }
                                } catch (_: Exception) {
                                }
                            } else {
                                val errBody = try {
                                    ulConn.errorStream?.bufferedReader()?.readText()?.take(120) ?: ""
                                } catch (_: Exception) {
                                    ""
                                }
                                ulErrorRef.compareAndSet(null, "HTTP $code $errBody".trim())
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

                ulLatch.await(16, TimeUnit.SECONDS)
                val ulSec = ((System.nanoTime() - ulStartNs) / 1e9).coerceAtLeast(0.05)
                val ulBytes = ulBytesTotal.get()
                val ulMbps = if (ulBytes > 0) (ulBytes * 8.0) / (ulSec * 1_000_000.0) else 0.0

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", overallBytes > 0)
                    putString("mode", if (isCloudflare) "NATIVE_MULTI_STREAM_CLOUDFLARE" else "NATIVE_MULTI_STREAM_LOCAL")
                    putString("serverUrl", cleanBase)
                    if (serverPingMs >= 0) putDouble("serverPingMs", serverPingMs)
                    putInt("streamsStarted", activeStreams.get())
                    putDouble("downloadedBytes", overallBytes.toDouble())
                    putDouble("approxDownloadMbps", Math.round(dlMbps * 100.0) / 100.0)
                    putDouble("uploadMbps", Math.round(ulMbps * 100.0) / 100.0)
                    putDouble("uploadedBytes", ulBytes.toDouble())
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
                stopFlag.set(true)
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

                // Step 1: /proc/net/arp fallback (works on Android <10 or rooted devices)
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

                // Step 2: SSDP/UPnP multicast discovery (catches smart TVs, routers, Windows media hosts)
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
                                    ScannedDevice(ip = ip, mac = arpMap[ip] ?: "", method = "SSDP", rttMs = 0.0)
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

                // Step 3: /24 ICMP + expanded TCP multi-port sweep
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
                        putDouble("rttMs", item.rttMs)
                    })
                }

                promise.resolve(Arguments.createMap().apply {
                    putBoolean("ok", true)
                    putString("mode", "NATIVE_LAN_SWEEP_SSDP")
                    putString("gatewayIp", gwIp)
                    putArray("devices", found)
                    putString("note", "Android 10+ hides ARP/MAC from apps. Login to Router for the authoritative DHCP Client List.")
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