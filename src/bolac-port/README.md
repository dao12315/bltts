# Kiểm kê và chuyển mô-đun bolac109.jar

Đã đối chiếu 70 mục class trong `public/bolac109.jar`, gồm 68 lớp ngoài và 2 lớp lồng. Các mô-đun TypeScript ở thư mục này đọc được độc lập. Điểm vào [trình chơi Java](../emulator/j2meRuntime.ts) vẫn cần FreeJ2ME và JAR. [Bến Rừng](../../demo/README.md) là bản chơi riêng.

## Lớp đã chuyển hoặc đã tách được phần thuần

| Class trong JAR | Kết quả |
| --- | --- |
| `GenParams.class` | [Tham số và kích thước bản đồ](genParams.ts). Giữ thứ tự bảy kích thước và mặc định seed của Java. |
| `GeneratedMap.class` | [Kết quả sinh bản đồ](generatedMap.ts). Mảng byte có dấu giữ nguyên ngữ nghĩa lớp va chạm, còn `tileAt` trả về ID không dấu. |
| `WangTiles.class` | [Ghép góc và kiểm tra mép ô](wangTiles.ts). |
| `HabitatTable.class` | [Luật sinh cảnh và loài](habitatTable.ts). |
| `MapGenerator.class` | [Bộ sinh bản đồ](mapGenerator.ts). Bao gồm độ cao, độ ẩm, căn cứ, đường qua rừng và đá, ô chuyển tiếp, tài nguyên và động vật. [Hàng đợi tìm đường](pathQueues.ts) thay cho các cấu trúc hàng đợi Java. |
| `CustomMapTerrain.class` | [Tham số tùy chỉnh, kiểm tra lớp va chạm lưu và chuẩn bị dữ liệu địa hình](customMapTerrain.ts). Việc đặt mỏ và động vật vào trạng thái trận vẫn cần cầu nối game. Khi lớp va chạm cũ cần bộ sinh trước đây, TypeScript trả về `legacy-terrain-required`. |
| `CustomMapConfig.class` | [Đóng và mở các bit cấu hình, kích thước và mã seed hiển thị](customMapConfig.ts). Menu Java vẫn quản lý nhãn và seed ngẫu nhiên. |
| `CustomMapStore.class` | [Đọc và ghi dữ liệu danh sách cùng phần cấu hình ở cuối bản lưu](customMapStore.ts). Cần trích bản ghi RMS trước khi đưa vào các hàm này. |
| `ModScreen.class` | [Kích thước vùng nhìn, bộ đệm và căn menu](layout.ts). Các hàm vẽ panel, vẽ sprite và tái sử dụng bộ đệm Java vẫn dùng J2ME. |
| `TextLayout.class` | [Căn vị trí chữ theo chiều rộng](layout.ts). Chiều rộng logic được truyền từ bên gọi. |
| `HealthBarSize.class` | [Giới hạn số đoạn thanh máu](healthBarSize.ts). |

## Các lớp còn trong JAR

| Nhóm | Class trong JAR | Phụ thuộc hiện tại |
| --- | --- | --- |
| Điểm vào và lõi game | `tribes.class`, `a.class`, `b.class`, `c.class`, `d.class`, `e.class`, `f.class` | Vòng đời MIDlet, trạng thái trận, tài nguyên nhị phân, mô phỏng quân, vẽ, save và mã trò chơi gốc. |
| Mod liên kết trực tiếp với canvas | `ModFps.class`, `ModTouch.class`, `ModTouchMenu.class`, `ModTouchMenu$Layout.class`, `CustomMapBridge.class` | Mã Java còn dùng trường và phương thức của canvas `f`. Trình web có [trình bày khung hình](../emulator/framePresenter.ts) và [cầu nối sự kiện](../emulator/j2meRuntime.ts). |
| Luồng tạo và lưu bản đồ tùy chỉnh | `CustomMapGen.class`, `CustomMapMenu.class`, `CustomMapBridgeRaw.class`, `VerifyCustomMap.class` | Luồng menu, gắn bản đồ vào trận và mã hỗ trợ kiểm tra bản đồ trên Java. |
| Mô phỏng và dữ liệu trận | `ModFog.class`, `ModCombat.class`, `ModBuildings.class`, `SparseBuildings.class`, `SparseBuildings$PageTable.class`, `ModRally.class`, `EnemyFive.class`, `Capacity100.class`, `PopulationLimit.class`, `GrowthRepair.class`, `GrowthFix.class`, `VillageSpawn.class`, `WildlifeRules.class`, `WildlifeSpread.class`, `WildlifeTerrain.class`, `QuickBuild.class` | Đọc và ghi các bảng trạng thái trận Java, gồm ID theo phe và dữ liệu tương thích save. |
| Điều khiển, chữ, nhịp game và thiết lập | `ModResource.class`, `ModSpeed.class`, `VietText.class`, `MenuSelection.class`, `ModControls.class`, `MenuViewport.class`, `MainScroll.class`, `ResponsiveKeys.class`, `ResourceNav.class`, `ResourceToggle.class`, `OffReturn.class`, `MusicChoice.class` | Cập nhật trạng thái menu và trận, chuyển ngữ cảnh điều khiển, chữ và nhạc trong J2ME. |
| Tùy chọn mod, thông báo và xác nhận | `Mod.class`, `CheatNotice.class`, `UnlockPrompt.class`, `CheatState.class`, `OuterCheat.class`, `FlatCheat.class`, `ExtraCheats.class`, `SpawnNotice.class`, `ActivationNotice.class`, `ConfirmPopulation.class`, `AdultCheat.class`, `AnimalCheat.class`, `GroupedCheat.class` | Phụ thuộc dữ liệu mod, menu và trạng thái Java. |
| I/O và tích hợp MIDlet | `AssetIO.class`, `WapTai/COM/WapTai.class` | Đọc luồng tài nguyên Java và tích hợp phụ trong JAR. |

## Kiểm chứng

Gọi bộ sinh trong một mô-đun TypeScript:

```ts
import { BIOME_LAKE, LAYOUT_CENTRAL_LAKE, SHAPE_64X64, fromShape } from './genParams.ts';
import { generateMap } from './mapGenerator.ts';

const map = generateMap(fromShape(SHAPE_64X64, BIOME_LAKE, LAYOUT_CENTRAL_LAKE, 1, 1, 0, 4242));
const tileId = map.tileAt(12, 20);
```

Chạy `node scripts/verify-wang-tiles.mjs` với Node hỗ trợ đọc TypeScript và một JDK. Bài kiểm tra gọi Java trực tiếp từ JAR rồi so kết quả với TypeScript. Nó đối chiếu 16 mặt nạ góc, 256 giá trị ô, 38 bộ tham số có đủ kiểu địa hình, bố cục và kích thước, cùng 148 phép đối chiếu về tham số, sinh cảnh, giao diện và định dạng cấu hình lưu. Với mỗi bản đồ, bài kiểm tra so từng byte của địa hình, va chạm và sinh cảnh, rồi so căn cứ, mỏ tài nguyên, động vật và số đồng cỏ.

Bộ lưu web vẫn [xuất dữ liệu RMS](../emulator/saveManager.ts). TypeScript đọc được phần cấu hình bản đồ từ payload đã trích xuất và so khớp địa hình với một lớp va chạm có sẵn. Việc đọc và phục hồi toàn bộ trận từ tệp RMS vẫn thuộc trình chơi Java.
