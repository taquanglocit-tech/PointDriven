# PointDriven 3D – Công Cụ Hỗ Trợ Gán Nhãn 3D ADAS Cho CVAT

PointDriven là công cụ tích hợp trực tiếp (Native Plugin) vào giao diện CVAT 3D, kế thừa các tính năng ưu việt từ `cvat-3d-super-helper` và áp dụng triết lý thiết kế tối giản, độ trễ thấp của `xpra`.

Toàn bộ công cụ được xây dựng bằng **React 18 + TypeScript + Ant Design Dark Theme** (đồng bộ 100% với bảng màu gốc của CVAT), hoạt động theo nguyên tắc **Zero-API / RAM-over-ROM**: mọi thao tác chỉnh sửa vị trí, kích thước, nội suy và kiểm tra va chạm đều được tính toán trực tiếp trên bộ nhớ RAM của trình duyệt thông qua CVAT ObjectState, không gửi bất kỳ yêu cầu mạng nào ra ngoài và không tạo file tạm trên ổ cứng.

---

## 1. Cơ Chế Cô Lập Tiêu Điểm Bàn Phím (Scope Isolation)

Để đảm bảo **thao tác nhanh trong công cụ mà tuyệt đối không ảnh hưởng đến các chức năng hay phím tắt của CVAT**:

1. **Phân vùng Tiêu điểm (Focus Scope)**:
   - Khi con trỏ chuột nằm trong vùng Drawer: Kích hoạt các phím tắt 1 ký tự cực nhanh (`K`, `I`, `F`, `G`, `O`, `Esc`). Toàn bộ sự kiện bàn phím được chặn cục bộ bằng `e.stopPropagation()`, không lọt ra ngoài CVAT.
   - Khi con trỏ chuột rời khỏi Drawer (trên Canvas 3D): Trả lại 100% quyền điều khiển bàn phím cho CVAT (Space, F, D, N, Del,... hoạt động bình thường).
2. **Bảo vệ ô nhập liệu (Input Guard)**:
   - Khi đang focus vào các ô nhập số ($\Delta X, \Delta Y, \Delta Z$), mọi phím tắt của cả Tool lẫn CVAT đều tạm thời bị vô hiệu hóa để người dùng gõ số, dấu trừ, dấu chấm an toàn.
3. **Chống trôi cuộn (Overscroll Containment)**:
   - Danh sách frame sử dụng `overscroll-behavior: contain` và chặn sự kiện cuộn (`e.stopPropagation()`) để khi cuộn hết danh sách không làm giật camera 3D của CVAT ở phía sau.

---

## 2. Các Chức Năng Cốt Lõi

### Tab 1: Đa Frame & Thao Tác Hàng Loạt (Timeline & Batch)
- **Cơ chế chọn nhiều frame**:
  - `Click`: Chọn 1 frame duy nhất và nhảy ngay tới frame đó trên CVAT.
  - `Shift + Click`: Chọn một dải liên tục từ Frame mốc đến Frame được click.
  - `Ctrl / Cmd + Click`: Thêm hoặc bớt từng frame riêng lẻ.
  - Các nút chọn nhanh: `Chọn tất cả`, `Chỉ Keyframe`, `Bỏ chọn (Esc)`.
- **Thanh công cụ hàng loạt (Batch Bar)** (Chỉ xuất hiện khi chọn $\ge 1$ frame):
  - **Tịnh tiến hàng loạt (Batch Shift)**: Nhập $\Delta X, \Delta Y, \Delta Z$ rồi bấm `Dịch`.
  - **Chốt KF [K] / Bỏ KF**: Chuyển đổi hàng loạt giữa Keyframe cố định và Frame nội suy.
  - **Đảo đầu 180° [F]**: Đảo chiều hướng xe đồng loạt cho các frame đã chọn.
  - **Hút đất [G]**: Hạ sát mặt đất toàn bộ các hộp đã chọn.
  - **Xoay Yaw ▾**: Xoay nhanh các góc $\pm 5^\circ, \pm 15^\circ$.
  - **Outside [O]**: Gán cờ ngoài màn hình đồng loạt.

### Tab 2: Hộp Thoại Nội Suy Chọn Lọc (Selective Interpolation Modal)
Bấm nút `Nội suy [I]` trên thanh Batch Bar để mở bảng điều khiển:
- **☑ Nội suy tọa độ tâm ($X, Y, Z$)**: Tịnh tiến vị trí xe đều từ Start Frame đến End Frame.
- **☑ Nội suy hướng quay xe (Góc Yaw trục Z)**: Xoay mượt theo cung đường ngắn nhất, triệt tiêu lỗi lộn vòng $360^\circ$.
- **☑ Khóa kích thước hộp ($L, W, H$)**: Giữ nguyên kích thước chuẩn của xe cứng, chống biến dạng co giãn.
- **☐ Khóa thăng bằng (Roll = 0°, Pitch = 0°)**: Giữ xe cân bằng không bị nghiêng lệch.
- **Điểm neo (Anchor)**: Lựa chọn Neo đáy (Bottom) hoặc Neo tâm (Center).

### Tab 3: Kích Thước (Size Sync)
- Thống kê kích thước hiện tại và kích thước trung vị (Median / Majority) của xe.
- 1 click đồng bộ kích thước chuẩn trên toàn bộ track với chế độ neo đáy cố định cao độ bánh xe.

### Tab 4: Kiểm Tra Chất Lượng (QA & IoU 3D)
- **Quét va chạm 3D IoU**: Thuật toán Sutherland-Hodgman BEV + giao cao độ $Z$.
- **Cảnh báo giật vị trí (Speed Spike)**: Phát hiện bước nhảy tọa độ $>3.5\text{m/frame}$ kèm nút bấm nhảy tới kiểm tra.

### Tab 5: Thuộc Tính & Nhãn (Attributes)
- 1 click đổi loại xe (Label) và bật/tắt nhanh các cờ `Keyframe`, `Occluded`, `Outside`.

---

## 3. Menu Chuột Phải Tiện Ích Trên 3D Canvas (HUD Context Menu)
Click chuột phải vào bất kỳ chiếc xe nào trên Canvas 3D:
- **Đảo đầu 180°** (Frame này / Toàn bộ frame) `[F]`
- **Hút đáy chạm đất** (-5cm) `[G]`
- **Đồng bộ kích thước Median**
- **Khóa / Mở khóa đối tượng** `[L]`

---

## 4. Bảng Phím Tắt Thao Tác Nhanh

| Phím tắt | Ngữ cảnh | Chức năng |
| :--- | :--- | :--- |
| **`Alt + P`** | Toàn cục | Bật / Thu nhỏ thanh công cụ PointDriven ở đáy |
| **`Shift + Click`** | Trong danh sách Frame | Chọn dải frame liên tục |
| **`Ctrl + Click`** | Trong danh sách Frame | Thêm / bớt frame rời rạc |
| **`K`** | Khi chuột trong Drawer | Chốt Keyframe cho các frame đang chọn |
| **`I`** | Khi chuột trong Drawer | Mở bảng Nội suy chọn lọc giữa 2 mốc đầu-cuối |
| **`F`** | Khi chuột trong Drawer | Đảo đầu xe 180° cho các frame đang chọn |
| **`G`** | Khi chuột trong Drawer | Hút đáy chạm đất cho các frame đang chọn |
| **`O`** | Khi chuột trong Drawer | Đánh dấu Outside cho các frame đang chọn |
| **`Esc`** | Khi chuột trong Drawer | Bỏ chọn toàn bộ frame |
| **`Alt + Lăn chuột`** | Trên 3D Canvas | Tăng / giảm cao độ Z của hộp trực tiếp |
| **`Shift + Lăn chuột`**| Trên 3D Canvas | Tăng / giảm bề rộng W của hộp trực tiếp |
