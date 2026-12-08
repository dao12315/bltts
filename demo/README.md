# Bến Rừng

Chạy `npm run dev` rồi mở `/demo/`. Bản build `npm run build` có hai trang độc lập. Trang `/` chạy game Java và trang `/demo/` chạy trực tiếp bằng TypeScript và Canvas 2D.

- `src/demo/world.ts` tạo bản đồ theo seed.
- `src/demo/simulation.ts` xử lý tìm đường, thu gom, chuyển tài nguyên về trại và xây dựng ở nhịp 50 ms.
- `src/demo/renderer.ts` vẽ pixel art bằng Canvas. Địa hình được đệm giữa các lần kéo và khung hình chỉ chạy liên tục khi có lệnh đang thực hiện.
- `src/demo/saves.ts` đọc và ghi định dạng `ben-rung-save` phiên bản 1. Tệp giữ seed, kho, lượng tài nguyên còn lại, công trình, vị trí và lệnh quân. Lộ trình được tính lại sau khi tải.

Bản demo có bản đồ, hình ảnh và luật chơi riêng. Lưu cục bộ và tệp JSON của demo độc lập với dữ liệu J2ME. Khi nhận tệp `bolac-rms-v1`, demo hướng người chơi sang trang Java để nhập bằng chức năng có sẵn.
