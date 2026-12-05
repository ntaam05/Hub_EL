# Hub-EL Mobile (`hub_el_mobile`)

Ứng dụng di động **Flutter Android** của hệ sinh thái **Hub-EL** (Clean Architecture, `flutter_bloc` / `Cubit`, Dio, Socket.IO, Pronunciation Trainer).

---

## 🧱 Yêu Cầu Hệ Thống

- **Flutter SDK**: kênh `stable` đáp ứng **Dart SDK `^3.13.3`** (xem [pubspec.yaml](pubspec.yaml))
- **Java 17 (JDK 17)**: bắt buộc cho Android Gradle build ([android/app/build.gradle.kts](android/app/build.gradle.kts))
- **Android Studio / Android SDK + `adb`**: Android Emulator hoặc thiết bị Android thật đã bật *USB Debugging*
- **Backend Hub-EL** đang chạy tại cổng `3000` (`cd ../hub-el && node server.js`)

---

## ⚙️ Cài Đặt & Chạy Ứng Dụng

### 1. Tải dependencies Flutter

```bash
cd hub_el_mobile
flutter pub get
```

### 2. Chọn đúng môi trường kết nối Backend (`app_environment.dart`)

Địa chỉ kết nối mặc định được quản lý trong [lib/core/constants/app_environment.dart](lib/core/constants/app_environment.dart):

- **Cách A — Chạy trên Android Emulator** *(mặc định `http://10.0.2.2:3000`)*:
  ```bash
  flutter run
  ```

- **Cách B — Chạy trên điện thoại Android thật qua cáp USB (ADB Reverse)** *(chuyển sang `http://127.0.0.1:3000`)*:
  1. Kiểm tra thiết bị đã nhận kết nối USB:
     ```bash
     adb devices
     ```
  2. Chuyển tiếp cổng `3000` từ điện thoại về máy dev:
     ```bash
     adb reverse tcp:3000 tcp:3000
     ```
  3. Chạy ứng dụng với cờ bật ADB Reverse:
     ```bash
     flutter run --dart-define=USE_ADB_REVERSE=true
     ```
     *(Hoặc dùng `--dart-define=ANDROID_DEV_TARGET=usb`, hoặc chỉ định URL tùy chỉnh qua `--dart-define=API_BASE_URL=http://<ip>:3000` mà không cần sửa source code.)*

> **Lưu ý mạng HTTP local**: `android/app/src/debug/AndroidManifest.xml` bật `android:usesCleartextTraffic="true"` cho bản debug local, còn `src/main/AndroidManifest.xml` giữ `false` cho bản release HTTPS.

---

## 🔐 Cấu Hình Google Sign-In & SHA-1 Trên Máy Mới

- **Android Package Name**: `com.example.hub_el_mobile`
- **Web OAuth Client ID (`GOOGLE_SERVER_CLIENT_ID`)**: đã cấu hình mặc định trong `app_environment.dart` (là Web Client ID công khai, không phải secret; có thể override qua `--dart-define=GOOGLE_SERVER_CLIENT_ID=...`). Giá trị này **phải khớp** với `AUTH_GOOGLE_ID` trong `hub-el/.env` của Backend.
- **Đăng ký SHA-1 cho từng máy thành viên**: mỗi máy tính mới có một `debug.keystore` riêng. Nếu chưa đăng ký SHA-1 của máy bạn trên Google Cloud Console, đăng nhập Google trên Android sẽ lỗi `ApiException: 10` (`DEVELOPER_ERROR`).

Lấy mã **SHA-1** debug của máy bạn:
- **Windows (PowerShell / CMD)**:
  ```powershell
  keytool -list -v -keystore "$env:USERPROFILE\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
  ```
- **Linux / macOS**:
  ```bash
  keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
  ```
Copy dòng `SHA1` và thêm vào Android OAuth 2.0 Client (`com.example.hub_el_mobile`) trong Google Cloud Console *(không sửa `app_environment.dart` và tuyệt đối không commit file `.keystore` / `.jks` / `key.properties`)*.

---

## 🎙️ Tính Năng Luyện Phát Âm (Pronunciation Trainer)

- Quyền micro `android.permission.RECORD_AUDIO` đã được khai báo trong `android/app/src/main/AndroidManifest.xml`.
- App ghi âm WAV PCM 16-bit mono 16kHz và gọi các endpoint Backend (`/api/v1/vocabulary/pronunciation/{metadata,assess,reference-audio}`).
- Để chấm điểm phát âm tiếng Anh trên Mobile, Backend (`hub-el`) cần bật sẵn **Pronunciada Sidecar** (`PRONUNCIATION_PROVIDER="pronunciada"` và `PRONUNCIADA_INTERNAL_TOKEN` đã cấu hình).

---

## 🧪 Kiểm Thử & Khắc Phục Lỗi Thường Gặp

```bash
cd hub_el_mobile
flutter analyze
flutter test
```

| Lỗi gặp phải | Nguyên nhân & Cách xử lý |
| --- | --- |
| `DioExceptionType.connectionError: No route to host` tới `10.0.2.2:3000` trên máy thật | Chạy `adb reverse tcp:3000 tcp:3000` và chạy lại với `--dart-define=USE_ADB_REVERSE=true` |
| Backend trả `503 AUTH_SERVICE_UNAVAILABLE` khi đăng nhập / gọi API | Kiểm tra `hub-el/.env`: cần bật Redis hoặc đặt `ALLOW_INSECURE_LOCAL_NO_REDIS="true"` (và comment `REDIS_URL`) |
| Google Sign-In lỗi `ApiException: 10` | Kiểm tra SHA-1 của `~/.android/debug.keystore` đã được thêm vào Android OAuth Client chưa và `AUTH_GOOGLE_ID` ở backend có khớp `GOOGLE_SERVER_CLIENT_ID` không |
| `flutter pub get` báo lỗi phiên bản Dart SDK | Nâng cấp Flutter lên bản ổn định mới nhất đáp ứng Dart `^3.13.3` |

---

## 🔐 Cấu Hình Dùng Chung vs Cấu Hình Local

- **Dùng chung (trong Git)**: `pubspec.yaml`, `pubspec.lock`, `analysis_options.yaml`, `android/app/build.gradle.kts`, `AndroidManifest.xml`, `lib/core/constants/app_environment.dart`.
- **Local từng máy (KHÔNG commit)**: `~/.android/debug.keystore`, `android/key.properties` / release keystore (`.jks`), file `google-services.json` nội bộ (nếu có) và các secret cá nhân.
