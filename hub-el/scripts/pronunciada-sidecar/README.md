# Pronunciada Local Sidecar (Development Only)

Dịch vụ Python chạy cục bộ trên **`127.0.0.1:8001`** (chỉ lắng nghe loopback) cho tính năng **Luyện phát âm tiếng Anh** của Hub-EL. **Không mở trực tiếp ra mạng LAN/Internet hoặc môi trường production.**

---

## 1. Yêu cầu & Cài đặt Virtualenv (`requirements.txt`)

- **Python**: `3.10` – `3.13` (khuyến nghị `3.11`).
- **Linux (Ubuntu/Debian)**: cài thêm thư viện hệ thống cho `soundfile`:
  ```bash
  sudo apt-get update && sudo apt-get install -y libsndfile1
  ```
- Cài đúng 4 dependencies trong [requirements.txt](requirements.txt) (`pronunciada==1.1.7`, `starlette==1.10.0`, `uvicorn==0.55.0`, `python-multipart==0.0.34`):

**Windows (PowerShell — đứng tại `hub-el`):**
```powershell
cd hub-el
python -m venv scripts\pronunciada-sidecar\.venv
.\scripts\pronunciada-sidecar\.venv\Scripts\python.exe -m pip install --upgrade pip
.\scripts\pronunciada-sidecar\.venv\Scripts\python.exe -m pip install -r scripts\pronunciada-sidecar\requirements.txt
```

**Linux / macOS (đứng tại `hub-el`):**
```bash
cd hub-el
python3 -m venv scripts/pronunciada-sidecar/.venv
./scripts/pronunciada-sidecar/.venv/bin/pip install --upgrade pip
./scripts/pronunciada-sidecar/.venv/bin/pip install -r scripts/pronunciada-sidecar/requirements.txt
```

### Thứ tự tự động tìm Python của `sidecar-manager.mjs`
1. Biến môi trường `PRONUNCIADA_PYTHON_PATH` (hỗ trợ đường dẫn tương đối tính từ `hub-el/`, đường dẫn tuyệt đối, hoặc tên lệnh trên `PATH`).
2. `.venv` hoặc `venv` trong `scripts/pronunciada-sidecar/`.
3. `.venv` hoặc `venv` trong thư mục gốc `hub-el/`.
4. `python` (Windows) hoặc `python3` (Linux/macOS) trên `PATH`.

---

## 2. Biến Môi Trường, Token Riêng & Model Cache

Cấu hình trong `hub-el/.env` (tuyệt đối **không commit** `.env` hoặc token thật):

```env
PRONUNCIATION_PROVIDER="pronunciada"
PRONUNCIADA_SERVER_URL="http://127.0.0.1:8001"

# Token nội bộ RIÊNG trên từng máy thành viên (bắt buộc non-empty, không chia sẻ/commit)
PRONUNCIADA_INTERNAL_TOKEN="your_local_random_internal_token"

PRONUNCIADA_TIMEOUT_MS="5000"
PRONUNCIADA_AUTOSTART="true"

# Lần chạy đầu sẽ tự tải ~50 MB model ONNX vào cache -> tăng lên 120000 ms (2 phút)
# để tránh vượt timeout mặc định 15000 ms của sidecar-manager.mjs
PRONUNCIADA_STARTUP_TIMEOUT_MS="120000"

# Tùy chọn: chỉ định đường dẫn cache model local hoặc Python nếu không dùng vị trí mặc định
# PRONUNCIADA_CACHE="<path-to-pronunciada-cache>"
# PRONUNCIADA_PYTHON_PATH=".venv/Scripts/python.exe"
```

- **Về Model Cache (`PRONUNCIADA_CACHE`)**: Lần đầu `Scorer("en")` khởi động sẽ tải 3 file model ONNX (~50 MB) về máy. Nếu không đặt `PRONUNCIADA_CACHE`, `server.py` mặc định lưu tại `<system-temp>/pronunciada-cache` (`%TEMP%\pronunciada-cache` trên Windows, `/tmp/pronunciada-cache` trên Linux/macOS) — nằm ngoài repo nên không làm bẩn Git.
- **Lưu ý `.env` vs `.env.local`**: `server.js` nạp `.env` trước rồi `.env.local` sau mà **không ghi đè** biến đã có; không để `PRONUNCIADA_INTERNAL_TOKEN=` rỗng trong `.env` nếu bạn đặt giá trị ở `.env.local`.

---

## 3. Cách 1 (Khuyến nghị): Tự động khởi động cùng `server.js`

Từ thư mục `hub-el`, chạy một lệnh duy nhất (cả `node server.js` và `npm run dev` đều chạy cùng `server.js`):

```bash
cd hub-el
node server.js
```

`server.js` sẽ:
1. Gọi `sidecar-manager.mjs` khởi chạy `server.py` ở `127.0.0.1:8001`.
2. Chờ `GET http://127.0.0.1:8001/health` sẵn sàng.
3. Khởi động Next.js + Socket.IO trên cổng `3000` (`http://localhost:3000`).
4. Tự động dừng tiến trình Sidecar khi nhận `SIGINT`/`SIGTERM`.

---

## 4. Cách 2: Khởi động & Dừng Sidecar thủ công (khi đặt `PRONUNCIADA_AUTOSTART="false"`)

**Trên Windows (PowerShell tại `hub-el`):**
```powershell
cd hub-el
$env:PRONUNCIADA_INTERNAL_TOKEN = "your_local_random_internal_token" # khớp với hub-el/.env
# Tùy chọn: mặc định start-sidecar.bat dùng %TEMP%\pronunciada-cache
# $env:PRONUNCIADA_CACHE = "<path-to-pronunciada-cache>"
.\scripts\pronunciada-sidecar\start-sidecar.bat
```
Dừng Sidecar trên Windows: `Ctrl+C` hoặc chạy `.\scripts\pronunciada-sidecar\stop-sidecar.bat`.

**Trên Linux / macOS (tại `hub-el`):**
```bash
cd hub-el
export PRONUNCIADA_INTERNAL_TOKEN="your_local_random_internal_token"
./scripts/pronunciada-sidecar/.venv/bin/python scripts/pronunciada-sidecar/server.py
```

---

## 5. Kiểm Tra `/health` & Chuyển Đổi Provider

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8001/health"
```
Hoặc dùng `curl` (mọi hệ điều hành):
```bash
curl http://127.0.0.1:8001/health
```
Kết quả mong đợi: `"status": "ok"`, `"scorer_loaded": true`, `"scorer_load_count": 1`, `"auth_configured": true`.

Để tạm tắt Sidecar hoặc chuyển sang Azure Speech trong `hub-el/.env`:
- Dùng Azure: đặt `PRONUNCIATION_PROVIDER="azure"` cùng `AZURE_SPEECH_KEY` và `AZURE_SPEECH_REGION`.
- Tắt hoàn toàn: đặt `PRONUNCIATION_PROVIDER="none"` (hoặc `PRONUNCIADA_AUTOSTART="false"`).

---

## 6. Cấu Hình Dùng Chung vs Local

- **Dùng chung (trong Git)**: `requirements.txt`, `server.py`, `sidecar-manager.mjs`, `start-sidecar.bat`, `stop-sidecar.bat`, `README.md`.
- **Local từng máy (KHÔNG commit)**: `.venv/` (đã được `**/.venv/` trong `.gitignore` bỏ qua), thư mục cache model ONNX (`PRONUNCIADA_CACHE`), và `PRONUNCIADA_INTERNAL_TOKEN` trong `hub-el/.env`.
