# Danh mục động vật & Sinh thái (`FAUNA.md`) — Bộ Lạc Thời Tiền Sử

Tài liệu này tổng hợp từ bytecode của game (`f.b(IIII)`, `f.aP()`, `b.l(I)`, `b.h()`, `b.a(IIII)`, `AnimalCheat`, `WildlifeRules`, `WildlifeSpread`, `WildlifeTerrain`) và dữ liệu bảng `/a`, `/pi0`.

Ảnh sprite thú trích từ `/pi0[22..24]`: [animal_sprites.png](../images/animal_sprites.png).

## 1. Danh mục các loài thú (`kind` hợp lệ trong `/a`)

Bảng thông số gốc trong `/a[179..184]` chỉ có **3 loài chuẩn** (`kind = 0, 1, 2`, độ dài bảng `len = 3`):

| `kind` | Tên loài | Sprite sheet | HP (`a[180]`) | Thịt rơi ra (`a[183]`) | Nhịp di chuyển (`a[179]`) | Độ hung dữ / Tầm (`a[181]`) | Sát thương (`a[182]`) | Trạng thái đầu (`a[184]`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0` | **Lợn rừng** | `pi0[22]` | 30 | 25 | 6 (trung bình–chậm) | 5 (phản công / tầm gần) | 2 | 48 |
| `1` | **Hổ / Báo** (Thú dữ) | `pi0[23]` | 50 | 15 | 4 (nhanh) | 100 (chủ động tấn công xa) | 4 | 50 |
| `2` | **Hươu** | `pi0[24]` | 20 | 15 | 5 (trung bình) | 0 (hiền, bỏ chạy, không đánh trả) | 0 | 52 |

> **Lưu ý kỹ thuật về `q = 3`:** Trong màn chiến dịch `q = 3`, bảng thực thể gốc có 1 con `kind = 3` và 1 con `kind = 4`. Khi kiểm tra bytecode, `a[180..183]` chỉ có `len = 3`, nên `kind = 3, 4` thực chất đọc tràn sang phần tử đầu của bảng kế tiếp (`HP = 5` và `HP = 100`). Do đó, **chỉ sử dụng 3 loài hợp lệ `0` (Lợn rừng), `1` (Hổ/Báo), `2` (Hươu)**.

## 2. Cơ chế hành vi, ô đi được & sinh lại trong trận
- **Ô đi được:** AI di chuyển (`b.a(IIII)`) và `WildlifeRules.roam` chỉ cho thú bước vào ô đất trống **`modMap()[y][x] == 0`** và **`WildlifeTerrain.land(f, x, y) == true`**. Thú **không** xuống nước (`-125`/`-126`), **không** đi xuyên vách/tảng đá (`-126`/`-125`), **không** chui vào cây/bụi rậm (`-124`/`-126`).
- **Kinh tế & săn bắn:**
  - Khi chết (`b.l(I)`), thú tạo ra mỏ thịt (`f.a(6, x, y, meatDrop)`): Lợn rừng cho **25 thịt** (cao nhất), Hươu và Hổ/Báo cho **15 thịt**.
  - **Hươu (`kind=2`)**: 1–2 dân/lính săn dễ dàng, an toàn tuyệt đối (`dmg = 0`).
  - **Lợn rừng (`kind=0`)**: có đánh trả nhẹ (`dmg = 2`), cần 2–3 dân/lính săn an toàn.
  - **Hổ/Báo (`kind=1`)**: nguy hiểm (`HP = 50, dmg = 4, aggro = 100`), cần nhóm 3–4 lính chiến hoặc tháp canh hỗ trợ; tuyệt đối **không** đặt gần căn cứ người chơi đầu trận.
- **Vùng tuần tra & sinh thú mới:**
  - Nếu dùng `startSkirmish` nền `mb_q = 7`, game gốc có `nZones = 2` tại `(49, 57)` và `(49, 8)` (`interval = 30*40 = 1200 ticks`, `maxPerZone = 3`).
  - **Quan trọng:** Khi mod dùng `WildlifeRules.manage(f, slot, x, y)` (như `AnimalCheat`), thú được neo vào `HOME_X/HOME_Y` và tuần tra tự nhiên trong bán kính **±7 ô** quanh điểm sinh, **không** bị kéo về tọa độ cứng `(49, 57)` của map 7!
  - Tổng số slot động vật tối đa của engine là **22 con** (`slot = 0..21`, offset `17813..17834`).

## 3. Số liệu quan sát từ các màn gốc
- Trong `q = 3` (14 con ban đầu):
  - **Lợn rừng (`kind = 0`)**: **10 con** tụ thành **1 đàn lớn** quanh `(21..26, 2..6)` trên nền cỏ/hoa (`tile = 0, 100, 102, 107, 108`), cách nước `2–5` ô, sát rìa rừng `1–4` ô, cách người chơi `65–71` ô.
  - **Hổ/Báo (`kind = 1`)**: **1 con đơn độc** tại `(8, 16)`, `tile = 0`, cách rừng `2` ô, cách người chơi `71` ô.
  - **Hươu (`kind = 2`)**: **1 con** tại `(12, 2)`, `tile = 0`, cách nước `3` ô, sát rừng `1` ô, cách người chơi `81` ô.
- Trên các màn skirmish (`q = 4..11`): vùng sinh thú (`zones`) luôn đặt ở khoảng đất trống ven rừng/ven nước xa căn cứ chính (`2` vùng, `maxPerZone = 3`, riêng `q=4` là `6`).

## 4. Bảng sinh cảnh đề xuất (Loài × Loại địa hình)

| Loại địa hình | Hươu (`kind = 2`, đàn 2–4 con) | Lợn rừng (`kind = 0`, đàn 2–4 con) | Hổ/Báo (`kind = 1`, đơn độc 1–2 con) | Điều kiện cảnh quan bắt buộc |
| --- | --- | --- | --- | --- |
| **Đồng bằng** | Chính (2–3 đàn) | Phụ (1–2 đàn ở rìa rừng) | 0–1 con (rìa rừng xa căn cứ ≥ 18 ô) | ≥ 2 đồng cỏ chăn thả (≥ 40 ô cỏ liền mạch, có nước trong ≤ 6 ô) |
| **Hồ lớn** | Chính (2–3 đàn ven hồ/cửa sông) | Phụ (1–2 đàn bãi cỏ ven hồ) | 0–1 con (bìa rừng xa căn cứ ≥ 18 ô) | Bãi cỏ ven hồ liền mạch ≥ 40 ô, nước trong ≤ 6 ô |
| **Rừng rậm** | Phụ (1–2 đàn ở trảng trống) | Chính (2–3 đàn ở trảng trống & lối mòn) | 1–2 con (lòng rừng/rìa xa căn cứ ≥ 18 ô) | Trảng trống & lối mòn đủ rộng (≥ 40 ô thông nhau), nước trong ≤ 8 ô |
| **Đảo đá** | Ít (1–2 đàn nhỏ ở thung lũng cỏ) | Ít (1 đàn ở thung lũng gần bụi) | 0–1 con (hẻm đá xa căn cứ ≥ 20 ô) | Thung lũng cỏ ≥ 40 ô có vũng nước trong ≤ 6 ô |
| **Sa mạc** | Chỉ ở ốc đảo (1 đàn/ốc đảo lớn) | Chỉ ở ốc đảo có cây bụi | 0 (hoặc 1 con ở ốc đảo trung tâm map lớn) | **Tuyệt đối không đặt trên cát trống**; mỗi ốc đảo có thú phải có hồ nước + ≥ 35–40 ô cỏ |

**Mật độ tổng (giới hạn engine ≤ 22 con):**
- Map nhỏ (`48×48`): 6–10 con (ít/vừa/nhiều tài nguyên).
- Map vừa (`64×64`, `96×48`, `48×96`): 10–14 con.
- Map lớn (`96×96`, `96×64`, `64×96`): 14–18 con (chừa 4 slot trống nếu game có sinh thêm).
