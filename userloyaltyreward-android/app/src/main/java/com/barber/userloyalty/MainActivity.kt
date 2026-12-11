package com.barber.userloyalty

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.autofill.AutofillNode
import androidx.compose.ui.autofill.AutofillType
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalAutofill
import androidx.compose.ui.platform.LocalAutofillTree
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import coil.compose.AsyncImage
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.concurrent.TimeUnit

private val LightColors = lightColorScheme(
    primary = Color(0xFF0F766E),
    onPrimary = Color.White,
    background = Color(0xFFF8F8F6),
    onBackground = Color(0xFF18181B),
    surface = Color.White,
    onSurface = Color(0xFF18181B),
    surfaceVariant = Color(0xFFF1F1EE),
    onSurfaceVariant = Color(0xFF52525B),
    outline = Color(0xFFD4D4D8)
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF2DD4BF),
    onPrimary = Color(0xFF042F2E),
    background = Color(0xFF121212),
    onBackground = Color(0xFFF4F4F5),
    surface = Color(0xFF1E1E1E),
    onSurface = Color(0xFFF4F4F5),
    surfaceVariant = Color(0xFF2A2A2A),
    onSurfaceVariant = Color(0xFFA1A1AA),
    outline = Color(0xFF3F3F46)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val colors = if (isSystemInDarkTheme()) DarkColors else LightColors
            MaterialTheme(colorScheme = colors) {
                UserLoyaltyApp()
            }
        }
    }
}

@Composable
fun UserLoyaltyApp() {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("user_auth_prefs", Context.MODE_PRIVATE) }
    val tabs = listOf("Cut", "Styles", "Review", "Account")
    val icons = listOf(Icons.Filled.ContentCut, Icons.Filled.Face, Icons.Filled.Star, Icons.Filled.Person)
    var selectedTab by remember { mutableIntStateOf(0) }
    var cutRefreshTrigger by remember { mutableIntStateOf(0) }
    var isLoggedIn by remember {
        val saved = prefs.getString("token", "") ?: ""
        if (saved.isNotEmpty()) ApiClient.token = saved
        mutableStateOf(saved.isNotEmpty())
    }

    Scaffold(
        bottomBar = {
            NavigationBar {
                tabs.forEachIndexed { index, title ->
                    NavigationBarItem(
                        selected = selectedTab == index,
                        onClick = {
                            if (index == 0 && selectedTab == 0) {
                                cutRefreshTrigger++
                            }
                            selectedTab = index
                        },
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
                .padding(16.dp),
            contentAlignment = Alignment.Center
        ) {
            when (selectedTab) {
                0 -> CutScreen(isLoggedIn, cutRefreshTrigger)
                1 -> StylesScreen(isLoggedIn)
                2 -> ReviewScreen(isLoggedIn)
                3 -> AccountScreen(isLoggedIn) { logged -> isLoggedIn = logged }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CutScreen(isLoggedIn: Boolean, refreshTrigger: Int = 0) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val notifPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    var stars by remember { mutableIntStateOf(0) }
    var n by remember { mutableIntStateOf(4) }
    var x by remember { mutableIntStateOf(28) }
    var shouldNotify by remember { mutableStateOf(false) }
    var qrToken by remember { mutableStateOf("") }
    var cuts by remember { mutableStateOf(listOf<Pair<String, Boolean>>()) }
    var isRefreshing by remember { mutableStateOf(false) }
    var cutSuccessMsg by remember { mutableStateOf("") }

    suspend fun loadCutsData() {
        runCatching {
            val res = ApiClient.getJson("/api/cuts")
            stars = res.optInt("stars", 0)
            n = res.optInt("n", 4)
            x = res.optInt("x", 28)
            shouldNotify = res.optBoolean("shouldNotifyCut", false)
            val arr = res.getJSONArray("cuts")
            cuts = List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                o.getString("created_at") to (o.getInt("is_free") == 1)
            }
            val daysSince = if (res.isNull("daysSinceLastCut")) 0 else res.optInt("daysSinceLastCut", 0)
            val delayDays = (x - daysSince).coerceAtLeast(0).toLong()
            val work = OneTimeWorkRequestBuilder<CutReminderWorker>()
                .setInitialDelay(delayDays, TimeUnit.DAYS)
                .setInputData(workDataOf("x_days" to x))
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("cut_reminder", ExistingWorkPolicy.REPLACE, work)
        }
    }

    LaunchedEffect(isLoggedIn, refreshTrigger) {
        if (!isLoggedIn) return@LaunchedEffect
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        isRefreshing = true
        loadCutsData()
        isRefreshing = false
    }

    // Poll while QR is shown so customer sees "Cut registered successfully!" immediately
    LaunchedEffect(qrToken) {
        if (qrToken.isEmpty() || !isLoggedIn) return@LaunchedEffect
        val initialCount = cuts.size
        while (qrToken.isNotEmpty()) {
            kotlinx.coroutines.delay(2000)
            loadCutsData()
            if (cuts.size > initialCount) {
                qrToken = ""
                cutSuccessMsg = "Cut registered successfully!"
                break
            }
        }
    }

    if (!isLoggedIn) {
        Text("Sign in on the Account tab to view your cuts.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }

    PullToRefreshBox(
        isRefreshing = isRefreshing,
        onRefresh = {
            scope.launch {
                isRefreshing = true
                loadCutsData()
                isRefreshing = false
            }
        }
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (cutSuccessMsg.isNotEmpty()) {
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFD1FAE5))) {
                        Text(
                            cutSuccessMsg,
                            modifier = Modifier.padding(12.dp),
                            color = Color(0xFF065F46),
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        if (shouldNotify) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFFEF3C7))) {
                    Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Filled.ContentCut, contentDescription = null, tint = Color(0xFF92400E))
                        Text(
                            "It has been $x+ days. Time for a fresh cut!",
                            color = Color(0xFF92400E)
                        )
                    }
                }
            }
        }
        item {
            Card() {
                Column(Modifier.padding(16.dp)) {
                    Text("Loyalty Progress", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Spacer(Modifier.height(4.dp))
                    Text("$stars / $n stars toward your free cut", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(8.dp))
                    LinearProgressIndicator(
                        progress = { (stars.toFloat() / n.coerceAtLeast(1)).coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(12.dp))
                    Button(
                        onClick = {
                            scope.launch {
                                val res = ApiClient.postJson("/api/cuts/qr")
                                qrToken = res.getString("token")
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Register Cut")
                    }
                }
            }
        }
        if (qrToken.isNotEmpty()) {
            item {
                Card() {
                    Column(
                        Modifier.fillMaxWidth().padding(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("Show to Barber", fontWeight = FontWeight.SemiBold)
                        Spacer(Modifier.height(8.dp))
                        val bmp = remember(qrToken) { generateQrBitmap(qrToken) }
                        Image(bitmap = bmp.asImageBitmap(), contentDescription = "QR", modifier = Modifier.size(180.dp))
                        Spacer(Modifier.height(6.dp))
                        Text(qrToken, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
        item { Text("Cut Timeline", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
        items(cuts) { (date, isFree) ->
            Card() {
                Row(
                    Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(date.take(10), fontWeight = FontWeight.Medium)
                    Text(if (isFree) "Free Cut" else "Paid Cut", color = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
    }
}

@Composable
fun StylesScreen(isLoggedIn: Boolean) {
    val scope = rememberCoroutineScope()
    var styles by remember { mutableStateOf(listOf<JSONObject>()) }
    var selectedStyle by remember { mutableStateOf<JSONObject?>(null) }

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
        Text("Sign in on the Account tab to view styles.", color = MaterialTheme.colorScheme.onSurfaceVariant)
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
            val starColor by animateColorAsState(if (isFav) Color(0xFFF59E0B) else MaterialTheme.colorScheme.outline, label = "favColor")
            val imgUrl = item.getString("image_url").let {
                if (it.startsWith("/")) "${ApiClient.BASE_URL}$it" else it
            }

            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                modifier = Modifier.clickable { selectedStyle = item }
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

    selectedStyle?.let { style ->
        val fullUrl = style.getString("image_url").let {
            if (it.startsWith("/")) "${ApiClient.BASE_URL}$it" else it
        }
        Dialog(onDismissRequest = { selectedStyle = null }) {
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    AsyncImage(
                        model = fullUrl,
                        contentDescription = style.getString("name"),
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxWidth().aspectRatio(1f)
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(style.getString("name"), fontWeight = FontWeight.Bold, fontSize = 20.sp)
                    Spacer(Modifier.height(12.dp))
                    Button(onClick = { selectedStyle = null }, modifier = Modifier.fillMaxWidth()) {
                        Text("Close")
                    }
                }
            }
        }
    }
}

@Composable
fun ReviewScreen(isLoggedIn: Boolean) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var rating by remember { mutableIntStateOf(0) }
    var feedback by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("") }

    if (!isLoggedIn) {
        Text("Sign in on the Account tab to leave a review.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }

    Card() {
        Column(Modifier.padding(16.dp)) {
            Text("Rate Your Experience", fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Row(Modifier.padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                (1..5).forEach { s ->
                    val selected = s <= rating
                    IconButton(onClick = {
                        rating = s
                        if (s >= 4) {
                            scope.launch {
                                val res = ApiClient.postJson("/api/reviews", JSONObject().put("rating", s))
                                val url = res.optString("maps_url", "")
                                if (url.isNotEmpty()) {
                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                }
                                status = "Thank you for your rating!"
                            }
                        }
                    }) {
                        Icon(
                            imageVector = if (selected) Icons.Filled.Star else Icons.Filled.StarBorder,
                            contentDescription = "$s stars",
                            tint = if (selected) Color(0xFFF59E0B) else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(34.dp)
                        )
                    }
                }
            }
            if (rating in 1..3) {
                OutlinedTextField(
                    value = feedback,
                    onValueChange = { feedback = it },
                    label = { Text("Share your feedback") },
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = {
                        scope.launch {
                            ApiClient.postJson("/api/reviews", JSONObject().put("rating", rating).put("feedback", feedback))
                            feedback = ""
                            status = "Private feedback sent to admin."
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Send Private Feedback") }
            }
            if (status.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Text(status, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun AccountScreen(isLoggedIn: Boolean, onAuthChange: (Boolean) -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("user_auth_prefs", Context.MODE_PRIVATE) }
    val scope = rememberCoroutineScope()
    var isRegister by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf(prefs.getString("saved_email", "") ?: "") }
    var password by remember { mutableStateOf("") }
    var referral by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var profile by remember { mutableStateOf<JSONObject?>(null) }

    val autofill = LocalAutofill.current
    val autofillTree = LocalAutofillTree.current
    val emailNode = remember { AutofillNode(autofillTypes = listOf(AutofillType.EmailAddress, AutofillType.Username), onFill = { email = it }) }
    val passNode = remember { AutofillNode(autofillTypes = listOf(AutofillType.Password), onFill = { password = it }) }
    SideEffect {
        autofillTree += emailNode
        autofillTree += passNode
    }

    LaunchedEffect(isLoggedIn) {
        if (isLoggedIn) {
            runCatching { profile = ApiClient.getJson("/api/auth/me") }
        }
    }

    if (!isLoggedIn) {
        Card() {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = !isRegister, onClick = { isRegister = false }, label = { Text("Sign In") })
                    FilterChip(selected = isRegister, onClick = { isRegister = true }, label = { Text("Create Account") })
                }
                if (isRegister) {
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, modifier = Modifier.fillMaxWidth())
                }
                OutlinedTextField(
                    value = email, onValueChange = { email = it }, label = { Text("Email") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth()
                        .onGloballyPositioned { emailNode.boundingBox = it.boundsInWindow() }
                        .onFocusChanged { if (it.isFocused) autofill?.requestAutofillForNode(emailNode) else autofill?.cancelAutofillForNode(emailNode) }
                )
                OutlinedTextField(
                    value = password, onValueChange = { password = it },
                    label = { Text("Password") }, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    modifier = Modifier.fillMaxWidth()
                        .onGloballyPositioned { passNode.boundingBox = it.boundsInWindow() }
                        .onFocusChanged { if (it.isFocused) autofill?.requestAutofillForNode(passNode) else autofill?.cancelAutofillForNode(passNode) }
                )
                if (isRegister) {
                    OutlinedTextField(value = referral, onValueChange = { referral = it }, label = { Text("Referral Code") }, modifier = Modifier.fillMaxWidth())
                }
                Button(
                    onClick = {
                        scope.launch {
                            error = ""
                            runCatching {
                                val path = if (isRegister) "/api/auth/register" else "/api/auth/login"
                                val body = JSONObject().put("email", email).put("password", password)
                                if (isRegister) {
                                    if (name.isNotBlank()) body.put("name", name)
                                    if (referral.isNotBlank()) body.put("referral_code", referral)
                                }
                                val res = ApiClient.postJson(path, body)
                                val userObj = res.getJSONObject("user")
                                if (userObj.getString("role") != "user") {
                                    throw RuntimeException("Admin accounts cannot sign in here")
                                }
                                ApiClient.token = res.getString("token")
                                prefs.edit().putString("token", ApiClient.token).putString("saved_email", email).apply()
                                profile = userObj
                                onAuthChange(true)
                            }.onFailure { error = it.message ?: "Error" }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (isRegister) "Create Account" else "Sign In") }
                if (error.isNotEmpty()) Text(error, color = Color.Red)
            }
        }
    } else {
        val p = profile
        Card() {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(p?.optString("email") ?: "", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text("Stars: ${p?.optInt("stars") ?: 0}  •  Referrals: ${p?.optInt("referrals_count") ?: 0}")
                Text("Total Cuts: ${p?.optInt("total_cuts") ?: 0}  •  Free Claimed: ${p?.optInt("free_cuts_claimed") ?: 0}")
                Text("Referral Code: ${p?.optString("referral_code") ?: ""}", fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                Button(onClick = {
                    ApiClient.token = ""
                    prefs.edit().remove("token").apply()
                    profile = null
                    onAuthChange(false)
                }) { Text("Sign Out") }
            }
        }
    }
}

private fun generateQrBitmap(content: String, size: Int = 512): Bitmap {
    val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, size, size)
    return Bitmap.createBitmap(size, size, Bitmap.Config.RGB_565).apply {
        for (x in 0 until size) {
            for (y in 0 until size) {
                setPixel(x, y, if (matrix[x, y]) android.graphics.Color.BLACK else android.graphics.Color.WHITE)
            }
        }
    }
}
