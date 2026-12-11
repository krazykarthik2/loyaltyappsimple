# Blade & Co. — Barber Loyalty Reward System

A full-stack barber shop loyalty platform powered by a local **Express + Node.js + SQLite (`node:sqlite`)** backend, a **Dash** management web app, and two native **Jetpack Compose + Kotlin** Android apps (**User App** and **Admin App**).

---

## Architecture

- **`backend/`**: Express server (`http://localhost:3000`) with SQLite database (`loyalty.db`), HMAC-SHA256 token authentication (`crypto.timingSafeEqual` + 24h expiration), `crypto.scryptSync` password hashing with per-user 16-byte salts, and local PNG image storage (`backend/uploads/`).
- **`userloyaltyreward-android/`**: Customer-facing Jetpack Compose + Kotlin app (`com.barber.userloyalty`).
- **`adminloyaltyreward-android/`**: Barber/Admin-facing Jetpack Compose + Kotlin app (`com.barber.adminloyalty`).
- **`dash/`**: Local desktop web dashboard (`http://localhost:3000/dash`) for live analytics, loyalty settings (`n`, `x`, `maps_url`), and style management (add/edit/delete with client-side PNG compression).

---

## User App (`userloyaltyreward-android`)

Tab order from left to right: **Cut**, **Styles**, **Review**, **Account**.

### 1. Cut Tab
- **Cut Reminder Banner**: Automatically notifies the user if `days_since_last_cut >= x` (configured in backend, default `x = 28` days).
- **Loyalty Progress**: Displays stars earned toward the next free cut (`n = 4` stars = 1 free cut; every 5th cut is free).
- **Register Cut (QR)**: Generates a cryptographically random, single-use, 10-minute expiring QR token (`CUT-...`) rendered as a scannable QR code via ZXing.
- **Cut Timeline**: Chronological history of past cuts showing dates and whether each was a **Paid Cut** or **Free Cut 🎉**.

![User Cut](screenshots/user_cut.png)

### 2. Styles Tab
- **2-Column Grid**: Displays barber haircut styles with photos and names.
- **Animated Favoriting**: Tapping `★` pins favorite styles to the top of the grid in alphabetical order, followed by non-favorites in alphabetical order, with smooth scale and color transitions.

![User Styles](screenshots/user_styles.png)

### 3. Review Tab
- **5-Star Rating**:
  - **4 or 5 Stars**: Records the positive review in the backend and redirects the user to the configured Google Maps review URL.
  - **1–3 Stars**: Opens a private feedback form and submits the feedback directly to the Admin in the backend.

![User Review](screenshots/user_review.png)

### 4. Account Tab
- **Email & Password Authentication**: Sign in or create a new account (with optional referral code).
- **Star & Referral System**:
  - `1 Paid Cut = 1 Star`
  - `2 Referrals = 1 Star`
  - `n Stars = 1 Free Cut` (redeemed automatically on the next cut, carrying over any extra stars).
- **Referral Code**: Displays the user's unique referral code to share with friends.

![User Account](screenshots/user_account.png)

---

## Admin App (`adminloyaltyreward-android`)

Tab order from left to right: **Cuts**, **Styles**, **Review**, **Account**.

### 1. Cuts Tab (4-Step Anti-Fraud Flow)
1. **Scan Customer QR**: Admin scans or enters the customer's QR token (`POST /api/admin/cuts/lookup`) to identify the customer and retrieve their previous cut photo.
2. **Capture Customer Photo**: Admin takes a live photo of the customer in person.
3. **Compare & Authorize**: Displays the **Current Photo** side-by-side with that customer's **Previous Cut Photo** so the barber can verify it is the same person:
   - **Go Back** (Red) to retake/cancel.
   - **Authorize** (Green) to submit to `POST /api/admin/cuts/register`.
4. **Result Screen**: Displays **Free Cut 🎉** (if `stars >= n`, deducting `n` stars) or **Normal Cut ✂️** (adding `+1` star).

![Admin Cuts](screenshots/admin_cuts.png)

### 2. Styles Tab
- **View & Favorite Only**: Displays the 2-column haircut styles grid with animated `★` favoriting (same as the user app). Admins cannot add, edit, or delete styles from the mobile app.

![Admin Styles](screenshots/admin_styles.png)

### 3. Review Tab
- **Google Maps Redirects**: Shows the total count of users who rated 4–5 stars and were sent to Google Maps.
- **Private Feedbacks**: Lists all `< 4` star private feedbacks with user email, star rating, and message.

![Admin Review](screenshots/admin_review.png)

### 4. Account Tab
- Admin email & password sign-in and sign-out.

![Admin Account](screenshots/admin_account.png)

---

## Dash App (`http://localhost:3000/dash`)

Runs on the host computer alongside the backend:
- **Dashboard**: Live counts of Google Maps redirects, private feedbacks, total cuts given, free cuts given, and recent cuts log.
- **Styles Management**: Add, edit, and delete styles. Uploaded images are auto-compressed locally via `<canvas>` into standard PNG format and stored in `backend/uploads/`.
- **Settings**: Prefills and updates `n` (stars for a free cut), `x` (days before cut reminder), and `maps_url` (Google Maps review link).

---

## Running Locally

```powershell
# 1. Start the Express + SQLite backend
node backend/server.js

# 2. Build & install Android apps onto a running emulator
$env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"

Push-Location userloyaltyreward-android
& "C:\Users\karthikkrazy\.gradle\wrapper\dists\gradle-8.9-bin\90cnw93cvbtalezasaz0blq0a\gradle-8.9\bin\gradle.bat" installDebug
Pop-Location

Push-Location adminloyaltyreward-android
& "C:\Users\karthikkrazy\.gradle\wrapper\dists\gradle-8.9-bin\90cnw93cvbtalezasaz0blq0a\gradle-8.9\bin\gradle.bat" installDebug
Pop-Location
```

### Demo Credentials
- **User**: `user@barber.local` / `user123`
- **Admin**: `admin@barber.local` / `admin123`
