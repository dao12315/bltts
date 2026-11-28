# Danh mục ô địa hình (`TILES.md`) — Bộ Lạc Thời Tiền Sử

Tài liệu này tổng hợp từ dữ liệu thật của game (`f.aN()`, `f.a(III)`, `f.a(IB)`, `/pd0`, `/ma`, `/a`, `/pi0`) trên toàn bộ **12 màn chơi gốc** (`q = 0..11`, dùng 10 bản đồ `/ma[0..9]`).

Ảnh bảng ô trực quan (contact sheet 22×16 px phóng 2×): [tiles_contact_sheet.png](../images/tiles_contact_sheet.png).

## 1. Quy ước lớp dữ liệu trong game
- **`f.b[y][x]` (terrain)**: mã ô `0..255` (`byte`, đọc unsigned `& 0xFF`).
- **`f.c[y][x]` (`modMap()`, lớp phủ/va chạm)**: do `f.aN()` tự suy ra từ `f.b[y][x]`:
  - `0`: đất trống đi được, xây được.
  - `-124`: cây rừng (`180..231`).
  - `-125`: chướng ngại đá/tảng đá (`(j[16][t] >> 6 & 3) == 2`, tức các ô `63..75`, `115..127`).
  - `-126`: không đi được (`((b[9][t] >> 13) & 1) == 1`, hoặc `t >= 175`, hoặc viền map `x=0, x=w-1, y=0, y=h-1`): gồm nước sâu, vách đá, bụi rậm, bờ nước dốc.
  - `-61..-110`: mỏ tài nguyên (`175..179` đặt lúc nạp màn).
  - `201..222` (`-55..-34` signed): động vật.
- **Lưu ý quan trọng về `WildlifeTerrain.land(f, x, y)`**: hàm kiểm tra của mod chỉ loại trừ `180..231` và `243`, nhưng AI di chuyển thực tế của game (`b.a`) và `AnimalCheat.empty` kiểm tra **`modMap()[y][x] == 0`**. Do đó, ô đi được thực sự cho cả **người** và **thú** là ô có `modMap()[y][x] == 0` (tức `imp == 0 && wat == 0 && t < 175`).

## 2. Phân loại chi tiết toàn bộ mã ô (`0..255`)

| Dải mã ô | Nhóm | Mô tả trực quan | Người đi | Thú đi | Xây nhà | Tần suất (12 map) |
| --- | --- | --- | --- | --- | --- | --- |
| `0..2` | Cỏ nền | Cỏ xanh thuần (`0` dùng nhiều nhất; `1..2` biến thể do `f.aN` cộng ngẫu nhiên) | Có | Có | Có | 18,415 (riêng `0`) |
| `3..5` | Cát/Đất nền | Đất vàng/cát thuần (`3` dùng trong `/ma`) | Có | Có | Có | 5,735 (riêng `3`) |
| `6..8` | Nước sâu | Mặt nước xanh dương thuần (`imp=1`) | Không | Không | Không | 2,364 (riêng `6`) |
| `9..24` | Chuyển tiếp Cỏ ↔ Cát | 16 mẫu biên/góc giữa cỏ và cát: cạnh N/E/S/W, 4 góc ngoài, 4 góc trong, dải nối (`imp=0`) | Có | Có | Có | 5,863 tổng (`9..16`: ~560–637/ô; `17..24`: ~84–272/ô) |
| `25..28` | Chuyển tiếp Cỏ ↔ Nước (nông/bờ) | Bờ nước góc nhỏ ở rìa cỏ (`imp=0`) | Có | Có | Hạn chế | 569 |
| `29..40` | Chuyển tiếp Cỏ ↔ Nước (chính) | Bờ nước cạnh N/E/S/W & góc trong/ngoài (`imp=1`) | Không | Không | Không | 1,299 (`29..32`: ~191–248/ô) |
| `41..62` | Vách đá / Núi đá | Vách đá xám có rêu cỏ ở đỉnh, cạnh trái/phải/dưới, góc trong/ngoài, cửa hang `46` (`imp=1`) | Không | Không | Không | 5,882 |
| `63..75` | Tảng đá trên cỏ | Cụm đá/sỏi lớn trên nền cỏ (`imp=1, wat=2 -> c=-125`) | Không | Không | Không | 1,924 |
| `76..94` | Cỏ chi tiết (sỏi/búi cỏ) | Cỏ có sỏi nhỏ (`76..82`) hoặc búi cỏ đậm (`83..94`) (`imp=0`) | Có | Có | Có | 2,953 |
| `95..114` | Cỏ chi tiết (hoa) | Cỏ có hoa nhỏ vàng/trắng/tím (`imp=0`) | Có | Có | Có | 5,204 (`103..110`: ~405–683/ô) |
| `115..127` | Tảng đá trên cát | Cụm đá lớn trên nền cát/đất (`imp=1, wat=2 -> c=-125`) | Không | Không | Không | 114 |
| `128..134` | Cát chi tiết | Cát có sỏi nhỏ rải rác (`imp=0`) | Có | Có | Có | 672 |
| `135..155` | Bụi rậm / Dương xỉ | Bụi cây thấp, dương xỉ, tán lá rậm dưới chân rừng (`imp=1`) | Không | Không | Không | 5,193 (`146..152`: 319–822/ô) |
| `156..172` | Bờ lau sậy / Bèo nước | Lau sậy ven bờ (`156..168`) và hoa súng/bèo trên mặt nước (`169..172`) (`imp=1`) | Không | Không | Không | 674 |
| `173..174` | Bụi cây lớn | Tán bụi tròn xanh đậm (ít gặp trên `/ma`) | Không | Không | Không | 0 |
| `175..179` | Mỏ tài nguyên | Mỏ gỗ/đá/quả mọng/thịt... đặt trực tiếp trên nền (`175,176` `imp=1`; `177..179` `imp=0` nhưng `f.aN` ép `c=-126` hoặc deposit) | Không | Không | Không | 313 |
| `180..231` | Cây rừng | Cây cọ, cây lá rộng, cây dây leo (`f.a(IB)` vẽ nền cỏ + thân/tán cây; `f.aN` gán `c=-124`). Lưu ý `180..182` là `imp=0`, `183..215` `imp=1`, `216..231` `imp=0` nhưng tất cả `180..231` đều bị `f.aN` gán `-124` | Không | Không | Không | 6,026 |
| `232..246` | Thân cây / Rừng đặc biệt | Thân cây cao, đá nhỏ chân cây (`imp=0` ở bảng nhưng hiếm dùng, trừ `232..243`) | Hạn chế | Hạn chế | Không | 491 |
| `247..248` | Nước ven bờ / Gợn sóng | Mặt nước ven cỏ (`imp=0` ở `/pd0`) | Hạn chế | Hạn chế | Không | 0 (trong 12 map chính) |

> **Phát hiện quan trọng so với generator cũ:**
> Generator cũ dùng `{64..75}` làm `WATER_TILES` là **sai hoàn toàn** — `63..75` là **tảng đá trên cỏ**, không phải nước! Nước thật là `6..8` (nước sâu), `25..40` (bờ nước cỏ), và `156..172` (lau sậy/hoa súng).

## 3. Thống kê từ 12 bản đồ gốc & thông số mục tiêu

| Nhóm màn gốc | Map tiêu biểu | Cỏ (%) | Cát/Đất (%) | Chuyển tiếp Cỏ-Cát (%) | Nước (%) & số hồ | Rừng = Cây + Bụi (%) | Vách đá + Tảng đá (%) | Trang trí trên cỏ/cát |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Đồng bằng** | `q=0,1,2,5,6,7,9,10` | 45.3–54.6% | 2.0–5.7% | 6.5–9.1% | 4.8–13.3% (1–5 hồ, 21–701 ô) | 16.1–21.2% (`7.4–9.6%` cây + `8.4–11.6%` bụi) | 5.8–15.8% | ~28–40% ô cỏ, ~12–43% ô cát |
| **Rừng rậm** | `q=3` (`64×64`) | 39.4% | 2.4% | 1.6% | 2.5% (2 hồ: 69, 33 ô) | **46.3%** (`25.7%` cây + `20.6%` bụi) | 7.3% | ~39% ô cỏ |
| **Sa mạc / Cao nguyên** | `q=4` (`64×96`), `q=8` (`80×80`) | 10.6–18.1% | 32.4–38.4% | 14.5–19.9% | **1.7–1.9%** (2 ốc đảo: 32–76 ô) | 9.0–11.4% (`4.5–6.4%` cây + `4.5–5.0%` bụi) | **15.1–25.5%** | ~7% ô cát (rất sạch), ~31–54% ô cỏ ốc đảo |
| **Đảo / Hồ lớn** | `q=11` (`64×64`), `q=7` (`96×64`) | 36.6–50.5% | 4.4–7.7% | 9.1–9.5% | **11.5–30.6%** (hồ/biển chính 701–1250 ô) | 11.9–17.3% | 1.8–5.8% | ~28–32% ô cỏ |

**Cách map gốc dựng cảnh quan:**
- **Rừng**: luôn kết hợp **cây (`180..231`)** ở lõi/thân cụm và **bụi rậm (`135..155`)** bao quanh chân cây, tạo cụm tự nhiên thay vì cây đơn lẻ.
- **Hồ/Biển**: lõi là `6` (nước sâu), bao ngoài bằng dải chuyển tiếp `25..40` và điểm xuyết lau sậy/hoa súng `156..172` sát bờ hoặc trong lòng hồ.
- **Vách đá & tảng đá**: vách đá (`41..62`) đi thành **dãy liên tục** (chiều dài ≥ 3–10 ô, không đứng 1 ô lẻ), xung quanh chân vách rải cụm tảng đá `63..75` (trên cỏ) hoặc `115..127` (trên cát).
- **Bảng luật kề**: đã trích xuất đầy đủ **24,272 cặp kề (N, E, S, W)** từ 12 map gốc vào [TileRules.java](TileRules.java). Đây là dữ liệu tham khảo: một cặp chưa từng xuất hiện trong 12 map vẫn có thể khớp hình, nên bộ sinh và validator không dùng nó để kiểm mép nữa (xem mục 4).

## 4. Ghép ô theo góc ([WangTiles.java](WangTiles.java))

Đo trên điểm ảnh của từng ô (vẽ bằng dữ liệu thật của game, phân loại màu cỏ/cát/nước ở 4 góc và dọc 4 mép): các ô `9..24` (cỏ↔cát) và `25..40` (cỏ↔nước) là **ô góc (Wang corner)**. Mỗi góc của ô 22×16 là một chất liệu, và đường ranh luôn cắt mép ô ở **đúng điểm giữa** (x = 11, y = 8, lệch ≤ 1 px). Vì vậy, hai ô đặt cạnh nhau khớp liền **khi và chỉ khi** hai góc trên mép chung có cùng chất liệu.

| Góc là cát/nước (TB = tây bắc, ĐB, ĐN, TN) | Cỏ↔cát | Cỏ↔nước | Đi được |
| --- | --- | --- | --- |
| một góc ĐN / TN / ĐB / TB | `9` / `10` / `11` / `12` | `25` / `26` / `27` / `28` | có |
| ba góc, chừa cỏ ở ĐN / TN / ĐB / TB | `13` / `14` / `15` / `16` | `29` / `30` / `31` / `32` | cát có, nước không |
| nửa tây / nửa đông / nửa nam / nửa bắc | `17,21` / `18,22` / `19,23` / `20,24` | `33,37` / `34,38` / `35,39` / `36,40` | cát có, nước không |
| cả 4 góc | `3` (+ `4,5`, `128..134`) | `6` (+ `7,8`, súng/lau `168..172`) | cát có, nước không |

- **Không có ô** cho 2 mẫu chéo (TB+ĐN hoặc ĐB+TN) và **không có ô cát↔nước**: một ô chỉ được trộn cỏ với đúng một chất liệu khác.
- **Vật thể đứng trên nền đặc**: bụi `135..155`, đá `63..75`, hoa/cỏ/sỏi `76..114`, mỏ `175..179` và cây cần đủ 4 góc cỏ; đá `115..127` cần 4 góc cát. Riêng cây **`225..229` (cọ) tự vẽ kèm một mảng cát**: đặt trên cỏ sẽ lòi ra ô vuông cát, nên chỉ được trồng trên ô cát đặc.
- **Lau sậy ven bờ** `160, 161` là biến thể của bờ nửa nam (`35/39`), còn `162` của bờ nửa bắc (`36/40`). Lau che mất đường bờ nên mép lệch vài pixel mà nhìn vẫn liền. Các ô lau khác (`156..159, 163..167`) có mép lệch rõ, nên không dùng.
- **Vách đá `41..62` không phải bộ ô góc**: các ô cạnh đứng (`49, 50, 54, 55`) đặt cột đá ở giữa ô, góc ô vẫn là cỏ. Bộ sinh không dùng vách đá; đồi đá chỉ gồm tảng đá đứng riêng.

**Thuật toán (dual grid).** Chất liệu được đặt trên **lưới đỉnh** (w+1)×(h+1), không đặt trên ô. Mỗi ô lấy 4 đỉnh của nó làm 4 góc rồi tra bảng trên. Hai ô kề nhau dùng chung 2 đỉnh, nên không thể lệch mép.

1. Một đỉnh là **nước** nếu có ô nước chạm vào nó. Đỉnh là **cỏ** nếu có ô rừng chạm vào (cây đứng trên cỏ). Đỉnh là **cát** nếu có ô cát chạm vào. Còn lại là cỏ.
2. Sửa các mẫu không có ô:
   - Cặp nước chéo trong một ô: rút nước ở đỉnh hở hơn. Nước chỉ giảm nên không bao giờ chặn đường.
   - Ô vừa có góc cát vừa có góc nước: các góc cát thành bờ cỏ.
   - Cặp cát chéo: nối liền nếu được, không thì bỏ một góc.

   Mỗi vòng sửa chỉ thay đổi theo một chiều, nên luôn dừng.
3. Ô có 4 góc giống nhau nhận nền đặc, trang trí hoặc vật thể; các ô còn lại nhận ô chuyển tiếp theo mặt nạ 4 bit.

Nhờ cách này, bộ sinh không còn phải làm mượt mạnh các hình như khi ghép theo ô: trước đây cát phải cách nước 3 ô, rừng phải cách cát 2 ô, và các bậc bờ bị gặm thành đường chéo 45°. Giờ dải cát, bờ hồ và mép rừng giữ được hình tự nhiên.
