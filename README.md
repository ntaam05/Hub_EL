# Hub-EL — Nền Tảng Học Tập Trực Tuyến Tương Tác & Gamification

Dự án monorepo chứa toàn bộ mã nguồn hệ sinh thái **Hub-EL**, bao gồm ứng dụng Web/Backend (**Next.js 16**, Prisma, Microsoft SQL Server, Socket.IO), **Pronunciada Python Sidecar** (chấm phát âm tiếng Anh cục bộ) và ứng dụng di động Native (**Flutter Android**, Clean Architecture + BLoC/Cubit).

---

## ✨ Tính Năng Nổi Bật (Web & Mobile)

- **Học qua Video YouTube & AI Quiz**: Tìm kiếm, dán link YouTube hoặc học theo khóa học (Playlist), theo dõi tiến độ xem, tự động sinh câu hỏi trắc nghiệm bằng Gemini AI, lưu lịch sử làm bài và ôn tập lại trong **Góc Luyện Tập** (`/quizzes`, `/historyquizz`).
- **Phân Tích Học Tập Thích Ứng (Adaptive Learning)**:
  - Theo dõi tỉ lệ thành thạo (`%`) riêng cho từng video/chủ đề và biểu đồ tiến bộ theo từng lần học.
  - **Trợ lý học tập AI** phân tích toàn bộ các bài quiz đã làm, chỉ ra thứ tự ưu tiên ôn tập và hướng dẫn ôn tập cụ thể.
  - **Gợi ý cho bạn** bám sát hướng dẫn của AI kèm tìm thêm video liên quan trên YouTube.
  - Mục **Cần cải thiện** có nút **Cải thiện** mở thẳng tới bài tập tương ứng trong Góc Luyện Tập (được làm nổi bật), cho phép làm lại và tự động đánh giá lại `%` thành thạo.
- **Wiki Tri Thức, Gacha & Luyện Phát Âm AI**:
  - Quay thẻ Wiki (có hệ thống Pity & đổi Bụi Sao), học đọc hiểu và lưu từ vựng đa ngôn ngữ vào **Kho Từ Vựng**.
  - **Luyện phát âm tiếng Anh AI**: nghe phát âm mẫu, ghi âm trực tiếp và chấm điểm từng âm vị qua **Pronunciada Sidecar** (local miễn phí) hoặc **Azure Speech**.
- **Trung Tâm Thông Báo (Notification Center)**:
  - Chuông thông báo + badge số chưa đọc trên thanh header (Web & Mobile) và trang `/notifications`, cập nhật realtime qua Socket.IO.
  - Phân loại rõ ràng: *Phần thưởng* (xem video, làm quiz, nhiệm vụ ngày, duyệt báo cáo +5 xu), *Học tập* (thăng cấp, nắm vững chủ đề), *Cửa hàng & Wiki* (mua gói PRO/Ngọc, đổi vật phẩm, roll thẻ hiếm), *Xã hội* (kết bạn) và *Hệ thống*.
- **Cộng Đồng, Bảng Xếp Hạng & Gamification**: Chat realtime 1-1 / nhóm, tặng thẻ Wiki, chuỗi ngày học (Streak + Streak Freeze), nhiệm vụ hằng ngày, thành tựu/huy hiệu, cửa hàng vật phẩm và thanh toán MoMo.
- **Kiểm Duyệt Video & Thưởng Báo Cáo (+5 xu)**: Người dùng báo cáo video vi phạm kèm mô tả chi tiết (Web & Mobile); Admin duyệt cấm video sẽ tự động thưởng `+5 xu` và gửi thông báo cho người báo cáo.
- **Chế độ Ngoại tuyến & Ghi nhớ đăng nhập**: Hỗ trợ ôn tập khi mất mạng trên Mobile và tùy chọn **Ghi nhớ tôi (Remember Me)** đồng bộ trên cả Web và Mobile.

---

## 📁 Cấu Trúc Dự Án

```tree
Hub_EL/
├── hub-el/                                  # Web & Backend (Next.js 16, React 19, Prisma 6, Socket.IO 4)
│   ├── server.js                            # Custom Server (Next.js + Socket.IO trên cổng 3000 + Sidecar manager)
│   ├── src/                                 # Mã nguồn Next.js (App Router, API v1, Actions, Services, Components)
│   ├── prisma/                              # schema.prisma & Migrations cho Microsoft SQL Server
│   ├── scripts/
│   │   ├── pronunciada-sidecar/             # Sidecar Python luyện phát âm (127.0.0.1:8001) + requirements.txt
│   │   └── test_*.ts                        # Kịch bản kiểm thử Backend / Adaptive / Security / Pronunciation
│   ├── docs/                                # Đặc tả & báo cáo kỹ thuật Web/Backend
│   ├── package.json                         # Dependencies Node.js
│   └── .env.example                         # Mẫu biến môi trường dùng chung (không chứa secret)
│
├── hub_el_mobile/                           # Ứng dụng di động Flutter Android
│   ├── lib/                                 # Mã nguồn Dart (core, features, shared)
│   ├── test/                                # Unit & Widget tests Flutter
│   ├── android/                             # Cấu hình Native Android (JDK 17, Gradle, Manifest, Hub-EL Icon)
│   ├── docs/                                # API Contract, Design System & tài liệu kỹ thuật Mobile
│   ├── pubspec.yaml                         # Dependencies Flutter (Dart ^3.13.3)
│   └── README.md                            # Hướng dẫn setup Emulator, USB ADB Reverse & Google Sign-In SHA-1
│
├── .gitignore                               # Loại trừ node_modules, .next, build, .venv, .hubel-storage, .env*
├── docker-compose.yml                       # Triển khai 1 lệnh: SQL Server + Redis + Pronunciada AI + Web/API
└── README.md                                # Hướng dẫn onboarding tổng quan
```

---

## 🧱 Yêu Cầu Hệ Thống

- **Node.js**: `>= 20.9.0` (tương thích Next.js 16 & React 19)
- **Microsoft SQL Server**: cổng `1433` (Windows cài SQL Server + bật TCP/IP; Linux/macOS có thể chạy qua Docker `mssql/server`)
- **Python**: `3.10` – `3.13` (khuyến nghị `3.11`, kèm `venv` và `pip`; trên Linux cần cài thêm `libsndfile1` cho `soundfile`)
- **Redis** *(khuyến nghị)* hoặc chạy chế độ dev local không Redis qua cờ `ALLOW_INSECURE_LOCAL_NO_REDIS="true"`
- **Flutter SDK & Android Toolchain**:
  - Flutter SDK có **Dart `^3.13.3`**
  - **Java 17 (JDK 17)**
  - Android Studio / Android SDK + `adb` (Android Emulator hoặc thiết bị thật bật USB Debugging)

---

## 🚀 Hướng Dẫn Setup & Khởi Chạy Từ Đầu (Nhánh `main`)

### Bước 1: Clone repo & cài Backend / Web (`hub-el`)

```bash
git clone https://github.com/ntaam05/Hub_EL.git
cd Hub_EL
git checkout main
cd hub-el
npm install
```

### Bước 2: Tạo file `.env` cục bộ từ `.env.example`

- **Windows (PowerShell)**: `copy .env.example .env`
- **Linux / macOS**: `cp .env.example .env`

Cập nhật tối thiểu các biến sau trong `hub-el/.env` (hoặc `hub-el/.env.local`):

1. **`DATABASE_URL`**: Trỏ tới database SQL Server cục bộ của bạn (ví dụ `HubEL_DB`).
2. **`AUTH_SECRET`**: Chạy `npx auth secret` để tự sinh khóa riêng cho máy bạn.
3. **Feature Flags**:
   - `FEATURE_ADAPTIVE="true"` *(bật Phân tích học tập Adaptive Learning)*
   - `FEATURE_OFFLINE="true"` *(bật đồng bộ chế độ ngoại tuyến)*
4. **Redis (bắt buộc chọn 1 trong 2)**:
   - *Có Redis local/Upstash*: Giữ `REDIS_URL="redis://localhost:6379"` (hoặc cấu hình `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`).
   - *Không cài Redis (chỉ dev local)*: Comment `# REDIS_URL=...` và đặt `ALLOW_INSECURE_LOCAL_NO_REDIS="true"`. *(Nếu để `REDIS_URL` mà chưa bật Redis, các API yêu cầu auth/rate-limit sẽ trả HTTP `503 AUTH_SERVICE_UNAVAILABLE`.)*
5. **Pronunciada Sidecar (luyện phát âm tiếng Anh cục bộ)**:
   - `PRONUNCIATION_PROVIDER="pronunciada"`
   - `PRONUNCIADA_SERVER_URL="http://127.0.0.1:8001"`
   - `PRONUNCIADA_INTERNAL_TOKEN="<token-bí-mật-riêng-của-máy-bạn>"` *(bắt buộc non-empty)*
   - `PRONUNCIADA_TIMEOUT_MS="5000"`
   - `PRONUNCIADA_AUTOSTART="true"`
   - `PRONUNCIADA_STARTUP_TIMEOUT_MS="120000"` *(nên để `120000` ở lần chạy đầu để tải xong ~50 MB model ONNX)*
   - `PRONUNCIADA_CACHE` *(tùy chọn; nếu bỏ trống Sidecar dùng thư mục temp cục bộ của hệ điều hành)*
6. **Tùy chọn theo tính năng**: `GEMINI_API_KEYS`, `YOUTUBE_API_KEYS`, `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`, `EMAIL_USER` / `EMAIL_PASS`, `MOMO_*`.

> ⚠️ **Lưu ý cách nạp `.env` và `.env.local` trong `server.js`**: `server.js` nạp `.env` trước rồi `.env.local` sau **không ghi đè** biến đã tồn tại. Không khai báo trùng key (đặc biệt để giá trị rỗng ở `.env` rồi định nghĩa lại ở `.env.local`).

### Bước 3: Đồng bộ Database SQL Server (Prisma)

```bash
cd hub-el
npx prisma generate
npx prisma db push
# Hoặc chạy theo migration có sẵn: npx prisma migrate deploy
```

### Bước 4: Tạo Python virtualenv & cài dependencies Pronunciada Sidecar

**Windows (PowerShell — yêu cầu Python 3.10–3.13, khuyến nghị 3.11):**
```powershell
cd hub-el
py -3.11 -m venv scripts\pronunciada-sidecar\.venv
.\scripts\pronunciada-sidecar\.venv\Scripts\python.exe -m pip install --upgrade pip
.\scripts\pronunciada-sidecar\.venv\Scripts\python.exe -m pip install -r scripts\pronunciada-sidecar\requirements.txt
```

**Linux / macOS:**
```bash
cd hub-el
# Ubuntu/Debian: sudo apt-get install -y libsndfile1
python3 -m venv scripts/pronunciada-sidecar/.venv
./scripts/pronunciada-sidecar/.venv/bin/pip install --upgrade pip
./scripts/pronunciada-sidecar/.venv/bin/pip install -r scripts/pronunciada-sidecar/requirements.txt
```

### Bước 5: Khởi chạy Web + API + Socket.IO + Sidecar (1 lệnh duy nhất)

```bash
cd hub-el
npm run dev
# hoặc: node server.js
```

- **Web, REST API & Socket.IO**: `http://localhost:3000`
- **Pronunciada Sidecar** *(tự khởi động cùng `server.js`)*: `http://127.0.0.1:8001/health`

Xem chi tiết vận hành Sidecar tại [hub-el/scripts/pronunciada-sidecar/README.md](hub-el/scripts/pronunciada-sidecar/README.md) và hướng dẫn Backend đầy đủ tại [hub-el/README.md](hub-el/README.md).

### Bước 6: Cài đặt & chạy Flutter Android (`hub_el_mobile`)

```bash
cd hub_el_mobile
flutter pub get
```

- **Android Emulator** (mặc định dùng `http://10.0.2.2:3000`):
  ```bash
  flutter run
  ```
- **Điện thoại Android thật qua cáp USB (ADB Reverse)** (dùng `http://127.0.0.1:3000`):
  ```bash
  adb reverse tcp:3000 tcp:3000
  flutter run --dart-define=USE_ADB_REVERSE=true
  ```
- **Google Sign-In trên Android**: mỗi máy mới cần lấy **SHA-1** từ `~/.android/debug.keystore` cục bộ và thêm vào Android OAuth Client (`com.example.hub_el_mobile`) trên Google Cloud Console, đồng thời đảm bảo `AUTH_GOOGLE_ID` ở backend khớp Web Client ID trong `hub_el_mobile/lib/core/constants/app_environment.dart`.

Xem chi tiết tại [hub_el_mobile/README.md](hub_el_mobile/README.md).

---

## 🐳 Triển Khai Nhanh Bằng Docker Compose (1 Lệnh)

Nếu máy chủ hoặc máy cá nhân đã cài **Docker Desktop / Docker Engine**, bạn có thể khởi chạy toàn bộ hệ thống (**SQL Server 2022 + Redis 7 + Pronunciada AI Sidecar + Web/API/Socket.IO**) chỉ bằng 1 lệnh mà không cần cài Node.js, Python hay SQL Server thủ công:

```bash
# 1. Tạo file hub-el/.env từ hub-el/.env.example và điền các API key (AUTH_SECRET, GEMINI_API_KEYS, YOUTUBE_API_KEYS...)
cp hub-el/.env.example hub-el/.env

# 2. Build và khởi chạy toàn bộ 4 container
docker compose up -d --build

# 3. Xem log hoặc dừng hệ thống
docker compose logs -f web
docker compose down
```

- **Web & REST API**: `http://localhost:3000`
- **SQL Server**: `localhost:1433` · **Redis**: `localhost:6379` · **Pronunciada AI**: chạy nội bộ trong mạng Docker (`http://pronunciada:8001`).

---

## 🧪 Kiểm Thử Cơ Bản

```bash
# Kiểm tra TypeScript & test Backend (trong hub-el/)
cd hub-el
npx tsc --noEmit
npx tsx scripts/test_pronunciation_trainer.ts
npx tsx scripts/test_vocabulary_multilingual.ts
npx tsx scripts/test_phase6_security_audit.ts

# Kiểm tra phân tích tĩnh & test Flutter (trong hub_el_mobile/)
cd hub_el_mobile
flutter analyze
flutter test
```
