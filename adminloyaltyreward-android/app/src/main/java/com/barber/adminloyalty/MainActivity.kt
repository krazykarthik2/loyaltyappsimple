package com.barber.adminloyalty

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Bundle
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentCut
import androidx.compose.material.icons.filled.Face
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import coil.compose.AsyncImage
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

private val LightColors = lightColorScheme(
    primary = Color(0xFF0F766E),
    background = Color(0xFFF8F8F6),
    surface = Color.White,
    surfaceVariant = Color(0xFFF1F1EE)
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF2DD4BF),
    background = Color(0xFF121212),
    surface = Color(0xFF1E1E1E),
    surfaceVariant = Color(0xFF2A2A2A)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val colors = if (isSystemInDarkTheme()) DarkColors else LightColors
            MaterialTheme(colorScheme = colors) {
                AdminLoyaltyApp()
            }
        }
    }
}

@Composable
fun AdminLoyaltyApp() {
    val tabs = listOf("Cuts", "Styles", "Review", "Account")
    val icons = listOf(Icons.Filled.ContentCut, Icons.Filled.Face, Icons.Filled.Star, Icons.Filled.Person)
    var selectedTab by remember { mutableIntStateOf(0) }
    var isLoggedIn by remember { mutableStateOf(false) }

    Scaffold(
        bottomBar = {
            NavigationBar {
                tabs.forEachIndexed { index, title ->
                    NavigationBarItem(
                        selected = selectedTab == index,
                        onClick = { selectedTab = index },
                        label = { Text(title) },
                        icon = { Icon(icons[index], contentDescription = title) }
                    )
                }
            }
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding)
                .padding(16.dp)
        ) {
            when (selectedTab) {
                0 -> AdminCutsScreen(isLoggedIn)
                1 -> AdminStylesScreen(isLoggedIn)
                2 -> AdminReviewScreen(isLoggedIn)
                3 -> AdminAccountScreen(isLoggedIn) { logged -> isLoggedIn = logged }
            }
        }
    }
}

@Composable
fun AdminCutsScreen(isLoggedIn: Boolean) {
    val scope = rememberCoroutineScope()
    var step by remember { mutableIntStateOf(1) }
    var qrInput by remember { mutableStateOf("") }
    var customerEmail by remember { mutableStateOf("") }
    var previousPhoto by remember { mutableStateOf("") }
    var currentBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var resultTitle by remember { mutableStateOf("") }
    var resultDetail by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }

    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()) { bmp ->
        if (bmp != null) {
            currentBitmap = bmp
            step = 3
        }
    }

    if (!isLoggedIn) {
        Text("Sign in as admin on the Account tab first.", color = Color.Gray)
        return
    }

    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when (step) {
                1 -> {
                    val context = LocalContext.current
                    val lifecycleOwner = LocalLifecycleOwner.current
                    var hasCamPermission by remember {
                        mutableStateOf(
                            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                        )
                    }
                    var scanningLocked by remember { mutableStateOf(false) }
                    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
                        hasCamPermission = granted
                    }

                    LaunchedEffect(Unit) {
                        if (!hasCamPermission) permLauncher.launch(Manifest.permission.CAMERA)
                    }

                    Text("1. Scan Customer QR", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    if (!hasCamPermission) {
                        Text("Camera permission is required to scan customer QR codes.", color = Color.Gray)
                        Button(onClick = { permLauncher.launch(Manifest.permission.CAMERA) }) {
                            Text("Grant Camera Permission")
                        }
                    } else {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(300.dp)
                                .background(Color.Black, RoundedCornerShape(12.dp))
                        ) {
                            AndroidView(
                                factory = { ctx ->
                                    val previewView = PreviewView(ctx)
                                    val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)
                                    val executor = Executors.newSingleThreadExecutor()
                                    val scanner = BarcodeScanning.getClient()

                                    cameraProviderFuture.addListener({
                                        val cameraProvider = cameraProviderFuture.get()
                                        val preview = Preview.Builder().build().also {
                                            it.setSurfaceProvider(previewView.surfaceProvider)
                                        }
                                        val analysis = ImageAnalysis.Builder()
                                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                            .build()
                                        analysis.setAnalyzer(executor) { imageProxy ->
                                            val mediaImage = imageProxy.image
                                            if (mediaImage != null && !scanningLocked) {
                                                val img = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
                                                scanner.process(img)
                                                    .addOnSuccessListener { barcodes ->
                                                        val raw = barcodes.firstOrNull()?.rawValue
                                                        if (!raw.isNullOrBlank() && !scanningLocked) {
                                                            scanningLocked = true
                                                            qrInput = raw
                                                            scope.launch {
                                                                error = ""
                                                                runCatching {
                                                                    val res = ApiClient.postJson("/api/admin/cuts/lookup", JSONObject().put("token", raw.trim()))
                                                                    customerEmail = res.getString("user_email")
                                                                    previousPhoto = res.optString("previous_photo", "")
                                                                    step = 2
                                                                }.onFailure {
                                                                    error = it.message ?: "Lookup failed"
                                                                    scanningLocked = false
                                                                }
                                                            }
                                                        }
                                                    }
                                                    .addOnCompleteListener { imageProxy.close() }
                                            } else {
                                                imageProxy.close()
                                            }
                                        }
                                        runCatching {
                                            cameraProvider.unbindAll()
                                            cameraProvider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                                        }
                                    }, ContextCompat.getMainExecutor(ctx))
                                    previewView
                                },
                                modifier = Modifier.fillMaxSize()
                            )
                        }
                    }
                    if (error.isNotEmpty()) Text(error, color = Color.Red)
                }

                2 -> {
                    Text("2. Capture Customer Photo", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text("Customer: $customerEmail", color = Color.Gray)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { step = 1 }) { Text("Back") }
                        Button(onClick = { cameraLauncher.launch(null) }, modifier = Modifier.weight(1f)) {
                            Text("Capture Photo")
                        }
                    }
                }

                3 -> {
                    Text("3. Is customer same as before?", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("Current", fontSize = 12.sp, color = Color.Gray)
                            currentBitmap?.let {
                                Image(bitmap = it.asImageBitmap(), contentDescription = "Current", modifier = Modifier.height(140.dp).fillMaxWidth(), contentScale = ContentScale.Crop)
                            }
                        }
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("Previous", fontSize = 12.sp, color = Color.Gray)
                            val prevBmp = remember(previousPhoto) { decodeBase64Photo(previousPhoto) }
                            if (prevBmp != null) {
                                Image(bitmap = prevBmp.asImageBitmap(), contentDescription = "Previous", modifier = Modifier.height(140.dp).fillMaxWidth(), contentScale = ContentScale.Crop)
                            } else {
                                Box(Modifier.height(140.dp).fillMaxWidth().background(BgLight), contentAlignment = Alignment.Center) {
                                    Text("No previous photo", fontSize = 12.sp, color = Color.Gray)
                                }
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = { step = 2 },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626)),
                            modifier = Modifier.weight(1f)
                        ) { Text("Go Back") }
                        Button(
                            onClick = {
                                scope.launch {
                                    error = ""
                                    val photoData = currentBitmap?.let { encodeBitmapToPngDataUrl(it) } ?: ""
                                    runCatching {
                                        val res = ApiClient.postJson(
                                            "/api/admin/cuts/register",
                                            JSONObject().put("token", qrInput.trim()).put("photo_data", photoData)
                                        )
                                        resultTitle = if (res.getBoolean("is_free")) "Free Cut" else "Normal Cut"
                                        resultDetail = res.getString("message")
                                        step = 4
                                    }.onFailure { error = it.message ?: "Failed" }
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669)),
                            modifier = Modifier.weight(1f)
                        ) { Text("Authorize") }
                    }
                    if (error.isNotEmpty()) Text(error, color = Color.Red)
                }

                4 -> {
                    Text("Cut Registered", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text(resultTitle, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = AccentGreen)
                    Text(resultDetail, color = Color.Gray)
                    Button(
                        onClick = {
                            qrInput = ""
                            currentBitmap = null
                            step = 1
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Register Another Cut") }
                }
            }
        }
    }
}

@Composable
fun AdminStylesScreen(isLoggedIn: Boolean) {
    val scope = rememberCoroutineScope()
    var styles by remember { mutableStateOf(listOf<JSONObject>()) }

    fun reload() {
        scope.launch {
            runCatching {
                val arr = ApiClient.getArray("/api/styles")
                styles = List(arr.length()) { arr.getJSONObject(it) }
            }
        }
    }

    LaunchedEffect(isLoggedIn) { if (isLoggedIn) reload() }

    if (!isLoggedIn) {
        Text("Sign in as admin on the Account tab to view styles.", color = Color.Gray)
        return
    }

    LazyVerticalGrid(
        columns = GridCells.Fixed(2),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items(styles, key = { it.getInt("id") }) { item ->
            val isFav = item.getInt("is_favorite") == 1
            val scale by animateFloatAsState(if (isFav) 1.2f else 1f, label = "favScale")
            val starColor by animateColorAsState(if (isFav) Color(0xFFF59E0B) else Color.LightGray, label = "favColor")
            val imgUrl = item.getString("image_url").let {
                if (it.startsWith("/")) "${ApiClient.BASE_URL}$it" else it
            }

            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White)
            ) {
                Column {
                    AsyncImage(
                        model = imgUrl,
                        contentDescription = item.getString("name"),
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxWidth().aspectRatio(1f)
                    )
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(item.getString("name"), fontWeight = FontWeight.SemiBold, fontSize = 13.sp, modifier = Modifier.weight(1f))
                        IconButton(
                            onClick = {
                                scope.launch {
                                    ApiClient.postJson("/api/styles/${item.getInt("id")}/favorite")
                                    reload()
                                }
                            },
                            modifier = Modifier.size(28.dp).scale(scale)
                        ) {
                            Text("★", color = starColor, fontSize = 18.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun AdminReviewScreen(isLoggedIn: Boolean) {
    var mapsCount by remember { mutableIntStateOf(0) }
    var feedbacks by remember { mutableStateOf(listOf<JSONObject>()) }

    LaunchedEffect(isLoggedIn) {
        if (!isLoggedIn) return@LaunchedEffect
        runCatching {
            val res = ApiClient.getJson("/api/admin/reviews")
            mapsCount = res.optInt("maps_redirects_count", 0)
            val arr = res.getJSONArray("feedbacks")
            feedbacks = List(arr.length()) { arr.getJSONObject(it) }
        }
    }

    if (!isLoggedIn) {
        Text("Sign in as admin on the Account tab to view reviews.", color = Color.Gray)
        return
    }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Google Maps Redirects", fontWeight = FontWeight.Bold)
                    Text("$mapsCount", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = AccentGreen)
                }
            }
        }
        item { Text("Private Feedbacks", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
        items(feedbacks) { f ->
            Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Column(Modifier.fillMaxWidth().padding(12.dp)) {
                    Text("${f.getString("user_email")} • ${f.getInt("rating")}★", fontWeight = FontWeight.SemiBold)
                    Text(f.getString("feedback"), color = Color.DarkGray)
                }
            }
        }
    }
}

@Composable
fun AdminAccountScreen(isLoggedIn: Boolean, onAuthChange: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var signedEmail by remember { mutableStateOf("") }

    if (!isLoggedIn) {
        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Admin Sign In", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(
                    value = password, onValueChange = { password = it },
                    label = { Text("Password") }, visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = {
                        scope.launch {
                            error = ""
                            runCatching {
                                val res = ApiClient.postJson("/api/auth/login", JSONObject().put("email", email).put("password", password))
                                val user = res.getJSONObject("user")
                                if (user.getString("role") != "admin") throw RuntimeException("Not an admin account")
                                ApiClient.token = res.getString("token")
                                signedEmail = user.getString("email")
                                onAuthChange(true)
                            }.onFailure { error = it.message ?: "Error" }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Sign In") }
                if (error.isNotEmpty()) Text(error, color = Color.Red)
            }
        }
    } else {
        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Signed in as Admin", color = Color.Gray)
                Text(signedEmail, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Button(onClick = {
                    ApiClient.token = ""
                    onAuthChange(false)
                }) { Text("Sign Out") }
            }
        }
    }
}

private fun encodeBitmapToPngDataUrl(bitmap: Bitmap): String {
    val out = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)
    return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
}

private fun decodeBase64Photo(dataUrl: String): Bitmap? {
    if (!dataUrl.contains(",")) return null
    val b64 = dataUrl.substringAfter(",")
    return runCatching {
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    }.getOrNull()
}
