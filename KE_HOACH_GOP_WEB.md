# Kế hoạch gộp Web Smart Bedlight & FFT Pro vào EE Lab Inventory (`vui vui`)

> Tài liệu này mô tả chi tiết phương án kiến trúc, các thay đổi dự kiến và kế hoạch kiểm thử trước khi chỉnh sửa code.

---

## 1. Kết luận & Kiến trúc được chọn

**Phương án tốt nhất: Gộp về `vui vui` (EE Lab Inventory + `pinout_server.py`) làm Web trung tâm duy nhất**, đồng thời **giữ nguyên Web nội bộ trên ESP32 (`http://esp32-s3-bedlight.local`)** làm dự phòng độc lập khi tắt máy tính.

### Vì sao gộp về `vui vui` mà không gộp ngược vào ESP32?
1. **Không thể đưa `vui vui` lên ESP32-S3**: Dự án `vui vui` gồm bộ giao diện ~650 KB HTML/JS (`index.html`, `js/data.js`, `js/achievement74.js`, `js/ai.js`, ...), cache Wikipedia 74xx (`wiki_7400_cache.json`) và backend Python Flask (`pinout_server.py`) thực hiện cào ảnh Bing/Wikimedia, giá 4 shop, proxy AI và chạy nền `cloudflared.exe`.
2. **Giải quyết luôn bài toán điều khiển ngoài mạng Wi-Fi (4G/5G)**: `vui vui` đã có sẵn:
   - Server Flask (`pinout_server.py`) chạy cổng `5000` kèm icon System Tray & tùy chọn tự khởi động cùng Windows (`Startup`).
   - `cloudflared.exe` tự mở đường hầm HTTPS (`*.trycloudflare.com`) và tự đẩy `tunnelUrl` lên Firebase RTDB (`ee_lab_v2.json`).
   - GitHub Pages / `js/cloud.js` đã có cơ chế `[Auto-Tunnel]` tự nhận link HTTPS mới nhất từ Firebase.
   
   Vì vậy, khi thêm mô-đun **Gateway Proxy + Giao diện Bedlight** vào `vui vui`, bạn chỉ cần mở **1 trang web duy nhất** (qua GitHub Pages, `localhost:5000`, hoặc link Cloudflare HTTPS) là vừa quản lý **Kho Linh Kiện EE**, vừa điều khiển **Đèn ngủ Bedlight & Bảng LED FFT** dù đang ở nhà hay dùng 4G/5G bên ngoài.
3. **Vẫn an toàn khi tắt Laptop**: Firmware `bedlight` giữ nguyên WebServer (`:80`) và WebSocket (`:81`), nên nếu laptop không bật và bạn đang ở nhà (cùng Wi-Fi), vẫn vào thẳng `http://esp32-s3-bedlight.local` hoặc `http://192.168.100.205` như bình thường.

---

## 2. Sơ đồ luồng hoạt động

```mermaid
flowchart LR
    Phone["Điện thoại (4G/5G hoặc Wi-Fi)"] -->|"HTTPS / LAN"| Web["Web Hợp Nhất EE Lab & Bedlight"]
    PC["Trình duyệt Laptop"] -->|"localhost:5000"| Web
    Web -->|"Kho Linh Kiện / Cloud Sync"| Firebase["Firebase RTDB (ee_lab_v2.json)"]
    Web -->|"Pinout / Shop / /api/bedlight/* + SSE"| Tunnel["Cloudflare Tunnel / Flask :5000"]
    Tunnel --> Proxy["pinout_server.py (Gateway Proxy LAN)"]
    Proxy -->|"HTTP :80 + WS/Poll"| Bedlight["ESP32-S3 Bedlight (192.168.100.205)"]
    Bedlight -->|"ESP-NOW"| FFT["ESP32-S3 LED Matrix 32x16 FFT"]
    Phone -.->|"Dự phòng cùng Wi-Fi khi tắt Laptop"| Bedlight
```

---

## 3. Chi tiết các hạng mục sẽ thực hiện

### A. Backend (`C:\Users\nomiap\OneDrive\Desktop\vui vui\pinout_server.py`)
1. **Cấu hình Bedlight Gateway (`tunnel_config.json`)**:
   - Lưu `bedlightHost` (mặc định tự phân giải `esp32-s3-bedlight.local` hoặc fallback `192.168.100.205`) và tùy chọn `bedlightPin` (nếu bật bảo vệ khi mở ra Internet).
   - Bổ sung API `GET/POST /api/bedlight/config` để xem/đổi địa chỉ IP Bedlight và kiểm tra trạng thái kết nối từ xa.
2. **Gateway Proxy (`/api/bedlight/<path>`)**:
   - Chuyển tiếp đầy đủ các endpoint đang chạy trên `bedlight`:
     - `GET`: `/api/status`, `/api/weather`, `/api/ir/list`, `/api/ir/export`, `/api/gifs`, `/api/gifs/raw`, `/api/logs` (hỗ trợ tải CSV `?download=1`).
     - `POST`: `/api/control`, `/api/scene`, `/api/sleeptimer`, `/api/screen`, `/api/settings`, `/api/slots`, `/api/location`, `/api/ir/action`, `/api/ir/import`, `/api/gifs/delete`, `/api/gifs/play`, `/api/logs/clear`.
     - `POST /api/gifs/upload`: chuyển tiếp chuẩn `multipart/form-data` để upload 1 hoặc nhiều tệp `.gif` lên thẻ SD của `bedlight` kể cả qua Cloudflare Tunnel.
   - Bật `threaded=True` trong `app.run(...)` của Flask để luồng proxy, luồng realtime và các API cào ảnh không block lẫn nhau.
3. **Kênh Realtime SSE (`GET /api/bedlight/stream`)**:
   - Cloudflare Tunnel trỏ về duy nhất cổng HTTP `5000`, không cần mở thêm cổng `81` ra ngoài.
   - `pinout_server.py` giữ kết nối đọc trạng thái từ `bedlight` trong mạng LAN (qua WebSocket `:81` hoặc poll LAN nhịp ngắn khi cần) rồi phát **Server-Sent Events (SSE)** về trình duyệt, giữ trải nghiệm kéo thanh độ sáng / cập nhật trạng thái gần như tức thời.
4. **Bảo vệ PIN (tùy chọn)**:
   - Nếu `bedlightPin` được thiết lập, các request `/api/bedlight/*` yêu cầu header `X-Bedlight-Pin` (hoặc query `?pin=` cho link tải tệp/SSE) khớp mới cho phép điều khiển, tránh người lạ bấm nhầm nếu vô tình lộ URL tunnel.

### B. Frontend (`index.html`, `js/bedlight.js`, `js/cloud.js`)
1. **Thanh chuyển nhanh trên Header (`index.html`)**:
   - Thêm nút **App Switcher** gọn trên thanh Header (hỗ trợ cả Desktop và thanh cuộn Mobile) để chuyển 1 chạm giữa:
     - **Kho Linh Kiện EE**
     - **Smart Bedlight & FFT** (hiển thị kèm chấm trạng thái Online/Offline & nhiệt độ phòng hiện tại)
2. **Mô-đun giao diện mới (`js/bedlight.js`)**:
   - Thiết kế theo hệ màu Tailwind Dark (`slate` / `emerald` / `cyan`) đồng bộ với `EE Lab Inventory`.
   - Giao diện tiếng Việt có dấu đầy đủ với 5 tab con giống hệ thống vừa làm trên `bedlight`:
     1. **Điều khiển**: Kịch bản nhanh (Học/Làm việc, Thư giãn, Đi ngủ, Tắt hết phòng), Hẹn giờ tắt đèn, Đèn ngủ & thước đo Radar HLK, Bảng LED Matrix FFT 32x16 (độ sáng, tốc độ, 6 theme), Điều khiển màn hình 2.8" LCD & Thời tiết Q.6 - Bình Tiên (theo giờ + 7 ngày).
     2. **Cài đặt**: Thông số Radar/Giờ tối-đêm-ngủ sâu lưu Flash NVS, Tùy biến 5 nút bấm nhanh trên màn hình LCD, Sửa tọa độ thời tiết & Sức khỏe chip ESP32-S3.
     3. **Remote IR**: Danh sách 24 phím Remote, bật chế độ Học trực tiếp, sửa mã HEX, Thử/Xóa/Lưu Flash, Xuất & Nhập file sao lưu `.json`.
     4. **Thẻ SD & GIF**: Theo dõi dung lượng thẻ SD, Tháo/Đọc lại thẻ SD, xem ảnh động xem trước `/api/gifs/raw`, upload nhiều `.gif`, Phát/Xóa trực tiếp.
     5. **Nhật ký & Biểu đồ**: Biểu đồ nhiệt độ, độ ẩm, trạng thái có người/đèn/quạt từ `/logs/sleep.csv`, chọn khung 6h/12h/24h/tất cả, tải CSV hoặc xóa log cũ.
   - Đồng bộ địa chỉ Gateway tự động với `pinoutServerUrl` (nhận tự động qua Firebase RTDB từ `js/cloud.js`), lưu PIN trong `localStorage`, và tự hiển thị banner hướng dẫn + link LAN dự phòng `http://esp32-s3-bedlight.local` nếu Gateway Laptop đang tắt.
3. **Cài đặt Gateway (`index.html` & `js/cloud.js`)**:
   - Bổ sung ô **Địa chỉ ESP32 Bedlight** (mặc định `http://esp32-s3-bedlight.local` / `http://192.168.100.205`) và **Mã PIN điều khiển (tùy chọn)** ngay trong Tab `2. Server & ĐT` của Modal Cài đặt để dễ đổi IP nếu router cấp IP mới.

### C. Firmware ESP32 (`bedlight`)
- **Không cần sửa firmware** để kết nối qua Proxy, vì các API `/api/*` và tiếng Việt có dấu vừa được nạp hoàn chỉnh ở bước trước. Web nội bộ trên ESP32 giữ nguyên làm phương án dự phòng độc lập.

---

## 4. Danh sách tệp dự kiến tạo / chỉnh sửa

| Tệp | Hành động | Mục đích |
| :--- | :--- | :--- |
| `C:\Users\nomiap\OneDrive\Desktop\vui vui\pinout_server.py` | Chỉnh sửa | Thêm cấu hình Bedlight, Proxy `/api/bedlight/*`, kênh realtime SSE `/api/bedlight/stream`, upload GIF, PIN check, Flask `threaded=True` |
| `C:\Users\nomiap\OneDrive\Desktop\vui vui\js\bedlight.js` | Tạo mới | Toàn bộ UI & logic 5 tab Smart Bedlight & FFT (tiếng Việt có dấu, đồng bộ giao diện EE Lab, kết nối SSE + slider mượt) |
| `C:\Users\nomiap\OneDrive\Desktop\vui vui\index.html` | Chỉnh sửa | Thêm App Switcher trên Header, vùng view `#bedlightAppView`, form cấu hình IP/PIN Bedlight trong Settings Modal và nhúng `<script src="js/bedlight.js">` |
| `C:\Users\nomiap\OneDrive\Desktop\vui vui\js\cloud.js` | Chỉnh sửa nhỏ | Tích hợp hàm đọc/lưu cấu hình Bedlight IP & PIN trong tab `2. Server & ĐT` và thông báo cho `bedlight.js` khi Auto-Tunnel cập nhật URL |
| `c:\Users\nomiap\OneDrive\Documents\PlatformIO\Projects\bedlight\*` | Không sửa | Giữ nguyên firmware ổn định làm Web dự phòng trên mạng LAN |

---

## 5. Kế hoạch kiểm thử sau khi triển khai

1. **Test tại máy (`http://localhost:5000`)**:
   - Chuyển qua lại giữa **Kho Linh Kiện EE** và **Smart Bedlight & FFT** xem giữ nguyên dữ liệu kho và trạng thái kết nối.
   - Kiểm tra SSE realtime, kéo thanh độ sáng đèn / FFT, bật scene, đổi tab màn hình LCD, xem thời tiết Q.6, danh sách 24 phím IR, danh sách GIF & biểu đồ nhật ký `/logs/sleep.csv`.
   - Test upload thử 1 file `.gif` nhỏ qua proxy `/api/bedlight/gifs/upload`.
2. **Test từ xa qua Cloudflare HTTPS (`*.trycloudflare.com` / 4G/5G)**:
   - Xác nhận URL tunnel tự đồng bộ lên Firebase và điều khiển được từ mạng ngoài Wi-Fi.
   - Nếu có bật PIN: test truy cập sai/thiếu PIN bị từ chối `401`, nhập đúng PIN hoạt động bình thường.
3. **Test fallback khi ESP32 tắt hoặc Laptop Gateway tắt**:
   - Đảm bảo phần **Kho Linh Kiện EE** vẫn chạy bình thường, không bị lỗi JS; phần **Smart Bedlight** báo rõ trạng thái mất kết nối kèm gợi ý mở trực tiếp LAN khi ở nhà.

---

## 6. Xác nhận trước khi thực hiện

Bạn xem qua kế hoạch trên rồi trả lời giúp mình **3 điểm nhỏ** để mình bắt đầu code ngay:
1. **Bảo mật PIN**: Bạn có muốn bật mã PIN 4–6 số khóa phần điều khiển Bedlight khi mở qua Cloudflare Internet không (hay để mở nhanh không cần PIN)?
2. **Kiểu hiển thị**: Bạn thích bấm nút trên Header để **mở toàn trang Smart Bedlight & FFT** (như thiết kế trong kế hoạch), hay mở dạng **cửa sổ popup (Modal)** đè lên trang Kho Linh Kiện?
3. **GitHub Pages**: Sau khi làm và test ổn ở máy (`localhost:5000` + Cloudflare), bạn muốn chỉ chạy ở local trước hay push luôn lên repo `n0miap/vui-vui` (GitHub Pages)?
