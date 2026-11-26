// ============================================================================
// PointDriven – Native In-Container 3D LiDAR & Bounding Box Tool
// Port trực tiếp từ Extension CVAT 3D Super Pro chuẩn công nghiệp
// Tác giả & Ý tưởng: taquanglocit-tech
// ============================================================================

console.log('[PointDriven] Đang khởi động Native 3D CAD Tool...');

// Nạp đúng thứ tự các module cốt lõi
import './core/bridge-main.js';
import './core/icons.js';
import './core/ui.js';
import './core/geom.js';
import './core/iou3d.js';
import './core/api.js';
import './core/bridge.js';
import './core/zip.js';
import './core/pcd.js';
import './core/store.js';
import './core/frames.js';
import './core/views.js';
import './core/case1.js';
import './core/case2.js';
import './core/case3.js';
import './core/case4.js';
import './core/context-menu.js';
import './core/hud.js';
import './core/hotkeys.js';
import './core/static-transfer.js';
import './core/app.js';
import './core/interaction-tools.js';

console.log('[PointDriven] Khởi tạo thành công toàn bộ module!');
