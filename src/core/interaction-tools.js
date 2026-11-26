// interaction-tools.js - Bộ công cụ tương tác CAD 3D nâng cao cho CVAT
// Bao gồm: Quét chuột kéo chọn (Rubber-band), Lọc native CVAT, Căn đất không gian & Hoán đổi Switch ID
// Tác giả & Kỹ thuật: taquanglocit-tech

(() => {
  const SP = (globalThis.CVATSuperPro ||= {});
  const containerExists = document.getElementById('pd-interaction-tools');
  if (SP.interactionToolsLoaded && containerExists) return;
  SP.interactionToolsLoaded = true;

  const selectedSet = new Set();
  let isFiltered = false;
  let autoFilter = false;
  let isCollapsed = false;
  try { isCollapsed = localStorage.getItem('pd_it_collapsed') === 'true'; } catch {}

  // Trạng thái quét chuột (Rubber-band Selection)
  let isMarquee = false;
  let startX = 0;
  let startY = 0;
  let activeViewKey = 'perspective';
  let marqueeEl = null;

  const css = `
    #pd-interaction-tools {
      position: fixed;
      right: 18px;
      top: 68px;
      z-index: 2147483001;
      background: #1f1f1f;
      color: #d9d9d9;
      border: 1px solid #303030;
      border-radius: 6px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.7);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "SFMono-Regular", Consolas, monospace;
      font-size: 11px;
      width: 290px;
      box-sizing: border-box;
      user-select: none;
      transition: all 0.15s ease-in-out;
    }
    #pd-interaction-tools * { box-sizing: border-box; }
    #pd-interaction-tools .pd-it-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      background: #262626;
      border-bottom: 1px solid #303030;
      border-radius: 5px 5px 0 0;
      font-weight: 600;
      color: #f0f0f0;
      cursor: move;
    }
    #pd-interaction-tools .pd-it-header-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      letter-spacing: 0.3px;
    }
    #pd-interaction-tools .pd-it-header-tools {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    #pd-interaction-tools .pd-it-btn-icon {
      background: transparent;
      border: none;
      color: #8c8c8c;
      cursor: pointer;
      padding: 2px 5px;
      border-radius: 3px;
      font-size: 11px;
      line-height: 1;
    }
    #pd-interaction-tools .pd-it-btn-icon:hover {
      background: #333333;
      color: #ffffff;
    }
    #pd-interaction-tools .pd-it-body {
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    #pd-interaction-tools.collapsed .pd-it-body {
      display: none;
    }
    #pd-interaction-tools .pd-it-section {
      border: 1px solid #2d2d2d;
      background: #171717;
      border-radius: 4px;
      padding: 6px 8px;
    }
    #pd-interaction-tools .pd-it-sec-title {
      font-weight: 600;
      color: #bfbfbf;
      margin-bottom: 5px;
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    #pd-interaction-tools .pd-it-row {
      display: flex;
      gap: 5px;
      align-items: center;
      margin-top: 5px;
    }
    #pd-interaction-tools .pd-it-status-badge {
      font-size: 10px;
      padding: 2px 6px;
      border-radius: 3px;
      background: #2a2a2a;
      color: #8c8c8c;
      font-family: inherit;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    #pd-interaction-tools .pd-it-status-badge.active {
      background: #112a45;
      color: #1890ff;
      border: 1px solid #1890ff40;
    }
    #pd-interaction-tools button {
      background: #2a2a2a;
      color: #d9d9d9;
      border: 1px solid #404040;
      border-radius: 3px;
      padding: 3px 7px;
      cursor: pointer;
      font: inherit;
      font-size: 10.5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      transition: all 0.1s;
    }
    #pd-interaction-tools button:hover {
      border-color: #177ddc;
      color: #ffffff;
      background: #333333;
    }
    #pd-interaction-tools button.primary {
      background: #177ddc;
      border-color: #177ddc;
      color: #ffffff;
    }
    #pd-interaction-tools button.primary:hover {
      background: #1890ff;
      border-color: #1890ff;
    }
    #pd-interaction-tools button.success {
      background: #135200;
      border-color: #237804;
      color: #95de64;
    }
    #pd-interaction-tools button.success:hover {
      background: #237804;
      border-color: #389e0d;
      color: #ffffff;
    }
    #pd-interaction-tools button:disabled {
      opacity: 0.4;
      cursor: not-allowed;
      border-color: #333;
      background: #222;
      color: #666;
    }
    #pd-interaction-tools input[type="number"],
    #pd-interaction-tools input[type="text"],
    #pd-interaction-tools select {
      background: #141414;
      color: #e6e6e6;
      border: 1px solid #383838;
      border-radius: 3px;
      padding: 3px 5px;
      font: inherit;
      font-size: 10.5px;
    }
    #pd-interaction-tools input:focus,
    #pd-interaction-tools select:focus {
      outline: none;
      border-color: #1890ff;
    }
    #pd-interaction-tools .pd-it-checkbox-row {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 10px;
      color: #8c8c8c;
      margin-top: 4px;
    }
    #pd-interaction-tools .pd-it-toast {
      padding: 4px 8px;
      border-radius: 3px;
      background: #141414;
      border: 1px solid #303030;
      color: #bfbfbf;
      font-size: 10px;
      display: none;
      margin-top: 2px;
      word-break: break-word;
    }
    #pd-marquee-rect {
      position: fixed;
      display: none;
      border: 1px dashed #1890ff;
      background: rgba(24, 144, 255, 0.14);
      z-index: 2147483010;
      pointer-events: none;
      box-shadow: 0 0 6px rgba(24, 144, 255, 0.35);
    }
  `;

  function showToast(msg, isSuccess = true) {
    const toast = document.querySelector('#pd-it-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = 'block';
    toast.style.borderColor = isSuccess ? '#1890ff' : '#ff4d4f';
    toast.style.color = isSuccess ? '#69c0ff' : '#ff7875';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.style.display = 'none';
    }, 3500);
  }

  function getCanvasViewKey(target) {
    const el = target?.closest?.('.cvat-canvas3d-perspective, .cvat-canvas3d-topview, .cvat-canvas3d-sideview, .cvat-canvas3d-frontview, .cvat-canvas3d-perspectiveview');
    if (!el) return null;
    if (el.matches('.cvat-canvas3d-perspective') || el.matches('.cvat-canvas3d-perspectiveview')) return 'perspective';
    if (el.matches('.cvat-canvas3d-topview')) return 'top';
    if (el.matches('.cvat-canvas3d-sideview')) return 'side';
    if (el.matches('.cvat-canvas3d-frontview')) return 'front';
    return 'perspective';
  }

  function setupMarqueeSelection() {
    if (document.querySelector('#pd-marquee-rect')) return;
    marqueeEl = document.createElement('div');
    marqueeEl.id = 'pd-marquee-rect';
    document.body.appendChild(marqueeEl);

    window.addEventListener('pointerdown', (e) => {
      if (!e.shiftKey || e.button !== 0) return;
      const vKey = getCanvasViewKey(e.target);
      if (!vKey) return;

      isMarquee = true;
      activeViewKey = vKey;
      startX = e.clientX;
      startY = e.clientY;

      marqueeEl.style.left = `${startX}px`;
      marqueeEl.style.top = `${startY}px`;
      marqueeEl.style.width = '0px';
      marqueeEl.style.height = '0px';
      marqueeEl.style.display = 'block';

      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);

    window.addEventListener('pointermove', (e) => {
      if (!isMarquee || !marqueeEl) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);

      marqueeEl.style.left = `${x}px`;
      marqueeEl.style.top = `${y}px`;
      marqueeEl.style.width = `${w}px`;
      marqueeEl.style.height = `${h}px`;

      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);

    window.addEventListener('pointerup', async (e) => {
      if (!isMarquee) return;
      isMarquee = false;
      if (marqueeEl) marqueeEl.style.display = 'none';

      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      if (w < 8 && h < 8) return; // Nhấp chuột thông thường, bỏ qua

      e.stopImmediatePropagation();
      e.preventDefault();

      const rect = {
        startX,
        startY,
        endX: e.clientX,
        endY: e.clientY,
      };

      try {
        const res = await SP.bridge?.selectObjectsByScreenRect?.(rect, activeViewKey);
        const ids = Array.isArray(res?.clientIDs) ? res.clientIDs : [];
        if (!e.ctrlKey && !e.altKey) {
          selectedSet.clear();
        }
        ids.forEach((id) => selectedSet.add(Number(id)));
        renderState();

        if (ids.length > 0) {
          showToast(`Đã quét chọn ${ids.length} xe trên khung 3D (${activeViewKey})`);
          if (autoFilter) {
            await applyCvatFilter();
          }
        } else {
          showToast(`Không có đối tượng nào lọt vào vùng quét`);
        }
      } catch (err) {
        showToast(`Lỗi quét chọn: ${err.message}`, false);
      }
    }, true);
  }

  async function applyCvatFilter() {
    if (!selectedSet.size) {
      showToast('Chưa chọn đối tượng nào để lọc', false);
      return;
    }
    const ids = Array.from(selectedSet);
    const res = await SP.bridge?.setAnnotationsFilters?.(ids, false);
    if (res?.ok) {
      isFiltered = true;
      renderState();
      showToast(`Đã áp dụng Filter CVAT: giữ lại ${ids.length} xe (ẩn các xe khác)`);
    } else {
      showToast('Không thể thiết lập bộ lọc trên CVAT', false);
    }
  }

  async function clearCvatFilter() {
    const res = await SP.bridge?.clearAnnotationsFilters?.();
    if (res?.ok) {
      isFiltered = false;
      renderState();
      showToast('Đã hủy bộ lọc, khôi phục hiển thị toàn bộ xe');
    }
  }

  async function runSpatialGrounding() {
    if (selectedSet.size < 2) {
      showToast('Cần quét chọn ít nhất 2 xe để tính mặt phẳng căn đất', false);
      return;
    }
    try {
      const ids = Array.from(selectedSet);
      const data = await SP.bridge?.getObjectsAtFrame?.();
      const allObjs = data?.objects || [];
      const curFrame = data?.frame;

      const validObjs = [];
      for (const id of ids) {
        const s = allObjs.find((x) => x.clientID === id);
        if (s && s.points && s.points.length >= 9 && !s.outside) {
          const pts9 = s.points.slice(0, 9);
          if (pts9.every(Number.isFinite) && pts9[6] > 0 && pts9[7] > 0 && pts9[8] > 0) {
            const ax = SP.geom?.axes?.([pts9[3], pts9[4], pts9[5]]);
            if (!ax || ax.ez[2] > 0.1) validObjs.push(s);
          }
        }
      }

      if (validObjs.length < 2) {
        showToast('Các xe đã chọn không đủ toạ độ hợp lệ ở frame này', false);
        return;
      }

      const boxes = validObjs.map((s) => ({
        c: [s.points[0], s.points[1], s.points[2]],
        r: [s.points[3], s.points[4], s.points[5]],
        s: [s.points[6], s.points[7], s.points[8]],
      }));

      const G = SP.geom;
      if (!G || typeof G.snapObjectsToSpatialGround !== 'function') {
        showToast('Không tìm thấy thư viện hình học SP.geom', false);
        return;
      }

      showToast('Đang quét dữ liệu laser LiDAR dưới chân các xe…');

      // 1. Thu thập điểm LiDAR từ Three.js Scene trong RAM (hoặc từ cache FrameData)
      let cloudXYZ = null;
      try {
        const cloudRes = await SP.bridge?.getPointCloudPoints?.({ boxes, margin: 2.5 });
        if (cloudRes?.points && cloudRes.points.length > 0) {
          cloudXYZ = new Float32Array(cloudRes.points);
        }
      } catch (err) {
        console.warn('[PointDriven] Không lấy được point cloud qua bridge:', err);
      }

      if (!cloudXYZ || !cloudXYZ.length) {
        const frames = SP.app?.getFrames?.();
        if (frames) {
          try {
            const cloud = await frames.cloud?.(curFrame);
            if (cloud?.xyz && cloud.xyz.length > 0) {
              cloudXYZ = cloud.xyz;
            }
          } catch {}
        }
      }

      // 2. Phân loại xe có đất vs xe mất đất bằng thuật toán ước lượng mặt đất địa hình
      const groundInfos = {};
      const anchorIndices = [];
      const lostIndices = [];

      if (cloudXYZ && cloudXYZ.length > 0) {
        for (let i = 0; i < boxes.length; i++) {
          const est = G.estimateGroundTerrain(cloudXYZ, boxes[i], {
            margin: 0.8,
            below: 0.8,
            above: 0.4,
            minPoints: 10,
          });
          if (est && est.count >= 10) {
            groundInfos[i] = est;
            anchorIndices.push(i);
          } else {
            lostIndices.push(i);
          }
        }
      }

      // 3. Xử lý kịch bản:
      // Kịch bản A: Không có xe nào tìm thấy đất laser rõ ràng
      if (anchorIndices.length === 0) {
        showToast('Không tìm thấy dữ liệu mặt đất dưới các xe đã chọn (cần ít nhất 1 xe có tia LiDAR chạm đất để làm mốc)', false);
        return;
      }

      // Kịch bản B: Có >= 1 xe có đất làm mốc
      // Nếu có >= 2 xe: Least Squares hoặc 2-point interpolation sẽ dựng mặt phẳng tối ưu từ các xe có đất
      // Nếu có 1 xe: dùng mặt phẳng tiếp diện nghiêng của chính chiếc xe đó làm chuẩn
      const snapRes = G.snapObjectsToSpatialGround(boxes, anchorIndices, {
        groundInfos,
        allowSlope: true,
        keepAnchors: false, // Đồng bộ mặt phẳng chung cho toàn bộ các xe
      });

      if (!snapRes || !snapRes.results) {
        showToast('Không thể tạo mặt phẳng nghiêng từ các xe mốc', false);
        return;
      }

      const updates = [];
      for (let i = 0; i < validObjs.length; i++) {
        const r = snapRes.results[i];
        if (!r || !r.box) continue;
        const nb = r.box;
        const ob = boxes[i];
        const dz = Math.abs(nb.c[2] - ob.c[2]);
        const dr = Math.hypot(nb.r[0] - ob.r[0], nb.r[1] - ob.r[1]);
        if (dz > 0.002 || dr > 0.002) {
          const fullPoints = G.boxToPoints
            ? G.boxToPoints(nb, validObjs[i].points)
            : [nb.c[0], nb.c[1], nb.c[2], nb.r[0], nb.r[1], nb.r[2], nb.s[0], nb.s[1], nb.s[2]];
          while (fullPoints.length < 16) fullPoints.push(0);
          updates.push({
            clientID: validObjs[i].clientID,
            points: fullPoints,
          });
        }
      }

      if (!updates.length) {
        showToast('Các xe đã nằm đúng trên mặt phẳng địa hình, không cần chỉnh');
        return;
      }

      await SP.bridge?.updateMultipleObjectPoints?.(updates, curFrame);

      const anchorIds = anchorIndices.map((idx) => `#${validObjs[idx].clientID}`).join(', ');
      const lostIds = lostIndices.map((idx) => `#${validObjs[idx].clientID}`).join(', ');

      let msg = `Đã căn đất cho ${updates.length} xe`;
      if (lostIndices.length > 0) {
        msg += ` (${anchorIndices.length} xe mốc có đất: ${anchorIds}; ${lostIndices.length} xe mất đất được nội suy: ${lostIds})`;
      } else {
        msg += ` (${anchorIndices.length} xe mốc có đất: ${anchorIds})`;
      }
      showToast(msg);
    } catch (err) {
      showToast(`Lỗi căn đất: ${err.message}`, false);
    }
  }

  async function runSwapCuboids() {
    const inputA = document.querySelector('#pd-it-swap-a');
    const inputB = document.querySelector('#pd-it-swap-b');
    const scopeSel = document.querySelector('#pd-it-swap-scope');

    const idA = Number(inputA?.value);
    const idB = Number(inputB?.value);
    const scope = scopeSel?.value || 'single';

    if (!idA || !idB || idA === idB) {
      showToast('Vui lòng nhập 2 Track ID khác nhau để hoán đổi', false);
      return;
    }

    try {
      const res = await SP.bridge?.swapCuboidParams?.(idA, idB, null, scope);
      if (res?.ok) {
        showToast(`Đã hoán đổi thông số #${idA} ⇄ #${idB} (${scope === 'trajectory' ? 'Cả quỹ đạo' : 'Frame hiện tại'})`);
      } else {
        showToast(`Không thể hoán đổi: ${res?.error || 'Lỗi không xác định'}`, false);
      }
    } catch (err) {
      showToast(`Lỗi hoán đổi: ${err.message}`, false);
    }
  }

  async function moveActive(axis, sign) {
    const a = await SP.bridge?.getActiveElement?.();
    if (!a?.activeId) {
      showToast('Chưa kích hoạt xe nào để vi chỉnh', false);
      return;
    }
    const step = Math.max(0.001, Number(document.querySelector('#pd-it-step')?.value) || 0.05);
    const d = [0, 0, 0];
    d[axis] = step * sign;
    await SP.bridge.moveObject(a.activeId, a.frame, d);
  }

  function renderState() {
    const countBadge = document.querySelector('#pd-it-count');
    const listBadge = document.querySelector('#pd-it-list');
    const filterBtn = document.querySelector('#pd-it-filter-btn');
    const unfilterBtn = document.querySelector('#pd-it-unfilter-btn');
    const groundBtn = document.querySelector('#pd-it-ground-btn');
    const swapBtn = document.querySelector('#pd-it-swap-btn');
    const inputA = document.querySelector('#pd-it-swap-a');
    const inputB = document.querySelector('#pd-it-swap-b');

    const ids = Array.from(selectedSet);
    if (countBadge) countBadge.textContent = `${ids.length} xe`;
    if (listBadge) {
      if (ids.length === 0) {
        listBadge.textContent = 'Giữ Shift + Kéo chuột để quét chọn';
        listBadge.classList.remove('active');
      } else {
        listBadge.textContent = `ID: [${ids.slice(0, 6).join(', ')}${ids.length > 6 ? '...' : ''}]`;
        listBadge.classList.add('active');
      }
    }

    if (filterBtn) filterBtn.disabled = ids.length === 0;
    if (unfilterBtn) unfilterBtn.disabled = !isFiltered;
    if (groundBtn) groundBtn.disabled = ids.length < 2;

    if (ids.length === 2) {
      if (inputA && !inputA.matches(':focus')) inputA.value = ids[0];
      if (inputB && !inputB.matches(':focus')) inputB.value = ids[1];
    }
    if (swapBtn) {
      const vA = Number(inputA?.value);
      const vB = Number(inputB?.value);
      swapBtn.disabled = !vA || !vB || vA === vB;
    }
  }

  function mountPanel() {
    if (document.querySelector('#pd-interaction-tools')) return;

    const s = document.createElement('style');
    s.id = 'pd-interaction-tools-style';
    s.textContent = css;
    document.head.appendChild(s);

    const panel = document.createElement('div');
    panel.id = 'pd-interaction-tools';
    panel.innerHTML = `
      <div class="pd-it-header" id="pd-it-header">
        <div class="pd-it-header-title">
          <span>PointDriven 3D CAD</span>
          <span class="pd-it-status-badge" id="pd-it-count">0 xe</span>
        </div>
        <div class="pd-it-header-tools">
          <button class="pd-it-btn-icon" id="pd-it-min" title="Thu gọn / Mở rộng">–</button>
        </div>
      </div>
      <div class="pd-it-body">
        <!-- Nhóm 1: Quét chọn & Bộ lọc CVAT -->
        <div class="pd-it-section">
          <div class="pd-it-sec-title">
            <span>Quét chọn & Bộ lọc</span>
            <span style="font-size: 9px; color: #666;">Shift + Drag</span>
          </div>
          <div class="pd-it-status-badge" id="pd-it-list" style="width: 100%; margin-bottom: 4px;">
            Giữ Shift + Kéo chuột để quét chọn
          </div>
          <div class="pd-it-row">
            <button class="primary" id="pd-it-filter-btn" style="flex: 1;" title="Ẩn các xe khác, chỉ giữ xe đã chọn">
              Lọc CVAT
            </button>
            <button id="pd-it-unfilter-btn" style="flex: 1;" title="Hiện lại tất cả các xe">
              Hiện tất cả
            </button>
            <button id="pd-it-clear-btn" title="Bỏ chọn toàn bộ">
              Xóa chọn
            </button>
          </div>
          <div class="pd-it-checkbox-row">
            <input type="checkbox" id="pd-it-autofilter">
            <label for="pd-it-autofilter">Tự động áp bộ lọc khi quét xong</label>
          </div>
        </div>

        <!-- Nhóm 2: Căn đất địa hình nghiêng -->
        <div class="pd-it-section">
          <div class="pd-it-sec-title">
            <span>Căn đất nghiêng</span>
            <span style="font-size: 9px; color: #666;">Shift + G</span>
          </div>
          <div style="font-size: 10px; color: #8c8c8c; margin-bottom: 4px;">
            Dựng mặt phẳng dốc từ xe mốc, tự xoay dốc theo góc Yaw từng xe.
          </div>
          <div class="pd-it-row">
            <button class="success" id="pd-it-ground-btn" style="width: 100%;" disabled>
              Căn đất nghiêng (Shift + G)
            </button>
          </div>
        </div>

        <!-- Nhóm 3: Hoán đổi 2 Cuboid (Sửa Switch ID) -->
        <div class="pd-it-section">
          <div class="pd-it-sec-title">
            <span>Hoán đổi Cuboid</span>
            <span style="font-size: 9px; color: #666;">Shift + X</span>
          </div>
          <div class="pd-it-row" style="gap: 4px;">
            <input id="pd-it-swap-a" type="number" placeholder="ID A" style="flex: 1; min-width: 0;">
            <span style="color: #8c8c8c;">⇄</span>
            <input id="pd-it-swap-b" type="number" placeholder="ID B" style="flex: 1; min-width: 0;">
            <select id="pd-it-swap-scope" style="font-size: 10px; padding: 2px;">
              <option value="single">Frame này</option>
              <option value="trajectory">Quỹ đạo sau</option>
            </select>
          </div>
          <div class="pd-it-row">
            <button class="primary" id="pd-it-swap-btn" style="width: 100%;" disabled>
              Hoán đổi thông số (Shift + X)
            </button>
          </div>
        </div>

        <!-- Nhóm 4: Vi chỉnh toạ độ nhanh -->
        <div class="pd-it-section">
          <div class="pd-it-sec-title">
            <span>Vi chỉnh toạ độ</span>
            <span style="font-size: 9px; color: #666;">Nudge</span>
          </div>
          <div class="pd-it-row">
            <label style="color: #8c8c8c; font-size: 10px;">Bước(m)</label>
            <input id="pd-it-step" type="number" min="0.001" step="0.01" value="0.05" style="width: 50px;">
            <button data-axis="0" data-sign="-1">X-</button>
            <button data-axis="0" data-sign="1">X+</button>
            <button data-axis="1" data-sign="-1">Y-</button>
            <button data-axis="1" data-sign="1">Y+</button>
            <button data-axis="2" data-sign="-1">Z-</button>
            <button data-axis="2" data-sign="1">Z+</button>
          </div>
        </div>

        <div class="pd-it-toast" id="pd-it-toast"></div>
      </div>
    `;

    document.body.appendChild(panel);

    if (isCollapsed) {
      panel.classList.add('collapsed');
      const minBtn = panel.querySelector('#pd-it-min');
      if (minBtn) minBtn.textContent = '+';
    }

    // Kéo thả di chuyển bảng (Draggable Header)
    const header = panel.querySelector('#pd-it-header');
    let isDraggingPanel = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      isDraggingPanel = true;
      const rect = panel.getBoundingClientRect();
      dragOffsetX = e.clientX - rect.left;
      dragOffsetY = e.clientY - rect.top;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDraggingPanel) return;
      panel.style.left = `${Math.max(10, e.clientX - dragOffsetX)}px`;
      panel.style.top = `${Math.max(10, e.clientY - dragOffsetY)}px`;
      panel.style.right = 'auto';
    });

    window.addEventListener('mouseup', () => {
      isDraggingPanel = false;
    });

    // Thu nhỏ / Mở rộng
    panel.querySelector('#pd-it-min').onclick = () => {
      isCollapsed = !isCollapsed;
      panel.classList.toggle('collapsed', isCollapsed);
      panel.querySelector('#pd-it-min').textContent = isCollapsed ? '+' : '–';
      try { localStorage.setItem('pd_it_collapsed', isCollapsed); } catch {}
    };

    // Sự kiện nút bấm
    panel.querySelector('#pd-it-filter-btn').onclick = applyCvatFilter;
    panel.querySelector('#pd-it-unfilter-btn').onclick = clearCvatFilter;
    panel.querySelector('#pd-it-clear-btn').onclick = () => {
      selectedSet.clear();
      renderState();
    };

    panel.querySelector('#pd-it-autofilter').onchange = (e) => {
      autoFilter = e.target.checked;
    };

    panel.querySelector('#pd-it-ground-btn').onclick = runSpatialGrounding;
    panel.querySelector('#pd-it-swap-btn').onclick = runSwapCuboids;

    panel.querySelector('#pd-it-swap-a').oninput = renderState;
    panel.querySelector('#pd-it-swap-b').oninput = renderState;

    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-axis]');
      if (b) moveActive(Number(b.dataset.axis), Number(b.dataset.sign));
    });

    // Đăng ký phím tắt toàn cục
    window.addEventListener('keydown', (e) => {
      if (e.target.matches('input, textarea, select')) return;

      // Shift + G: Căn đất mặt phẳng không gian
      if (e.shiftKey && (e.key === 'G' || e.key === 'g')) {
        if (selectedSet.size >= 2) {
          e.preventDefault();
          runSpatialGrounding();
        }
      }

      // Shift + X: Hoán đổi 2 Cuboid
      if (e.shiftKey && (e.key === 'X' || e.key === 'x')) {
        const inputA = document.querySelector('#pd-it-swap-a');
        const inputB = document.querySelector('#pd-it-swap-b');
        if (Number(inputA?.value) && Number(inputB?.value)) {
          e.preventDefault();
          runSwapCuboids();
        }
      }
    });

    renderState();
  }

  setupMarqueeSelection();
  setTimeout(mountPanel, 1000);
})();
