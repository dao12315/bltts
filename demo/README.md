# Bến Rừng

Chạy `npm run dev` rồi mở `/demo/`. Bản build `npm run build` có hai trang độc lập. Trang `/` chạy game Java và trang `/demo/` chạy trực tiếp bằng TypeScript và Canvas 2D.

## Build riêng không cần JAR

```sh
npm run build:native
npm run preview:native
```

Preview mở tại `http://127.0.0.1:4174/`. Để triển khai trên máy chủ tĩnh, dùng thư mục `dist-native/` làm thư mục xuất bản. Build riêng chỉ chứa HTML, CSS và JavaScript. Trang chơi nằm ở gốc thư mục xuất bản và dùng đường dẫn tương đối cho tài nguyên.

- `src/demo/world.ts` tạo bản đồ theo seed.
- `src/demo/simulation.ts` xử lý tìm đường, thu gom, chuyển tài nguyên về trại và xây dựng ở nhịp 50 ms.
- `src/demo/renderer.ts` vẽ pixel art bằng Canvas. Địa hình được đệm giữa các lần kéo và khung hình chỉ chạy liên tục khi có lệnh đang thực hiện.
- `src/demo/saves.ts` đọc và ghi định dạng `ben-rung-save` phiên bản 1. Tệp giữ seed, kho, lượng tài nguyên còn lại, công trình, vị trí và lệnh quân. Lộ trình được tính lại sau khi tải.

Bản demo có bản đồ, hình ảnh và luật chơi riêng. Lưu cục bộ và tệp JSON của demo độc lập với dữ liệu J2ME. Tệp `bolac-rms-v1` cần mở bằng chức năng Nhập bản lưu của trình chơi Java.
