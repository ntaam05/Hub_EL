# 🚀 Hub-EL Web & Backend (`hub-el`)

Ứng dụng Web & REST API Backend của **Hub-EL**, xây dựng trên **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Prisma 6 (Microsoft SQL Server)**, **Auth.js v5**, **Socket.IO 4** và **Pronunciada Python Sidecar**.

---

## 🧱 Yêu Cầu Hệ Thống

- **Node.js**: `>= 20.9.0` (yêu cầu cho Next.js `16.2.3`)
- **Microsoft SQL Server**: cổng `1433`, bật TCP/IP và Mixed Mode Auth (trên Linux/macOS có thể chạy bằng Docker `mcr.microsoft.com/mssql/server`)
- **Python**: `3.10` – `3.13` (khuyến nghị `3.11`) để chạy **Pronunciada Sidecar** tại `http://127.0.0.1:8001` (trên Linux cài thêm `libsndfile1`)
- **Redis**: Redis local / Docker hoặc Upstash REST *(tùy chọn ở dev nếu bật `ALLOW_INSECURE_LOCAL_NO_REDIS="true"`)*

---

## ⚙️ Cài Đặt & Chạy Trên Máy Mới

### 1. Cài dependencies Node.js

```bash
cd hub-el
npm install
```

### 2. Tạo cấu hình môi trường cục bộ (`.env`)

Sao chép từ file mẫu dùng chung (không sửa `.env.example` và **tuyệt đối không commit** `.env`, `.env.local` hoặc secret thật):

- **Windows (PowerShell)**: `copy .env.example .env`
- **Linux / macOS**: `cp .env.example .env`

#### Các biến môi trường cốt lõi trong `hub-el/.env`:

```env
# 1. SQL Server local từng máy
DATABASE_URL="sqlserver://localhost:1433;database=hub_el;user=sa;password=your_password;encrypt=true;trustServerCertificate=true;"

# 2. Canonical URLs & Auth Secret (chạy 'npx auth secret' để tự sinh giá trị riêng)
APP_URL="http://localhost:3000"
AUTH_URL="http://localhost:3000"
NEXTAUTH_URL="http://localhost:3000"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
AUTH_SECRET="your_random_auth_secret_64_characters"

# 3. Redis (CHỌN 1 TRONG 2 CÁCH CHO DEV):
# Cách A (Khuyến nghị): Chạy Redis local / Upstash
REDIS_URL="redis://localhost:6379"
# Cách B (Dev local không cài Redis): Comment REDIS_URL ở trên và bật dòng dưới:
# ALLOW_INSECURE_LOCAL_NO_REDIS="true"

# 4. Pronunciada Sidecar (luyện phát âm tiếng Anh cục bộ trên 127.0.0.1:8001)
PRONUNCIATION_PROVIDER="pronunciada"
PRONUNCIADA_SERVER_URL="http://127.0.0.1:8001"
# Tự sinh một chuỗi bí mật riêng trên máy bạn (không để trống, không dùng chung key prod)
PRONUNCIADA_INTERNAL_TOKEN="your_local_random_internal_token"
PRONUNCIADA_TIMEOUT_MS="5000"
PRONUNCIADA_AUTOSTART="true"
# Lần chạy đầu cần tải ~50MB model ONNX -> nên đặt 120000 để tránh timeout 15s
PRONUNCIADA_STARTUP_TIMEOUT_MS="120000"
# Tùy chọn: mặc định Sidecar tự dùng thư mục temp hệ thống
# PRONUNCIADA_CACHE="<path-to-local-model-cache>"

# 5. Tùy chọn / Theo tính năng test:
# GEMINI_API_KEYS="your_gemini_api_key_1,your_gemini_api_key_2"
# YOUTUBE_API_KEYS="your_youtube_api_key_1,your_youtube_api_key_2"
# AUTH_GOOGLE_ID="your_google_client_id.apps.googleusercontent.com"
# AUTH_GOOGLE_SECRET="your_google_client_secret"
# AUTH_GITHUB_ID="your_github_client_id"
# AUTH_GITHUB_SECRET="your_github_client_secret"
# EMAIL_USER="your_email@gmail.com"
# EMAIL_PASS="your_app_password"
# MOMO_PARTNER_CODE="MOMOIQA420180417"
# MOMO_ACCESS_KEY="your_momo_access_key"
# MOMO_SECRET_KEY="your_momo_secret_key"
# MOMO_ENDPOINT="https://test-payment.momo.vn/v2/gateway/api/create"
```

> ⚠️ **Lưu ý quan trọng khi dùng kèm `.env.local`**:
> - `server.js` gọi `dotenv.config(".env")` trước rồi `dotenv.config(".env.local")` sau **không truyền `override`**. Do đó, nếu một biến đã khai báo trong `.env` (kể cả để giá trị rỗng `PRONUNCIADA_INTERNAL_TOKEN=`), `.env.local` sẽ **không ghi đè được**. Hãy chỉ khai báo biến ở một file hoặc xóa biến rỗng khỏi `.env`.
> - Nếu chạy Mobile app với **Google Sign-In**, `AUTH_GOOGLE_ID` ở backend phải khớp Web Client ID (`GOOGLE_SERVER_CLIENT_ID`) của app Flutter.
> - Nếu không chạy Redis và chưa bật `ALLOW_INSECURE_LOCAL_NO_REDIS="true"`, các API có rate-limit hoặc JWT revocation sẽ fail-closed và trả HTTP `503 AUTH_SERVICE_UNAVAILABLE`.

---

### 3. Thiết lập SQL Server & Prisma Migrations

Đảm bảo máy đã bật SQL Server cổng `1433` và tạo sẵn database trống (ví dụ `hub_el`).

<details>
<summary>Hướng dẫn nhanh bật TCP/IP (1433) và tài khoản <code>sa</code> trên Windows SQL Server</summary>

1. **Bật cổng 1433 (TCP/IP)**: Mở *SQL Server Configuration Manager* -> *SQL Server Network Configuration* -> *Protocols* -> chuột phải `TCP/IP` chọn *Enable* -> *Properties* -> tab *IP Addresses* -> mục `IPAll`: đặt `TCP Port = 1433`, xóa trống `TCP Dynamic Ports`.
2. **Bật Mixed Mode**: Mở *SSMS* -> chuột phải tên Server -> *Properties* -> *Security* -> chọn `SQL Server and Windows Authentication mode`.
3. **Kích hoạt `sa`**: *Security* -> *Logins* -> chuột phải `sa` -> *Properties* -> đặt mật khẩu mới -> *Status*: chọn `Grant` và `Enabled`.
4. **Restart SQL Server service** để áp dụng cấu hình.

</details>

Chạy sinh Prisma Client và áp dụng toàn bộ migrations (không dùng lẫn `db push` với `migrate deploy` khi đã có lịch sử migration):

```bash
cd hub-el
npx prisma generate
npx prisma migrate deploy
```

---

### 4. Tạo Python virtualenv & cài Pronunciada Sidecar

**Windows (PowerShell):**
```powershell
cd hub-el
python -m venv scripts\pronunciada-sidecar\.venv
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

Các dependencies được ghim trong [scripts/pronunciada-sidecar/requirements.txt](scripts/pronunciada-sidecar/requirements.txt): `pronunciada==1.1.7`, `starlette==1.10.0`, `uvicorn==0.55.0`, `python-multipart==0.0.34`.

---

### 5. Khởi chạy Custom Server (`server.js`)

Chỉ cần chạy **1 lệnh duy nhất** tại thư mục `hub-el`:

```bash
cd hub-el
node server.js
# hoặc: npm run dev
```

Hệ thống sẽ tự động:
1. Nạp `.env` / `.env.local`.
2. Nếu `PRONUNCIATION_PROVIDER="pronunciada"` và `PRONUNCIADA_AUTOSTART="true"`, tự khởi động **Pronunciada Sidecar** tại `http://127.0.0.1:8001` và chờ `/health` sẵn sàng. *(Lần đầu tải ~50 MB model ONNX vào `PRONUNCIADA_CACHE`.)*
3. Khởi động **Next.js 16 + REST API + Socket.IO** cùng trên **cổng `3000`** (`http://localhost:3000`).

Kiểm tra nhanh Sidecar đã sẵn sàng:
```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8001/health"
```

> **Chạy chế độ Production trên Windows (PowerShell)**: Script `"start"` trong `package.json` dùng cú pháp POSIX (`NODE_ENV=production node server.js`), trên Windows PowerShell hãy chạy:
> ```powershell
> npm run build
> $env:NODE_ENV="production"; node server.js
> ```

---

## 🔐 Cấu Hình Dùng Chung vs Cấu Hình Local

- **Dùng chung (trong Git)**: `package.json`, `package-lock.json`, `.env.example`, `server.js`, `prisma/schema.prisma`, `prisma/migrations/*`, `scripts/pronunciada-sidecar/{requirements.txt,server.py,sidecar-manager.mjs,start-sidecar.bat,stop-sidecar.bat}`.
- **Local từng máy (KHÔNG commit)**: `.env`, `.env.local`, `.venv/`, cache model ONNX (`PRONUNCIADA_CACHE`), `.hubel-storage/`, database SQL Server cục bộ, toàn bộ token/API keys/secrets.

---

## 📚 Công Nghệ Sử Dụng

- **Frontend / Fullstack**: Next.js `16.2.3`, React `19.2.4`, TypeScript `5.9`, Tailwind CSS `4`, Shadcn/ui, TanStack React Query
- **Database & Auth**: Prisma `6.19.3` + Microsoft SQL Server, Auth.js (`next-auth` v5 beta), `jose`, `bcryptjs`
- **Realtime & Speech**: Socket.IO `4.8.3`, Pronunciada `1.1.7` (Python Sidecar cục bộ trên `127.0.0.1:8001`)
