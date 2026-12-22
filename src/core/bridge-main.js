// bridge-main.js - Plugin cầu nối chạy trong ngữ cảnh trang (world: MAIN)
// Đăng ký trực tiếp với window.cvatUI của CVAT để đọc/ghi annotation trong RAM mà không cần reload
// Tác giả: taquanglocit-tech

(() => {
  if (window.__cvatSuperProBridge) return;
  window.__cvatSuperProBridge = true;

  const REQ = 'cvat-super-pro:req';
  const RES = 'cvat-super-pro:res';
  const EVT = 'cvat-super-pro:evt';
  let ctx = null; // { core, store, dispatch, actionCreators }
  let internalOpDepth = 0;
  let lastInternalOpTs = 0;
  let storeUnsubscribe = null;

  // ========== Global Object Pin (Ghim đối tượng toàn cục) ==========
  // Khi lockedCvatClientId != null, mọi sự kiện hover trên Canvas 3D khiến CVAT
  // activate xe khác sẽ bị "đẩy ngược" — Tool re-dispatch activateObject(lockedId)
  // để 3 side views (Top/Side/Front) giữ cố định trên xe đang ghim.
  let lockedCvatClientId = null;
  let isHardPinned = false;
  let lastCanvasClickTs = 0;
  let canvasClickPending = false;
  let clickListenersBound = false;
  let hookedCanvasInstance = null;
  let nativeHandlesInitialized = false;

  // ========== LÁ CHẮN 2 LỚP: CHẶN ĐỨNG HOVER ĐỔI XE TẠI MẦM MỐNG ==========
  function hookCanvasInstance() {
    const canvasInstance = ctx?.store?.getState?.()?.annotation?.canvas?.instance;
    if (!canvasInstance) return false;
    if (hookedCanvasInstance === canvasInstance) return true;
    hookedCanvasInstance = canvasInstance;

    // 1. Chốt chặn Layer 1: Đón bắt sự kiện 'canvas.selected' ở Capture Phase trên perspective DOM
    const doms = typeof canvasInstance.html === 'function' ? canvasInstance.html() : null;
    const perspectiveDom = doms?.perspective;

    if (perspectiveDom && !perspectiveDom._superProCaptureAttached) {
      perspectiveDom._superProCaptureAttached = true;

      // Capture phase: Chặn trước khi CVAT canvas-wrapper3D nhận được sự kiện hover
      perspectiveDom.addEventListener('canvas.selected', (e) => {
        if (lockedCvatClientId != null) {
          const targetId = e.detail?.clientID;
          if (targetId != null && Number(targetId) !== Number(lockedCvatClientId)) {
            // Tiêu diệt sự kiện hover đổi xe ngay tại mầm mống!
            e.stopImmediatePropagation();
            e.stopPropagation();
            e.preventDefault();
          }
        }
      }, true); // useCapture = true là chìa khóa chặn đứng trước listener của CVAT

      // Lắng nghe sự kiện click chủ đích trên canvas 3D để tự động mở khóa (trừ khi bật Hard Pin)
      perspectiveDom.addEventListener('canvas.clicked', (e) => {
        const clickedId = e.detail?.clientID;
        if (clickedId != null && lockedCvatClientId != null && Number(clickedId) !== Number(lockedCvatClientId)) {
          if (isHardPinned) return; // Khóa cứng tuyệt đối: Không nhả khi lỡ tay click canvas
          const prev = lockedCvatClientId;
          lockedCvatClientId = null;
          emitEvt({ type: 'cvat-lock-auto-released', prevLocked: prev, newActiveId: Number(clickedId), reason: 'canvas-clicked' });
        }
      }, true);
    }

    // 2. Chốt chặn Layer 2: Bọc bảo vệ hàm activate() của canvasInstance
    if (typeof canvasInstance.activate === 'function' && !canvasInstance._superProActivateWrapped) {
      canvasInstance._superProActivateWrapped = true;
      const origActivate = canvasInstance.activate.bind(canvasInstance);
      canvasInstance._origActivate = origActivate;
      canvasInstance.activate = function(clientID, ...args) {
        if (lockedCvatClientId != null && clientID !== null && Number(clientID) !== Number(lockedCvatClientId)) {
          const isRecentClick = Date.now() - lastCanvasClickTs < 400;
          if (internalOpDepth > 0 || isRecentClick) {
            return origActivate(clientID, ...args);
          }
          // Chặn đứng lệnh activate do hover gây ra cho 3 side views!
          return;
        }
        return origActivate(clientID, ...args);
      };
    }

    setupNativeEdgeResizeHandles();
    return true;
  }

  function beginInternalOp() {
    internalOpDepth += 1;
    lastInternalOpTs = Date.now();
  }

  function endInternalOp() {
    internalOpDepth = Math.max(0, internalOpDepth - 1);
    lastInternalOpTs = Date.now();
  }

  function emitEvt(payload) {
    document.dispatchEvent(new CustomEvent(EVT, { detail: JSON.stringify(payload) }));
  }

  // Phát sự kiện "đã lưu" (chống phát trùng khi cả Redux lẫn DOM cùng báo trong vài trăm ms)
  let lastSavedEmitTs = 0;
  function emitSaved(source) {
    const now = Date.now();
    if (now - lastSavedEmitTs < 1200) return;
    lastSavedEmitTs = now;
    emitEvt({ type: 'cvat-saved', source, unsaved: false });
  }

  function readUnsaved() {
    try {
      const job = ctx?.store?.getState?.()?.annotation?.job?.instance;
      return job ? !!job.annotations.hasUnsavedChanges() : false;
    } catch {
      return false;
    }
  }

  // Dự phòng DOM: theo dõi nút Save gốc của CVAT. Khi class "cvat-annotation-disabled-header-button"
  // (chỉ bật trong lúc đang lưu) biến mất mà CVAT không còn thay đổi chưa lưu thì coi như lưu xong.
  let saveBtnObserver = null;
  let saveBtnWatched = null;
  let saveBtnTimer = null;
  function watchSaveButtonDom() {
    if (saveBtnTimer) return;
    const SAVE_SEL = '.cvat-annotation-header-save-button';
    const DISABLED = 'cvat-annotation-disabled-header-button';
    saveBtnTimer = setInterval(() => {
      const btn = document.querySelector(SAVE_SEL);
      if (!btn || btn === saveBtnWatched) return;
      saveBtnObserver?.disconnect();
      saveBtnWatched = btn;
      let wasSaving = btn.classList.contains(DISABLED);
      saveBtnObserver = new MutationObserver(() => {
        const nowSaving = btn.classList.contains(DISABLED);
        if (wasSaving && !nowSaving) {
          // Đợi CVAT kịp xóa cờ unsaved rồi mới kiểm tra
          setTimeout(() => { if (!readUnsaved()) emitSaved('dom'); }, 250);
        }
        wasSaving = nowSaving;
      });
      saveBtnObserver.observe(btn, { attributes: true, attributeFilter: ['class'] });
    }, 1000);
  }

  function stopSaveButtonDomWatch() {
    if (saveBtnTimer) { clearInterval(saveBtnTimer); saveBtnTimer = null; }
    saveBtnObserver?.disconnect();
    saveBtnObserver = null;
    saveBtnWatched = null;
  }

  // ========== Phân biệt HOVER vs CLICK trên Canvas 3D ==========
  // Khi đang ghim xe #12 mà người dùng CLICK vào xe #15, đó là hành động có chủ đích
  // → tự động mở ghim và cho phép chuyển sang xe mới.
  // Hover (chỉ rê chuột) thì giữ nguyên ghim.
  function bindCanvasClickListeners() {
    hookCanvasInstance();
    setInterval(hookCanvasInstance, 1000);

    if (clickListenersBound) return;
    const tryBind = () => {
      hookCanvasInstance();
      const perspEl = document.querySelector('.cvat-canvas3d-perspective');
      if (!perspEl) return false;
      perspEl.addEventListener('mousedown', () => {
        canvasClickPending = true;
      }, true);
      perspEl.addEventListener('mouseup', () => {
        if (canvasClickPending) {
          lastCanvasClickTs = Date.now();
        }
        setTimeout(() => { canvasClickPending = false; }, 350);
      }, true);
      // Sidebar click: khi người dùng click vào sidebar item
      document.addEventListener('click', (e) => {
        const sidebarItem = e.target.closest?.('[id^="cvat-objects-sidebar-state-item-"]');
        if (sidebarItem) {
          lastCanvasClickTs = Date.now();
          canvasClickPending = false;
        }
      }, true);
      clickListenersBound = true;
      return true;
    };
    if (!tryBind()) {
      // Canvas chưa render xong, thử lại sau
      const retryId = setInterval(() => { if (tryBind()) clearInterval(retryId); }, 800);
      setTimeout(() => clearInterval(retryId), 15000);
    }
  }

  function setupStoreWatcher() {
    if (!ctx || !ctx.store || typeof ctx.store.subscribe !== 'function') return;
    if (storeUnsubscribe) {
      try { storeUnsubscribe(); } catch {}
      storeUnsubscribe = null;
    }

    // Chặn đứng hoàn toàn sự kiện đổi xe do rê chuột (hover) trên sidebar hoặc canvas khi ĐANG KHÓA
    if (!ctx.store._superProDispatchWrapped) {
      ctx.store._superProDispatchWrapped = true;
      const origDispatch = ctx.store.dispatch.bind(ctx.store);
      ctx.store.dispatch = function(action) {
        if (lockedCvatClientId != null && action && action.type === 'ACTIVATE_OBJECT') {
          const actId = action.payload?.activatedStateID;
          if (actId != null && Number(actId) !== Number(lockedCvatClientId)) {
            if (internalOpDepth > 0) return origDispatch(action);
            return; // Đóng băng, không đổi xe do hover!
          }
        }
        return origDispatch(action);
      };
    }

    watchSaveButtonDom();
    bindCanvasClickListeners();

    let lastFrame = null;
    let lastActiveId = null;
    let lastFrameSig = '';
    let lastHistSig = '';
    let lastSaving = false;
    let lastUnsaved = null;
    let notifyTimer = null;
    let pendingAnnotationsChanged = false;
    let pendingFrameChanged = false;
    let pendingActiveChanged = false;

    const histKey = (a) => (Array.isArray(a) ? `${a[0]}@${a[1]}` : '');

    // Hai chữ ký tách riêng:
    //  - histSig : lịch sử Undo/Redo của CVAT, KHÔNG phụ thuộc frame (bắt được cả Undo/Redo nhảy frame)
    //  - frameSig: trạng thái các cuboid track ở frame hiện tại, chỉ so sánh khi frame không đổi
    //    (vì bước sang frame khác thì điểm nội suy đổi theo, không phải do người dùng sửa)
    const computeSnapshot = () => {
      const st = ctx?.store?.getState?.()?.annotation;
      if (!st || !st.job?.instance || !st.player) return null;
      const frame = st.player.frame?.number ?? 0;
      const rawActive = st.annotations?.activatedStateID ?? st.canvas?.activeElement?.clientID ?? null;
      const activeId = rawActive !== null && rawActive !== undefined ? Number(rawActive) : null;
      const states = Array.isArray(st.annotations?.states) ? st.annotations.states : [];
      const undo = st.annotations?.history?.undo || [];
      const redo = st.annotations?.history?.redo || [];
      const histSig = `${undo.length}|${redo.length}|${histKey(undo[undo.length - 1])}|${histKey(redo[redo.length - 1])}`;
      const frameSig = states
        .filter((s) => s && s.objectType === 'track' && s.shapeType === 'cuboid')
        .map((s) => `${s.clientID}:${s.updated || 0}:${s.keyframe ? 1 : 0}:${s.outside ? 1 : 0}:${s.occluded ? 1 : 0}:${Array.isArray(s.points) ? s.points.map((v) => Number(v).toFixed(3)).join(',') : ''}`)
        .join('|');
      const saving = !!st.annotations?.saving?.uploading;
      return { frame, activeId, histSig, frameSig, saving };
    };

    const initSnap = computeSnapshot();
    if (initSnap) {
      lastFrame = initSnap.frame;
      lastActiveId = initSnap.activeId;
      lastFrameSig = initSnap.frameSig;
      lastHistSig = initSnap.histSig;
      lastSaving = initSnap.saving;
      lastUnsaved = readUnsaved();
    }

    storeUnsubscribe = ctx.store.subscribe(() => {
      const snap = computeSnapshot();
      if (!snap) return;

      // 1. Sự kiện LƯU: uploading true -> false và CVAT không còn thay đổi chưa lưu
      //    (Nút Save gốc và phím Ctrl+S cùng đi qua saveAnnotationsAsync nên cùng bị bắt ở đây)
      const justFinishedSaving = lastSaving && !snap.saving;
      lastSaving = snap.saving;
      const unsaved = readUnsaved();
      const unsavedChanged = unsaved !== lastUnsaved;
      lastUnsaved = unsaved;
      if (justFinishedSaving) {
        if (!unsaved) emitSaved('redux');
        else emitEvt({ type: 'cvat-save-failed', unsaved: true });
      } else if (unsavedChanged) {
        // Trạng thái "chưa lưu" gốc của CVAT thay đổi (kể cả do Tool ghi xuống) để Tool cập nhật nút Lưu
        emitEvt({ type: 'cvat-unsaved', unsaved });
      }

      // 2. Thay đổi frame / track được chọn / dữ liệu annotation
      const frameChanged = snap.frame !== lastFrame;
      const activeChanged = snap.activeId !== lastActiveId;
      const histChanged = snap.histSig !== lastHistSig;
      const frameSigChanged = snap.frameSig !== lastFrameSig;
      // Đổi frame đơn thuần làm frameSig đổi theo nên KHÔNG tính là sửa dữ liệu
      const annotationsChanged = histChanged || (!frameChanged && frameSigChanged);

      lastFrame = snap.frame;
      lastActiveId = snap.activeId;
      lastFrameSig = snap.frameSig;
      lastHistSig = snap.histSig;

      // ========== GLOBAL OBJECT PIN: Bảo vệ Redux Store ==========
      if (activeChanged && lockedCvatClientId != null && snap.activeId !== lockedCvatClientId) {
        const isRecentClick = Date.now() - lastCanvasClickTs < 400;
        if (isRecentClick) {
          const prevLocked = lockedCvatClientId;
          lockedCvatClientId = null;
          emitEvt({ type: 'cvat-lock-auto-released', prevLocked, newActiveId: snap.activeId, reason: 'click' });
        } else {
          // Phục hồi ngay lập tức trong RAM nếu có hành động ngoài ý muốn lọt qua
          beginInternalOp();
          try {
            ctx.dispatch(ctx.actionCreators.activateObject(lockedCvatClientId, null, null));
            const ci = ctx.store?.getState()?.annotation?.canvas?.instance;
            if (ci && typeof ci._origActivate === 'function') {
              ci._origActivate(lockedCvatClientId, null);
            } else if (ci && typeof ci.activate === 'function') {
              ci.activate(lockedCvatClientId, null);
            }
            ci?.render?.();
          } catch (err) {
            console.warn('[CVAT Super Pro] Phục hồi xe ghim thất bại:', err);
          } finally {
            endInternalOp();
          }
          lastActiveId = lockedCvatClientId;
          return; // Nuốt sự kiện đổi xe do hover
        }
      }

      if (!frameChanged && !activeChanged && !annotationsChanged) return;

      // Bỏ qua các thay đổi dữ liệu do chính Tool vừa ghi xuống CVAT để tránh vòng lặp đồng bộ thừa
      const internal = internalOpDepth > 0 || (Date.now() - lastInternalOpTs < 140 && !activeChanged && !frameChanged);
      if (internal && !frameChanged && !activeChanged) return;

      if (annotationsChanged && !internal) pendingAnnotationsChanged = true;
      if (frameChanged) pendingFrameChanged = true;
      if (activeChanged) pendingActiveChanged = true;
      if (!pendingAnnotationsChanged && !pendingFrameChanged && !pendingActiveChanged) return;

      if (notifyTimer) clearTimeout(notifyTimer);
      notifyTimer = setTimeout(() => {
        notifyTimer = null;
        const payload = {
          type: 'cvat-updated',
          frame: lastFrame,
          activeId: lastActiveId,
          annotationsChanged: pendingAnnotationsChanged,
          frameChanged: pendingFrameChanged,
          activeChanged: pendingActiveChanged,
          unsaved: readUnsaved(),
        };
        pendingAnnotationsChanged = false;
        pendingFrameChanged = false;
        pendingActiveChanged = false;
        emitEvt(payload);
      }, pendingAnnotationsChanged && !pendingFrameChanged ? 150 : 60);
    });
  }

  function register() {
    if (ctx || !window.cvatUI || typeof window.cvatUI.registerComponent !== 'function') return !!ctx;
    window.cvatUI.registerComponent((args) => {
      ctx = args;
      setupStoreWatcher();
      return {
        name: 'CVAT 3D Super Pro - taquanglocit-tech',
        destructor: () => {
          if (storeUnsubscribe) {
            try { storeUnsubscribe(); } catch {}
            storeUnsubscribe = null;
          }
          stopSaveButtonDomWatch();
          ctx = null;
        }
      };
    });
    return !!ctx;
  }

  // Chờ đợi window.cvatUI sẵn sàng sau khi React mount
  if (!register()) {
    document.addEventListener('plugins.ready', register);
    let tries = 0;
    const timer = setInterval(() => {
      if (register() || ++tries > 120) clearInterval(timer);
    }, 500);
  }

  function annotationState() {
    if (!ctx) throw new Error('Chưa kết nối được với plugin CVAT');
    const st = ctx.store.getState().annotation;
    const job = st && st.job && st.job.instance;
    if (!job) throw new Error('Chưa mở job trên CVAT');
    return { job, frame: st.player.frame.number };
  }

  function trackStatesAt(job, frame) {
    return job.annotations.get(frame, true, [])
      .then((states) => states.filter((s) => s.objectType === 'track' && s.shapeType === 'cuboid'));
  }

  // Xoay 180 độ quanh trục thẳng đứng cục bộ ez của Cuboid (giữ đúng độ nghiêng mặt dốc Roll/Pitch)
  function flipEulerLocalZ(r) {
    const a = Math.cos(r[0]), b = Math.sin(r[0]);
    const c = Math.cos(r[1]), d = Math.sin(r[1]);
    const e = Math.cos(r[2]), f = Math.sin(r[2]);
    const ae = a * e, af = a * f, be = b * e, bf = b * f;
    const ex = [-c * e, -(af + be * d), -(bf - ae * d)];
    const ey = [c * f, -(ae - bf * d), -(be + af * d)];
    const ez = [d, -b * c, a * c];
    const y = Math.asin(Math.min(1, Math.max(-1, ez[0])));
    if (Math.abs(ez[0]) < 0.9999999) {
      return [Math.atan2(-ez[1], ez[2]), y, Math.atan2(-ey[0], ex[0])];
    }
    return [Math.atan2(ey[2], ey[1]), y, 0];
  }

  function getSubViewData(ci, viewKey) {
    if (!ci) return null;
    const doms = typeof ci?.html === 'function' ? ci.html() : null;
    let canvasEl = doms?.[viewKey];
    if (!canvasEl) {
      canvasEl = document.querySelector(`.cvat-canvas3d-${viewKey}view canvas`);
    }
    if (!canvasEl && (viewKey === 'perspective' || viewKey === 'perspectiveview')) {
      canvasEl = document.querySelector('.cvat-canvas3d-perspective canvas') || doms?.perspective;
    }
    if (!canvasEl) return null;
    const views = ci.views || ci.view?.views || ci.model?.data?.views || null;
    const viewObj = views?.[viewKey];
    const camera = viewObj?.camera || canvasEl._camera || null;
    return { canvasEl, camera, viewObj };
  }

  const methods = {
    async status() {
      if (!ctx) return { ready: false };
      const st = ctx.store.getState().annotation;
      const job = st && st.job && st.job.instance;
      return {
        ready: !!job,
        jobId: job ? job.id : null,
        dimension: job ? job.dimension : null,
        unsaved: job ? job.annotations.hasUnsavedChanges() : false,
      };
    },

    // Lấy thông tin đối tượng đang được chọn/active trên giao diện CVAT
    async getActiveElement() {
      if (!ctx) return null;
      const st = ctx.store.getState().annotation;
      if (!st || !st.player) return null;
      const frame = st.player.frame.number;
      const activeId = st.annotations?.activatedStateID ?? st.canvas?.activeElement?.clientID ?? null;
      if (!activeId) return { activeId: null, frame };
      const { job } = annotationState();
      try {
        const states = await trackStatesAt(job, frame);
        const s = states.find((x) => x.clientID === Number(activeId));
        if (!s) return { activeId: Number(activeId), frame, state: null };
        return {
          activeId: Number(activeId),
          frame,
          state: {
            clientID: s.clientID,
            serverID: s.serverID ?? null,
            label: { id: s.label.id, name: s.label.name, color: s.label.color },
            points: Array.from(s.points),
            keyframe: s.keyframe,
            outside: s.outside,
            occluded: s.occluded,
            attributes: s.attributes && typeof s.attributes === 'object' ? { ...s.attributes } : {},
          }
        };
      } catch {
        return { activeId: Number(activeId), frame, state: null };
      }
    },

    // Kích hoạt một track trên màn hình CVAT
    async activateObject(args) {
      if (!ctx || !ctx.actionCreators?.activateObject) return false;
      const rawId = (args && typeof args === 'object' && 'clientID' in args) ? args.clientID : args;
      const numId = Number(rawId);
      if (isNaN(numId)) return false;

      // Cập nhật timestamp click để không bị Redux Lock nuốt action
      lastCanvasClickTs = Date.now();
      if (lockedCvatClientId != null) {
        lockedCvatClientId = numId;
      }

      ctx.dispatch(ctx.actionCreators.activateObject(numId, null, null));
      const canvasInstance = ctx.store?.getState()?.annotation?.canvas?.instance;
      if (canvasInstance && typeof canvasInstance.activate === 'function') {
        canvasInstance.activate(numId, null);
      }
      return true;
    },

    // Dịch cuboid đang có trong frame hiện tại theo vector world. Dùng cho
    // các trường hợp pre-label lệch xa, không chạm vào kích thước hay góc box.
    async moveObject({ clientID, frame, delta = [0, 0, 0] }) {
      const { job } = annotationState();
      const curFrame = frame !== undefined ? Number(frame) : ctx.store.getState().annotation.player.frame.number;
      const d = Array.isArray(delta) ? delta.map(Number) : [0, 0, 0];
      if (d.length !== 3 || d.some((v) => !Number.isFinite(v))) return false;
      const states = await trackStatesAt(job, curFrame);
      const s = states.find((x) => x.clientID === Number(clientID));
      if (!s) return false;
      const pts = Array.from(s.points);
      pts[0] += d[0]; pts[1] += d[1]; pts[2] += d[2];
      s.points = pts;
      await s.save();
      await methods.refresh();
      return true;
    },

    // Nhảy tới một frame cụ thể trên CVAT
    async changeFrame({ frame }) {
      if (!ctx || !ctx.actionCreators?.changeFrameAsync) return false;
      const targetFrame = Number(frame);
      const curFrame = ctx.store?.getState()?.annotation?.player?.frame?.number;
      // Nếu nhảy tới đúng frame hiện tại, chỉ cần refresh dữ liệu chứ không tải lại PCD để tránh kẹt spinner
      if (curFrame === targetFrame) {
        return methods.refresh();
      }
      await ctx.dispatch(ctx.actionCreators.changeFrameAsync(targetFrame, undefined, undefined, true));
      return true;
    },

    // Đảo đầu xe 180 độ tức thời trong RAM (xoay chuẩn theo trục ez cục bộ của box)
    async flipActiveHeading({ clientID, frame, allFrames }) {
      const { job } = annotationState();
      const curFrame = frame !== undefined ? Number(frame) : ctx.store.getState().annotation.player.frame.number;
      if (!allFrames) {
        const states = await trackStatesAt(job, curFrame);
        const s = states.find((x) => x.clientID === Number(clientID));
        if (!s) return false;
        const pts = Array.from(s.points);
        const [rx, ry, rz] = flipEulerLocalZ([pts[3], pts[4], pts[5]]);
        pts[3] = rx; pts[4] = ry; pts[5] = rz;
        s.points = pts;
        await s.save();
        await methods.refresh();
        return true;
      }
      const { startFrame, stopFrame } = job;
      for (let f = startFrame; f <= stopFrame; f++) {
        try {
          const states = await trackStatesAt(job, f);
          const s = states.find((x) => x.clientID === Number(clientID));
          if (s && s.keyframe) {
            const pts = Array.from(s.points);
            const [rx, ry, rz] = flipEulerLocalZ([pts[3], pts[4], pts[5]]);
            pts[3] = rx; pts[4] = ry; pts[5] = rz;
            s.points = pts;
            await s.save();
          }
        } catch { /* tiếp tục */ }
      }
      await methods.refresh();
      return true;
    },

    // Dịch tâm theo trục ez cục bộ của box để đáy chạm mặt đất tức thời
    async snapActiveGround({ clientID, frame, offsetZ }) {
      const { job } = annotationState();
      const curFrame = frame !== undefined ? Number(frame) : ctx.store.getState().annotation.player.frame.number;
      const states = await trackStatesAt(job, curFrame);
      const s = states.find((x) => x.clientID === Number(clientID));
      if (!s) return false;
      const pts = Array.from(s.points);
      const a = Math.cos(pts[3]), b = Math.sin(pts[3]);
      const c = Math.cos(pts[4]), d = Math.sin(pts[4]);
      const shift = Number(offsetZ);
      pts[0] += d * shift;
      pts[1] += (-b * c) * shift;
      pts[2] += (a * c) * shift;
      s.points = pts;
      await s.save();
      await methods.refresh();
      return true;
    },

    // Lấy danh sách Labels kèm định nghĩa Attributes trực tiếp từ RAM của CVAT (luôn đồng bộ 100%)
    async readLabels() {
      const { job } = annotationState();
      const st = ctx.store.getState().annotation;
      const rawLabels = job.labels || st?.job?.labels || [];
      return rawLabels.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        attributes: Array.isArray(l.attributes) ? l.attributes.map((a) => ({
          id: a.id,
          name: a.name,
          mutable: a.mutable !== false,
          input_type: (a.inputType || a.input_type || 'select').toLowerCase(),
          default_value: a.defaultValue ?? a.default_value ?? '',
          values: Array.isArray(a.values) ? [...a.values] : (typeof a.values === 'string' ? a.values.split(/\r?\n/) : []),
        })) : [],
      }));
    },

    // Lấy toạ độ cuboid của tất cả các track ở dải frames từ RAM của CVAT
    async readTracks({ frames }) {
      const { job } = annotationState();
      const tracks = new Map();
      for (const frame of frames) {
        let states;
        try { states = await trackStatesAt(job, frame); } catch { continue; }
        for (const s of states) {
          let t = tracks.get(s.clientID);
          if (!t) {
            t = { clientID: s.clientID, serverID: s.serverID ?? null, labelId: s.label.id, shapes: [] };
            tracks.set(s.clientID, t);
          }
          if (s.keyframe) {
            t.shapes.push({
              type: 'cuboid',
              frame,
              points: Array.from(s.points),
              outside: !!s.outside,
              occluded: !!s.occluded,
              z_order: s.zOrder || 0,
              rotation: 0,
              attributes: s.attributes && typeof s.attributes === 'object' && !Array.isArray(s.attributes)
                ? { ...s.attributes }
                : {},
            });
          }
        }
      }
      return [...tracks.values()].filter((t) => t.shapes.length).sort((a, b) => a.clientID - b.clientID);
    },

    // Lấy nhanh toạ độ của 1 track tại một frame cụ thể (cho tính năng Ghost Frames / Onion Skinning)
    async getTrackAtFrame({ clientID, frame }) {
      const { job } = annotationState();
      const states = await trackStatesAt(job, frame);
      const state = states.find((s) => s.clientID === clientID);
      if (!state) return null;
      return {
        clientID: state.clientID,
        frame,
        keyframe: state.keyframe,
        outside: state.outside,
        points: Array.from(state.points),
      };
    },

    // Ghi các keyframe và attributes vào bộ nhớ RAM của CVAT qua ObjectState (tự tạo Undo history trên CVAT)
    async applyTrack({ clientID, shapes, current }) {
      beginInternalOp();
      try {
        const { job } = annotationState();
        const want = new Map(shapes.map((s) => [s.frame, s]));
        const have = new Map(current.map((s) => [s.frame, s]));
        const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
        const sameAttrs = (a, b) => {
          const objA = a && typeof a === 'object' && !Array.isArray(a) ? a : {};
          const objB = b && typeof b === 'object' && !Array.isArray(b) ? b : {};
          const keysA = Object.keys(objA);
          const keysB = Object.keys(objB);
          if (keysA.length !== keysB.length) return false;
          return keysA.every((k) => (k in objB) && String(objA[k]) === String(objB[k]));
        };
        let changed = 0;

        // Cập nhật hoặc thêm keyframe
        for (const [frame, s] of want) {
          const old = have.get(frame);
          const state = (await trackStatesAt(job, frame)).find((x) => x.clientID === clientID);
          if (!state) {
            console.warn(`[CVAT Super Pro] Bỏ qua: Không tìm thấy track ${clientID} ở frame ${frame}`);
            continue;
          }
          const wasKf = !!state.keyframe;
          if (wasKf && old && same(old.points, s.points) && old.outside === s.outside && !!old.occluded === !!s.occluded && sameAttrs(old.attributes, s.attributes)) {
            continue;
          }
          // Đảm bảo nếu frame nằm trong danh sách keyframe của Tool nhưng trên CVAT đang là frame nội suy (keyframe == false)
          // thì luôn bật state.keyframe = true trước khi lưu
          if (!wasKf) state.keyframe = true;
          if (!old || !wasKf || !same(old.points, s.points)) state.points = s.points;
          if (!old || !wasKf || old.outside !== s.outside) state.outside = !!s.outside;
          if (!old || !wasKf || !!old.occluded !== !!s.occluded) state.occluded = !!s.occluded;
          if (!old || !wasKf || !sameAttrs(old.attributes, s.attributes)) {
            if (s.attributes && typeof s.attributes === 'object' && !Array.isArray(s.attributes)) {
              const nextAttrs = { ...(state.attributes || {}) };
              for (const [k, v] of Object.entries(s.attributes)) {
                const numK = Number(k);
                nextAttrs[Number.isNaN(numK) ? k : numK] = String(v);
              }
              state.attributes = nextAttrs;
            }
          }
          await state.save();
          changed += 1;
        }

        // Xoá bớt keyframe nếu người dùng bỏ
        for (const frame of have.keys()) {
          if (want.has(frame)) continue;
          const state = (await trackStatesAt(job, frame)).find((x) => x.clientID === clientID);
          if (!state || !state.keyframe) continue;
          state.keyframe = false;
          await state.save();
          changed += 1;
        }
        return { changed };
      } finally {
        endInternalOp();
      }
    },

    // Nhảy màn hình chính CVAT tới đúng Frame, kích hoạt Cuboid và lia Camera 3D nhìn thẳng vào tọa độ (X, Y, Z) của Cuboid
    async focusTrackInMain({ frame, clientID, targetCenter }) {
      if (!ctx) return false;
      const targetFrame = Number(frame);
      const curFrame = ctx.store?.getState()?.annotation?.player?.frame?.number;
      await methods.changeFrame({ frame: targetFrame });

      if (curFrame !== targetFrame) {
        await new Promise((r) => setTimeout(r, 110));
      }

      if (clientID !== undefined && clientID !== null) {
        await methods.activateObject({ clientID: Number(clientID) });
        const sideItem = document.getElementById(`cvat-objects-sidebar-state-item-${clientID}`);
        if (sideItem && typeof sideItem.scrollIntoView === 'function') {
          sideItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }

      // Lia Camera 3D của CVAT nhìn thẳng vào Cuboid
      try {
        const canvasInstance = ctx.store?.getState()?.annotation?.canvas?.instance;
        if (canvasInstance) {
          if (clientID !== undefined && clientID !== null && typeof canvasInstance.focus === 'function') {
            canvasInstance.focus(Number(clientID));
          }
          if (Array.isArray(targetCenter) && targetCenter.length === 3) {
            const [cx, cy, cz] = targetCenter;
            const ctrl =
              canvasInstance.view?.views?.perspective?.controls ||
              canvasInstance.controller?.perspective?.controls ||
              canvasInstance.model?.data?.views?.perspective?.controls ||
              null;
            if (ctrl) {
              if (typeof ctrl.setTarget === 'function') {
                ctrl.setTarget(cx, cy, cz, true);
              } else if (ctrl.target && typeof ctrl.target.set === 'function') {
                ctrl.target.set(cx, cy, cz);
                ctrl.update?.();
              }
            }
          }
          canvasInstance.render?.();
        }
      } catch { /* Bỏ qua nếu phiên bản CVAT đóng gói controls khác */ }

      return true;
    },

    // Đưa màn hình chính CVAT tới đúng Frame & vị trí 2 box bị trùng lặp (Overlap) để người dùng trực tiếp quan sát
    async focusOverlapInMain({ frame, clientIDA, clientIDB, targetCenter, highlightBoxes }) {
      if (!ctx) return false;
      const targetFrame = Number(frame);
      await methods.changeFrame({ frame: targetFrame });

      // Đợi ngắn nếu CVAT vừa chuyển frame để Three.js kịp nạp xong cuboid của frame mới
      await new Promise((r) => setTimeout(r, 120));

      if (clientIDA !== undefined && clientIDA !== null) {
        await methods.activateObject({ clientID: Number(clientIDA) });
        const sideItem = document.getElementById(`cvat-objects-sidebar-state-item-${clientIDA}`);
        if (sideItem && typeof sideItem.scrollIntoView === 'function') {
          sideItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }

      // Lia tâm xoay Camera 3D của CVAT về đúng trung điểm 2 box bị trùng lặp (nếu truy cập được controls)
      try {
        const canvasInstance = ctx.store?.getState()?.annotation?.canvas?.instance;
        if (canvasInstance && Array.isArray(targetCenter) && targetCenter.length === 3) {
          const [cx, cy, cz] = targetCenter;
          const ctrl =
            canvasInstance.controller?.perspective?.controls ||
            canvasInstance.view?.views?.perspective?.controls ||
            canvasInstance.model?.data?.views?.perspective?.controls ||
            null;
          if (ctrl && ctrl.target && typeof ctrl.target.set === 'function') {
            ctrl.target.set(cx, cy, cz);
            ctrl.update?.();
          }
        }
      } catch { /* Bỏ qua nếu phiên bản CVAT đóng gói controls khác */ }

      // Vẽ viền sáng nổi bật cho cả 2 box A và B trên màn hình 3D chính để nhìn thấy ngay sự chồng lấn
      if (Array.isArray(highlightBoxes) && highlightBoxes.length) {
        await methods.showGhostInMainScene({ ghosts: highlightBoxes });
        if (window.__cvatSuperProOverlapTimer) clearTimeout(window.__cvatSuperProOverlapTimer);
        window.__cvatSuperProOverlapTimer = setTimeout(() => {
          methods.hideGhostInMainScene().catch(() => {});
        }, 6000);
      }
      return true;
    },

    // Vẽ lại canvas CVAT mà không tải lại trang và không bị treo loading spinner
    async refresh() {
      if (!ctx) return false;
      const st = ctx.store.getState().annotation;
      const job = st?.job?.instance;
      if (!job) return false;
      const frame = st.player.frame.number;

      beginInternalOp();
      try {
        await methods.hideGhostInMainScene();
        // 1. Đọc danh sách states và history mới nhất từ Job trong RAM
        const filters = st.annotations?.filters || [];
        const states = await job.annotations.get(frame, true, filters);
        let history = {};
        if (job.actions && typeof job.actions.get === 'function') {
          history = await job.actions.get();
        }

        // 2. Dispatch FETCH_ANNOTATIONS_SUCCESS để Redux cập nhật sidebar và Three.js Canvas
        ctx.dispatch({
          type: 'FETCH_ANNOTATIONS_SUCCESS',
          payload: {
            states,
            intervals: [],
            history,
          },
        });

        // 3. Giải phóng spinner nếu canvas.ready đang bị kẹt ở trạng thái false
        if (!ctx.store.getState().annotation.canvas.ready) {
          ctx.dispatch({
            type: 'CONFIRM_CANVAS_READY',
            payload: {},
          });
        }

        // 4. Đồng bộ trực tiếp Three.js Canvas3D ngay lập tức (nếu instance khả dụng)
        const canvasInstance = ctx.store.getState().annotation.canvas.instance;
        const frameData = ctx.store.getState().annotation.player.frame.data;
        if (canvasInstance && typeof canvasInstance.setup === 'function' && frameData) {
          const hiddenZLayers = st.annotations?.zLayer?.hiddenByFrame?.get(frame) || new Set();
          canvasInstance.setup(
            frameData,
            states.filter((s) => s.objectType !== 'tag' && !hiddenZLayers.has(s.zOrder))
          );

          // Khôi phục Canvas về IDLE và tái kích hoạt cuboid đang chọn để dựng lại tay nắm điều khiển (resize/rotate gizmo)
          const activeId = st.annotations?.activatedStateID ?? st.canvas?.activeElement?.clientID ?? null;
          if (typeof canvasInstance.cancel === 'function') {
            canvasInstance.cancel();
          }
          if (typeof canvasInstance.activate === 'function' && activeId !== null) {
            canvasInstance.activate(Number(activeId), null);
          }
          canvasInstance.render?.();
        }
      } catch (err) {
        console.warn('[CVAT Super Pro] Lỗi khi làm mới canvas qua Redux:', err);
      } finally {
        endInternalOp();
      }

      return true;
    },

    // Giải phóng chế độ Canvas 3D để người dùng có thể thao tác bình thường trên CVAT gốc khi tạm ẩn tool
    async releaseCanvasMode() {
      if (!ctx) return false;
      const st = ctx.store.getState().annotation;
      const canvasInstance = st?.canvas?.instance;
      const activeId = st?.annotations?.activatedStateID ?? st?.canvas?.activeElement?.clientID ?? null;

      try {
        // 1. Tắt bỏ bóng ma ghost nếu đang soi vệt
        await methods.hideGhostInMainScene();

        // 2. Gọi cancel() trên canvasInstance để reset mode về Mode.IDLE
        if (canvasInstance && typeof canvasInstance.cancel === 'function') {
          canvasInstance.cancel();
        }

        // 3. Nếu có activeId, kích hoạt lại trên canvas để tạo lại các tay nắm resize/rotate trên Top/Side/Front views
        if (canvasInstance && typeof canvasInstance.activate === 'function' && activeId !== null) {
          canvasInstance.activate(Number(activeId), null);
        }

        // 4. Đồng bộ lại Redux action activateObject để sidebar và canvas cùng nhận biết
        if (ctx.actionCreators?.activateObject && activeId !== null) {
          ctx.dispatch(ctx.actionCreators.activateObject(Number(activeId), null, null));
        }

        // 5. Yêu cầu Three.js render lại 4 khung nhìn
        canvasInstance?.render?.();
      } catch (err) {
        console.warn('[CVAT Super Pro] Lỗi khi giải phóng canvas mode:', err);
      }
      return true;
    },

    // Bấm nút Save gốc của CVAT (kích hoạt quy trình lưu chính thống của CVAT)
    async saveCvat() {
      const { job } = annotationState();
      const btn = document.querySelector('.cvat-annotation-header-save-button');
      if (btn && !btn.classList.contains('cvat-annotation-disabled-header-button')) {
        btn.click();
        for (let i = 0; i < 600; i++) {
          await new Promise((r) => setTimeout(r, 100));
          if (!job.annotations.hasUnsavedChanges()) return { saved: true, via: 'button' };
        }
        throw new Error('CVAT lưu quá lâu (60s) - vui lòng kiểm tra kết nối mạng');
      }
      await job.annotations.save();
      await methods.refresh();
      return { saved: true, via: 'core' };
    },

    // Hiển thị bóng ma (Hộp 3D + Điểm LiDAR quá khứ) trực tiếp lên Three.js Scene chính của CVAT
    async showGhostInMainScene({ ghosts }) {
      if (!ctx || !Array.isArray(ghosts) || !ghosts.length) return false;
      const canvasInstance = ctx.store?.getState()?.annotation?.canvas?.instance;
      if (!canvasInstance || typeof canvasInstance.html !== 'function') return false;

      const doms = canvasInstance.html();
      const scene = doms?.perspective?.scene;
      if (!scene) return false;

      // Xóa bóng ma cũ nếu còn tồn tại
      await methods.hideGhostInMainScene();

      // Trích xuất các hàm khởi tạo Three.js từ đối tượng trong scene
      let BufferGeometry, BufferAttribute, LineSegments, LineBasicMaterial, Points, PointsMaterial, Object3D;

      if (window.THREE) {
        ({ BufferGeometry, BufferAttribute, LineSegments, LineBasicMaterial, Points, PointsMaterial, Object3D } = window.THREE);
      } else {
        scene.traverse((obj) => {
          if (obj.isPoints && !Points) {
            Points = obj.constructor;
            if (obj.material) PointsMaterial = obj.material.constructor;
            if (obj.geometry) {
              BufferGeometry = obj.geometry.constructor;
              if (obj.geometry.attributes?.position) {
                BufferAttribute = obj.geometry.attributes.position.constructor;
              }
            }
          }
          if (obj.isLineSegments && !LineSegments) {
            LineSegments = obj.constructor;
            if (obj.material) LineBasicMaterial = obj.material.constructor;
          }
        });

        // Nếu chưa tìm thấy LineSegments qua traverse, kiểm tra các con trực tiếp
        if (!LineSegments && scene.children) {
          const helper = scene.children.find((c) => c && c.isLineSegments);
          if (helper) {
            LineSegments = helper.constructor;
            if (helper.material) LineBasicMaterial = helper.material.constructor;
          }
        }

        Object3D = (scene.children[0] && scene.children[0].constructor?.__proto__) || scene.constructor?.__proto__ || scene.constructor;
      }

      if (!BufferGeometry || !BufferAttribute) {
        console.warn('[CVAT Super Pro] Không thể khởi tạo Three.js BufferGeometry');
        return false;
      }

      const BOX_EDGES = [
        [0, 1], [2, 3], [4, 5], [6, 7],
        [0, 2], [1, 3], [4, 6], [5, 7],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];

      const ghostGroup = new (Object3D || scene.constructor)();
      ghostGroup.name = 'cvat_super_pro_ghost_group';

      for (const g of ghosts) {
        const color = g.color || 0x00e5ff;

        // 1. Dựng khung viền hộp 3D (Wireframe Box)
        if (Array.isArray(g.boxCorners) && g.boxCorners.length === 8 && LineSegments && LineBasicMaterial) {
          const hasHeading = Array.isArray(g.headingLine) && g.headingLine.length === 2;
          const totalEdges = BOX_EDGES.length + (hasHeading ? 1 : 0);
          const linePos = new Float32Array(totalEdges * 2 * 3);
          let ptr = 0;

          for (const [i, j] of BOX_EDGES) {
            const p1 = g.boxCorners[i], p2 = g.boxCorners[j];
            linePos[ptr++] = p1[0]; linePos[ptr++] = p1[1]; linePos[ptr++] = p1[2];
            linePos[ptr++] = p2[0]; linePos[ptr++] = p2[1]; linePos[ptr++] = p2[2];
          }

          if (hasHeading) {
            const p1 = g.headingLine[0], p2 = g.headingLine[1];
            linePos[ptr++] = p1[0]; linePos[ptr++] = p1[1]; linePos[ptr++] = p1[2];
            linePos[ptr++] = p2[0]; linePos[ptr++] = p2[1]; linePos[ptr++] = p2[2];
          }

          const boxGeom = new BufferGeometry();
          boxGeom.setAttribute('position', new BufferAttribute(linePos, 3));
          const boxMat = new LineBasicMaterial({
            color,
            linewidth: 2,
            transparent: true,
            opacity: 0.9,
            depthTest: true,
          });
          const wireframe = new LineSegments(boxGeom, boxMat);
          wireframe.renderOrder = 999;
          ghostGroup.add(wireframe);
        }

        // 2. Dựng chùm điểm laser của vật thể tại frame quá khứ
        if (g.points && g.points.length && Points && PointsMaterial) {
          const ptsArray = g.points instanceof Float32Array ? g.points : new Float32Array(g.points);
          const ptsGeom = new BufferGeometry();
          ptsGeom.setAttribute('position', new BufferAttribute(ptsArray, 3));
          const ptsMat = new PointsMaterial({
            color,
            size: 0.055,
            transparent: true,
            opacity: 0.95,
            depthTest: true,
          });
          const pointsObj = new Points(ptsGeom, ptsMat);
          pointsObj.renderOrder = 999;
          ghostGroup.add(pointsObj);
        }
      }

      scene.add(ghostGroup);
      canvasInstance.render?.();
      return true;
    },

    // Gỡ bỏ bóng ma và giải phóng bộ nhớ đồ họa ngay khi người dùng nhả phím H
    async hideGhostInMainScene() {
      if (!ctx) return false;
      const canvasInstance = ctx.store?.getState()?.annotation?.canvas?.instance;
      if (!canvasInstance || typeof canvasInstance.html !== 'function') return false;

      const doms = canvasInstance.html();
      const scene = doms?.perspective?.scene;
      if (!scene) return false;

      const existing = scene.getObjectByName('cvat_super_pro_ghost_group');
      if (existing) {
        scene.remove(existing);
        existing.traverse((obj) => {
          if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
            else obj.material?.dispose?.();
          }
        });
        canvasInstance.render?.();
      }
      return true;
    },

    // Sắp xếp và đổi thứ tự Track ID trong RAM CVAT (Khôi phục đúng thứ tự ID Prelabel theo Guideline)
    async reassignTrackIDs({ assignments }) {
      if (!ctx) throw new Error('Chưa kết nối được với plugin CVAT');
      const { job } = annotationState();
      if (!job || !job.annotations) throw new Error('Không tìm thấy job annotations trên CVAT');
      if (!Array.isArray(assignments) || !assignments.length) return { ok: true, changed: 0 };

      beginInternalOp();
      try {
        const exported = await job.annotations.export();
        if (!exported || !Array.isArray(exported.tracks) || !exported.tracks.length) {
          throw new Error('Không tìm thấy tracks nào trong CVAT để sắp xếp ID');
        }

        const idMap = new Map();
        for (const item of assignments) {
          idMap.set(Number(item.oldId), Number(item.newId));
        }

        // Gán targetID cho từng track
        const tracksWithTarget = exported.tracks.map((t) => ({
          track: t,
          targetId: idMap.has(Number(t.clientID)) ? idMap.get(Number(t.clientID)) : Number(t.clientID),
        }));

        // Kiểm tra trùng lặp
        const seenTargetIds = new Set();
        for (const item of tracksWithTarget) {
          if (seenTargetIds.has(item.targetId)) {
            throw new Error(`Phát hiện trùng lặp Target ID #${item.targetId}`);
          }
          seenTargetIds.add(item.targetId);
        }

        const maxTargetId = Math.max(...tracksWithTarget.map((x) => x.targetId));
        const finalOrderedTracks = [];
        const trackByTarget = new Map(tracksWithTarget.map((x) => [x.targetId, x.track]));

        for (let id = 1; id <= maxTargetId; id++) {
          if (trackByTarget.has(id)) {
            finalOrderedTracks.push(trackByTarget.get(id));
          } else {
            // Placeholder rỗng: trackFactory của CVAT Core sẽ trả về null khi shapes rỗng
            // giúp clientID counter nhảy qua số này mà không sinh rác
            finalOrderedTracks.push({
              frame: 0,
              label_id: exported.tracks[0].label_id,
              shapes: [],
              attributes: [],
            });
          }
        }

        // Xóa collection trong RAM
        await job.annotations.clear();

        // Reset bộ đếm clientID về 0 để track đầu tiên nhận ID 1
        if (ctx.core?.config) {
          ctx.core.config.globalObjectsCounter = 0;
        }

        // Nạp lại toàn bộ dữ liệu đã sắp xếp đúng thứ tự ID mới
        await job.annotations.import({
          ...exported,
          tracks: finalOrderedTracks,
        });

        // Refresh Redux & Canvas3D
        await methods.refresh();
        emitEvt({ type: 'cvat-annotations-changed', source: 'reassign-ids' });

        return { ok: true, changed: assignments.length };
      } finally {
        endInternalOp();
      }
    },

    // ========== Global Object Pin API ==========
    // Được gọi từ content script (qua bridge.js) khi người dùng bấm Alt+L / P
    setLockedTarget({ clientID, clientId, hardPin }) {
      const cid = clientID ?? clientId;
      lockedCvatClientId = cid != null ? Number(cid) : null;
      isHardPinned = !!hardPin;
      hookCanvasInstance();
      // Kích hoạt ngay xe đang ghim trên CVAT để side views cập nhật
      if (lockedCvatClientId != null && ctx && ctx.actionCreators?.activateObject) {
        beginInternalOp();
        try {
          ctx.dispatch(ctx.actionCreators.activateObject(lockedCvatClientId, null, null));
          const ci = ctx.store?.getState()?.annotation?.canvas?.instance;
          if (ci && typeof ci._origActivate === 'function') {
            ci._origActivate(lockedCvatClientId, null);
          } else if (ci && typeof ci.activate === 'function') {
            ci.activate(lockedCvatClientId, null);
          }
          ci?.render?.();
        } catch {} finally { endInternalOp(); }
      }
      return { success: true, lockedCvatClientId };
    },

    clearLockedTarget() {
      lockedCvatClientId = null;
      isHardPinned = false;
      return { success: true };
    },

    getLockedTarget() {
      return { lockedCvatClientId };
    },

    // Áp dụng bộ lọc native của CVAT cho danh sách clientIDs
    async setAnnotationsFilters({ clientIDs = [], clear = false }) {
      if (!ctx) return false;
      const numIds = Array.isArray(clientIDs) ? clientIDs.map(Number).filter((n) => !Number.isNaN(n) && n > 0) : [];
      let filtersData = [];
      if (!clear && numIds.length > 0) {
        if (numIds.length === 1) {
          filtersData = [{ '==': [{ var: 'objectID' }, numIds[0]] }];
        } else {
          filtersData = [{
            or: numIds.map((id) => ({ '==': [{ var: 'objectID' }, id] })),
          }];
        }
      }

      beginInternalOp();
      try {
        if (ctx.actionCreators?.changeAnnotationsFilters && ctx.actionCreators?.fetchAnnotationsAsync) {
          ctx.dispatch(ctx.actionCreators.changeAnnotationsFilters(filtersData));
          ctx.dispatch(ctx.actionCreators.fetchAnnotationsAsync());
        } else {
          ctx.dispatch({
            type: 'CHANGE_ANNOTATIONS_FILTERS',
            payload: { filters: filtersData },
          });
          await methods.refresh();
        }
        emitEvt({ type: 'cvat-filter-applied', clientIDs: numIds, clear: !filtersData.length });
        return { ok: true, clientIDs: numIds, active: filtersData.length > 0 };
      } finally {
        endInternalOp();
      }
    },

    // Quét chọn các đối tượng lọt vào khung chữ nhật 2D trên canvas
    async selectObjectsByScreenRect({ rect, viewKey = 'perspective', frame = null }) {
      if (!ctx) return { clientIDs: [] };
      const ci = ctx.store?.getState()?.annotation?.canvas?.instance;
      if (!ci) return { clientIDs: [] };

      const sub = getSubViewData(ci, viewKey);
      if (!sub || !sub.camera || !sub.canvasEl) return { clientIDs: [] };

      const camera = sub.camera;
      const canvasEl = sub.canvasEl;
      const canvasRect = canvasEl.getBoundingClientRect();
      if (canvasRect.width <= 0 || canvasRect.height <= 0) return { clientIDs: [] };

      const curFrame = frame !== null && frame !== undefined ? Number(frame) : ctx.store?.getState()?.annotation?.player?.frame?.number;
      const { job } = annotationState();
      const states = await trackStatesAt(job, curFrame);

      const Vector3 = camera.position.constructor;
      const minX = Math.min(rect.startX, rect.endX);
      const maxX = Math.max(rect.startX, rect.endX);
      const minY = Math.min(rect.startY, rect.endY);
      const maxY = Math.max(rect.startY, rect.endY);

      const matched = [];
      for (const s of states) {
        if (!s.points || s.points.length < 9 || s.outside) continue;
        const c = [s.points[0], s.points[1], s.points[2]];
        const r = [s.points[3], s.points[4], s.points[5]];
        const sz = [s.points[6], s.points[7], s.points[8]];

        // Kiểm tra tâm 3D chiếu lên màn hình 2D
        const vCenter = new Vector3(c[0], c[1], c[2]);
        vCenter.project(camera);
        const px = (vCenter.x * 0.5 + 0.5) * canvasRect.width + canvasRect.left;
        const py = (-vCenter.y * 0.5 + 0.5) * canvasRect.height + canvasRect.top;

        let isInside = (px >= minX && px <= maxX && py >= minY && py <= maxY);

        // Nếu tâm chưa nằm trong khung, kiểm tra 8 góc hộp để chọn chính xác hơn
        if (!isInside) {
          const ax = getCuboidAxes(r);
          const hx = sz[0] / 2, hy = sz[1] / 2, hz = sz[2] / 2;
          const signs = [
            [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
            [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
          ];
          for (const [sx, sy, szSign] of signs) {
            const cornerX = c[0] + ax.ex[0] * hx * sx + ax.ey[0] * hy * sy + ax.ez[0] * hz * szSign;
            const cornerY = c[1] + ax.ex[1] * hx * sx + ax.ey[1] * hy * sy + ax.ez[1] * hz * szSign;
            const cornerZ = c[2] + ax.ex[2] * hx * sx + ax.ey[2] * hy * sy + ax.ez[2] * hz * szSign;
            const vCorn = new Vector3(cornerX, cornerY, cornerZ);
            vCorn.project(camera);
            const cpx = (vCorn.x * 0.5 + 0.5) * canvasRect.width + canvasRect.left;
            const cpy = (-vCorn.y * 0.5 + 0.5) * canvasRect.height + canvasRect.top;
            if (cpx >= minX && cpx <= maxX && cpy >= minY && cpy <= maxY) {
              isInside = true;
              break;
            }
          }
        }

        if (isInside) {
          matched.push(s.clientID);
        }
      }
      return { clientIDs: matched, frame: curFrame };
    },

    // Lấy thông tin tất cả cuboid tracks ở frame hiện tại
    async getObjectsAtFrame({ frame = null } = {}) {
      const { job, frame: defaultFrame } = annotationState();
      const curFrame = frame !== null && frame !== undefined ? Number(frame) : defaultFrame;
      const states = await trackStatesAt(job, curFrame);
      return {
        frame: curFrame,
        objects: states.map((s) => ({
          clientID: s.clientID,
          serverID: s.serverID ?? null,
          label: { id: s.label?.id, name: s.label?.name, color: s.label?.color },
          points: Array.from(s.points || []),
          keyframe: s.keyframe,
          outside: s.outside,
          occluded: s.occluded,
        })),
      };
    },

    // Trích xuất đám mây điểm LiDAR từ Three.js Scene trong RAM của CVAT
    async getPointCloudPoints({ boxes = [], margin = 2.5 } = {}) {
      if (!ctx) return { points: [], totalInScene: 0 };
      const ci = ctx.store?.getState()?.annotation?.canvas?.instance;
      if (!ci) return { points: [], totalInScene: 0 };

      const doms = typeof ci.html === 'function' ? ci.html() : null;
      const views = ci.views || ci.view?.views || ci.model?.data?.views || null;
      const scene = doms?.perspective?.scene || views?.perspective?.scene || null;

      let bestArray = null;
      let maxLen = 0;

      if (scene) {
        scene.traverse((obj) => {
          if (obj.isPoints && obj.name !== 'cvat_super_pro_ghost_group') {
            const arr = obj.geometry?.attributes?.position?.array;
            if (arr && arr.length > maxLen) {
              maxLen = arr.length;
              bestArray = arr;
            }
          }
        });
      }

      if (!bestArray && views) {
        for (const vk of ['top', 'side', 'front']) {
          const sc = views[vk]?.scene;
          if (sc) {
            sc.traverse((obj) => {
              if (obj.isPoints && obj.name !== 'cvat_super_pro_ghost_group') {
                const arr = obj.geometry?.attributes?.position?.array;
                if (arr && arr.length > maxLen) {
                  maxLen = arr.length;
                  bestArray = arr;
                }
              }
            });
            if (bestArray) break;
          }
        }
      }

      if (!bestArray || !bestArray.length) {
        return { points: [], totalInScene: 0 };
      }

      const totalInScene = Math.floor(bestArray.length / 3);

      if (Array.isArray(boxes) && boxes.length > 0) {
        const ranges = boxes.map((b) => {
          const c = b.c || [0, 0, 0];
          const s = b.s || [4, 2, 1.8];
          const maxDim = Math.max(s[0], s[1], s[2]) * 0.5 + margin;
          return {
            minX: c[0] - maxDim, maxX: c[0] + maxDim,
            minY: c[1] - maxDim, maxY: c[1] + maxDim,
            minZ: c[2] - maxDim, maxZ: c[2] + maxDim,
          };
        });

        const filtered = [];
        const n = bestArray.length;
        for (let i = 0; i < n; i += 3) {
          const px = bestArray[i], py = bestArray[i + 1], pz = bestArray[i + 2];
          let matched = false;
          for (let bIdx = 0; bIdx < ranges.length; bIdx++) {
            const rng = ranges[bIdx];
            if (px >= rng.minX && px <= rng.maxX && py >= rng.minY && py <= rng.maxY && pz >= rng.minZ && pz <= rng.maxZ) {
              matched = true;
              break;
            }
          }
          if (matched) {
            filtered.push(px, py, pz);
          }
        }
        return { points: filtered, totalInScene };
      }

      return { points: Array.from(bestArray), totalInScene };
    },

    // Hoán đổi thông số 2 Cuboid cùng Frame (sửa Switch ID)
    async swapCuboidParams({ clientIDA, clientIDB, frame = null, scope = 'single' }) {
      if (!ctx) throw new Error('Chưa kết nối plugin CVAT');
      const idA = Number(clientIDA);
      const idB = Number(clientIDB);
      if (!idA || !idB || idA === idB) throw new Error('Cần chọn 2 Object ID khác nhau để hoán đổi');

      const { job, frame: defaultFrame } = annotationState();
      const curFrame = frame !== null && frame !== undefined ? Number(frame) : defaultFrame;

      beginInternalOp();
      try {
        if (scope === 'trajectory') {
          const maxFrame = ctx.store?.getState()?.annotation?.job?.instance?.stopFrame ?? curFrame + 500;
          let swappedCount = 0;
          for (let f = curFrame; f <= maxFrame; f++) {
            const statesAtF = await trackStatesAt(job, f);
            const stA = statesAtF.find((s) => s.clientID === idA);
            const stB = statesAtF.find((s) => s.clientID === idB);
            if (!stA && !stB) continue;

            if (stA && stB) {
              const ptsA = Array.from(stA.points);
              const ptsB = Array.from(stB.points);
              const outA = stA.outside, outB = stB.outside;
              const occA = stA.occluded, occB = stB.occluded;

              stA.points = ptsB;
              stA.outside = outB;
              stA.occluded = occB;
              stA.keyframe = true;

              stB.points = ptsA;
              stB.outside = outA;
              stB.occluded = occA;
              stB.keyframe = true;

              await stA.save();
              await stB.save();
              swappedCount += 1;
            } else if (stA && !stB) {
              stA.outside = true;
              stA.keyframe = true;
              await stA.save();
              swappedCount += 1;
            } else if (!stA && stB) {
              stB.outside = true;
              stB.keyframe = true;
              await stB.save();
              swappedCount += 1;
            }
          }
          await methods.refresh();
          emitEvt({ type: 'cvat-annotations-changed', source: 'swap-cuboid-trajectory', idA, idB, swappedCount });
          return { ok: true, idA, idB, scope, swappedCount };
        } else {
          const states = await trackStatesAt(job, curFrame);
          const stA = states.find((s) => s.clientID === idA);
          const stB = states.find((s) => s.clientID === idB);

          if (!stA || !stB) {
            throw new Error(`Không tìm thấy cả 2 đối tượng #${idA} và #${idB} ở frame ${curFrame}`);
          }

          const ptsA = Array.from(stA.points);
          const ptsB = Array.from(stB.points);

          stA.points = ptsB;
          stA.keyframe = true;

          stB.points = ptsA;
          stB.keyframe = true;

          await stA.save();
          await stB.save();

          await methods.refresh();
          emitEvt({ type: 'cvat-annotations-changed', source: 'swap-cuboid-single', idA, idB, frame: curFrame });
          return { ok: true, idA, idB, frame: curFrame, scope: 'single' };
        }
      } finally {
        endInternalOp();
      }
    },

    // Cập nhật toạ độ hàng loạt trong một transaction
    async updateMultipleObjectPoints({ updates = [], frame = null }) {
      if (!ctx) throw new Error('Chưa kết nối plugin CVAT');
      if (!Array.isArray(updates) || !updates.length) return { ok: true, count: 0 };

      const { job, frame: defaultFrame } = annotationState();
      const curFrame = frame !== null && frame !== undefined ? Number(frame) : defaultFrame;
      const states = await trackStatesAt(job, curFrame);

      beginInternalOp();
      let updatedCount = 0;
      try {
        for (const item of updates) {
          const s = states.find((x) => x.clientID === Number(item.clientID));
          if (!s || !Array.isArray(item.points) || item.points.length < 9) continue;
          const pts = Array.from(item.points);
          while (pts.length < 16) pts.push(0);
          s.points = pts;
          s.keyframe = true;
          await s.save();
          updatedCount += 1;
        }
        await methods.refresh();
        emitEvt({ type: 'cvat-annotations-changed', source: 'batch-update-points', frame: curFrame, updatedCount });
        return { ok: true, updatedCount };
      } finally {
        endInternalOp();
      }
    },

    // Vi chỉnh vị trí (WASD) hoặc xoay góc (Q/E) cho Cuboid đang active theo đúng mặt cắt CVAT (top/side/front)
    async nudgeOrRotateActiveInView({ viewKey, key, shiftKey = false, ctrlKey = false }) {
      if (!ctx) return { ok: false };
      const act = getActiveCuboidSync();
      if (!act || !act.rawState) return { ok: false };

      const k = String(key || '').toLowerCase();
      const pts = Array.from(act.points);
      while (pts.length < 16) pts.push(0);
      const ax = getCuboidAxes([pts[3], pts[4], pts[5]]);

      if (['w', 'a', 's', 'd'].includes(k)) {
        const step = shiftKey ? 0.05 : (ctrlKey ? 0.002 : 0.02);
        const ci = ctx?.store?.getState?.()?.annotation?.canvas?.instance;
        const sub = getSubViewData(ci, viewKey);
        let dir = null;

        if (sub?.camera && sub?.canvasEl) {
          const rect = sub.canvasEl.getBoundingClientRect();
          const Vector3 = sub.camera.position.constructor;
          const projectPt = (p) => {
            const v = new Vector3(p[0], p[1], p[2]);
            v.project(sub.camera);
            return [(v.x * 0.5 + 0.5) * rect.width, (-v.y * 0.5 + 0.5) * rect.height];
          };
          const s0 = projectPt([pts[0], pts[1], pts[2]]);
          const candidates = [ax.ex, ax.ey, ax.ez].map((axisVec) => {
            const s1 = projectPt([pts[0] + axisVec[0], pts[1] + axisVec[1], pts[2] + axisVec[2]]);
            const dx = s1[0] - s0[0];
            const dy = s1[1] - s0[1];
            return { axisVec, dx, dy, len: Math.hypot(dx, dy) };
          });
          // Chọn trục có hình chiếu rõ nhất theo hướng màn hình (trái/phải = dx, lên/xuống = -dy)
          if (k === 'd' || k === 'a') {
            candidates.sort((u, v) => Math.abs(v.dx) - Math.abs(u.dx));
            const best = candidates[0];
            if (best.len > 1e-3) {
              const sgn = (best.dx >= 0 ? 1 : -1) * (k === 'd' ? 1 : -1);
              dir = [best.axisVec[0] * sgn, best.axisVec[1] * sgn, best.axisVec[2] * sgn];
            }
          } else {
            candidates.sort((u, v) => Math.abs(v.dy) - Math.abs(u.dy));
            const best = candidates[0];
            if (best.len > 1e-3) {
              // Trên màn hình, y nhỏ hơn là đi LÊN (W), y lớn hơn là đi XUỐNG (S)
              const sgn = (best.dy <= 0 ? 1 : -1) * (k === 'w' ? 1 : -1);
              dir = [best.axisVec[0] * sgn, best.axisVec[1] * sgn, best.axisVec[2] * sgn];
            }
          }
        }

        if (!dir) {
          const fallbackMap = {
            top: { w: ax.ey, s: [-ax.ey[0], -ax.ey[1], -ax.ey[2]], d: ax.ex, a: [-ax.ex[0], -ax.ex[1], -ax.ex[2]] },
            side: { w: ax.ez, s: [-ax.ez[0], -ax.ez[1], -ax.ez[2]], d: ax.ex, a: [-ax.ex[0], -ax.ex[1], -ax.ex[2]] },
            front: { w: ax.ez, s: [-ax.ez[0], -ax.ez[1], -ax.ez[2]], d: ax.ey, a: [-ax.ey[0], -ax.ey[1], -ax.ey[2]] },
          };
          dir = fallbackMap[viewKey]?.[k] || [0, 0, 0];
        }

        pts[0] += dir[0] * step;
        pts[1] += dir[1] * step;
        pts[2] += dir[2] * step;
      } else if (k === 'q' || k === 'e') {
        const dDeg = (k === 'e' ? 1 : -1) * (shiftKey ? 2.0 : 1.0);
        const rotAxis = viewKey === 'top' ? 2 : (viewKey === 'side' ? 1 : 0);
        const rotSign = viewKey === 'side' ? 1 : -1;
        const angle = (dDeg * Math.PI) / 180 * rotSign;

        const keys = ['ex', 'ey', 'ez'];
        const j = keys[(rotAxis + 1) % 3];
        const kAx = keys[(rotAxis + 2) % 3];
        const ca = Math.cos(angle), sa = Math.sin(angle);
        const ej = ax[j], ek = ax[kAx];
        const outAx = { ...ax };
        outAx[j] = [0, 1, 2].map((i) => ca * ej[i] + sa * ek[i]);
        outAx[kAx] = [0, 1, 2].map((i) => -sa * ej[i] + ca * ek[i]);

        const m11 = outAx.ex[0], m12 = outAx.ey[0], m13 = outAx.ez[0];
        const m22 = outAx.ey[1], m23 = outAx.ez[1];
        const m32 = outAx.ey[2], m33 = outAx.ez[2];
        const y = Math.asin(Math.min(1, Math.max(-1, m13)));
        let rx, rz;
        if (Math.abs(m13) < 0.9999999) {
          rx = Math.atan2(-m23, m33);
          rz = Math.atan2(-m12, m11);
        } else {
          rx = Math.atan2(m32, m22);
          rz = 0;
        }
        pts[3] = rx; pts[4] = y; pts[5] = rz;
      } else {
        return { ok: false };
      }

      beginInternalOp();
      try {
        act.rawState.points = pts;
        act.rawState.keyframe = true;

        // Cập nhật mesh Three.js tức thời để phản hồi 60fps
        const ci = ctx?.store?.getState?.()?.annotation?.canvas?.instance;
        const viewObj = ci?.view || ci;
        const cuboid = viewObj?.selectedCuboid || viewObj?.drawnObjects?.[+act.clientID]?.cuboid;
        if (cuboid) {
          cuboid.setPosition?.(pts[0], pts[1], pts[2]);
          cuboid.setRotation?.(pts[3], pts[4], pts[5]);
        }
        if (viewObj?.views) {
          ['perspective', 'top', 'side', 'front'].forEach((vk) => {
            const vData = viewObj.views[vk];
            if (vData?.renderer && vData?.scene && vData?.camera) {
              vData.renderer.render(vData.scene, vData.camera);
            }
          });
        }
        try { viewObj?.updateResizeHelperPos?.(); } catch {}
        try { viewObj?.updateRotationHelperPos?.(); } catch {}

        await act.rawState.save();
        await methods.refresh();
        emitEvt({ type: 'cvat-annotations-changed', source: 'native-view-key', clientID: act.clientID, viewKey });
        return { ok: true, clientID: act.clientID, viewKey };
      } finally {
        endInternalOp();
      }
    },
  };

  // =========================================================================
  // TÍNH NĂNG NÂNG CẤP CVAT 3D GỐC: ĐIỂM KÉO CẠNH HÌNH VUÔNG (SQUARE EDGE HANDLES)
  // CHO CẢ 3 GÓC NHÌN PROJECTION GỐC (TOP VIEW, SIDE VIEW, FRONT VIEW)
  // =========================================================================

  function getCuboidAxes(r) {
    const a = Math.cos(r[0]), b = Math.sin(r[0]);
    const c = Math.cos(r[1]), d = Math.sin(r[1]);
    const e = Math.cos(r[2]), f = Math.sin(r[2]);
    const ae = a * e, af = a * f, be = b * e, bf = b * f;
    return {
      ex: [c * e, af + be * d, bf - ae * d],
      ey: [-c * f, ae - bf * d, be + af * d],
      ez: [d, -b * c, a * c],
    };
  }

  function getActiveCuboidSync() {
    const st = ctx?.store?.getState?.()?.annotation;
    if (!st) return null;
    const activeId = st.annotations?.activatedStateID ?? st.canvas?.activeElement?.clientID ?? null;
    if (activeId === null || activeId === undefined) return null;
    const states = Array.isArray(st.annotations?.states) ? st.annotations.states : [];
    const s = states.find((x) => x.clientID === Number(activeId));
    if (!s || !s.points || s.points.length < 9) return null;
    return {
      clientID: Number(activeId),
      frame: st.player?.frame?.number ?? 0,
      points: Array.from(s.points),
      rawState: s,
    };
  }

  const VIEW_HANDLES_CONFIG = {
    top: [
      { type: 'front', axis: 'ex', sign: 1, dimIdx: 6, title: 'Kéo mép trước (Chiều dài L)' },
      { type: 'back', axis: 'ex', sign: -1, dimIdx: 6, title: 'Kéo mép sau (Chiều dài L)' },
      { type: 'left', axis: 'ey', sign: 1, dimIdx: 7, title: 'Kéo mép trái (Chiều rộng W)' },
      { type: 'right', axis: 'ey', sign: -1, dimIdx: 7, title: 'Kéo mép phải (Chiều rộng W)' },
    ],
    side: [
      { type: 'front', axis: 'ex', sign: 1, dimIdx: 6, title: 'Kéo mép trước (Chiều dài L)' },
      { type: 'back', axis: 'ex', sign: -1, dimIdx: 6, title: 'Kéo mép sau (Chiều dài L)' },
      { type: 'top', axis: 'ez', sign: 1, dimIdx: 8, title: 'Kéo nóc xe (Chiều cao H)' },
      { type: 'bottom', axis: 'ez', sign: -1, dimIdx: 8, title: 'Kéo gầm xe (Chiều cao H)' },
    ],
    front: [
      { type: 'left', axis: 'ey', sign: 1, dimIdx: 7, title: 'Kéo sườn trái (Chiều rộng W)' },
      { type: 'right', axis: 'ey', sign: -1, dimIdx: 7, title: 'Kéo sườn phải (Chiều rộng W)' },
      { type: 'top', axis: 'ez', sign: 1, dimIdx: 8, title: 'Kéo nóc xe (Chiều cao H)' },
      { type: 'bottom', axis: 'ez', sign: -1, dimIdx: 8, title: 'Kéo gầm xe (Chiều cao H)' },
    ],
  };

  function setupNativeEdgeResizeHandles() {
    if (nativeHandlesInitialized) return;
    nativeHandlesInitialized = true;

    // Tiêm style cho tay nắm kéo cạnh
    if (!document.getElementById('pd-native-edge-handles-style')) {
      const st = document.createElement('style');
      st.id = 'pd-native-edge-handles-style';
      st.textContent = `
        .pd-edge-handles-overlay {
          position: absolute;
          top: 0; left: 0; width: 100%; height: 100%;
          pointer-events: none;
          z-index: 50;
          overflow: hidden;
          box-sizing: border-box;
          transition: box-shadow 0.12s ease;
        }
        .pd-edge-handles-overlay.pd-cvat-view-hovered {
          box-shadow: inset 0 0 0 2px #177ddc;
        }
        .pd-native-edge-handle {
          position: absolute;
          width: 14px;
          height: 14px;
          background: transparent;
          border: 1.5px solid transparent;
          border-radius: 2px;
          pointer-events: auto;
          cursor: pointer;
          transform: translate(-50%, -50%);
          box-sizing: border-box;
          transition: background-color 0.08s, border-color 0.08s;
        }
        .pd-native-edge-handle:hover {
          background: rgba(23, 125, 220, 0.28) !important;
          border-color: #40a9ff !important;
        }
        .pd-native-edge-handle.pd-dragging {
          background: rgba(82, 196, 26, 0.35) !important;
          border-color: #52c41a !important;
        }
        .pd-native-edge-tooltip {
          position: absolute;
          background: rgba(0, 0, 0, 0.82);
          color: #fff;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", monospace;
          font-size: 11px;
          font-weight: 500;
          padding: 2px 6px;
          border-radius: 3px;
          border: 1px solid #177ddc;
          pointer-events: none;
          white-space: nowrap;
          transform: translate(-50%, -130%);
          z-index: 100;
          box-shadow: 0 2px 6px rgba(0,0,0,0.5);
        }
      `;
      document.head.appendChild(st);
    }

    const overlayMap = new Map();
    let isDragging = false;
    let dragInfo = null;
    let groundGuideEnabled = true;

    function getSubViewData(ci, viewKey) {
      const doms = typeof ci?.html === 'function' ? ci.html() : null;
      let canvasEl = doms?.[viewKey];
      if (!canvasEl) {
        canvasEl = document.querySelector(`.cvat-canvas3d-${viewKey}view canvas`);
      }
      if (!canvasEl) return null;
      const views = ci.views || ci.view?.views || ci.model?.data?.views || null;
      const viewObj = views?.[viewKey];
      const camera = viewObj?.camera || canvasEl._camera || null;
      return { canvasEl, camera, viewObj };
    }

    function ensureOverlay(viewKey, canvasEl) {
      let entry = overlayMap.get(viewKey);
      const parent = canvasEl.parentElement;
      if (!parent) return null;
      if (getComputedStyle(parent).position === 'static') {
        parent.style.position = 'relative';
      }

      if (entry && entry.container.parentElement === parent) {
        return entry;
      }

      const container = document.createElement('div');
      container.className = `pd-edge-handles-overlay pd-overlay-${viewKey}`;
      parent.appendChild(container);

      const neighborCanvas = document.createElement('canvas');
      neighborCanvas.className = 'pd-neighbor-canvas';
      neighborCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:40;';
      container.appendChild(neighborCanvas);

      if (!parent.dataset.pdHoverBound) {
        parent.dataset.pdHoverBound = '1';
        parent.addEventListener('pointerenter', () => container.classList.add('pd-cvat-view-hovered'));
        parent.addEventListener('pointerleave', () => container.classList.remove('pd-cvat-view-hovered'));
      }

      const handles = new Map();
      const cfgList = VIEW_HANDLES_CONFIG[viewKey] || [];
      for (const cfg of cfgList) {
        const hEl = document.createElement('div');
        hEl.className = `pd-native-edge-handle pd-handle-${cfg.type}`;
        hEl.title = cfg.title;
        container.appendChild(hEl);
        handles.set(cfg.type, hEl);

        hEl.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          e.preventDefault();
          const act = getActiveCuboidSync();
          if (!act) return;

          const ci = ctx?.store?.getState?.()?.annotation?.canvas?.instance;
          const sub = getSubViewData(ci, viewKey);
          if (!sub || !sub.camera) return;

          isDragging = true;
          hEl.classList.add('pd-dragging');
          try { hEl.setPointerCapture(e.pointerId); } catch {}

          dragInfo = {
            pointerId: e.pointerId,
            viewKey,
            handleCfg: cfg,
            handleEl: hEl,
            startX: e.clientX,
            startY: e.clientY,
            initialPoints: Array.from(act.points),
            rawState: act.rawState,
            camera: sub.camera,
            canvasEl: sub.canvasEl,
            clientID: act.clientID,
          };
        });

        hEl.addEventListener('pointermove', (e) => {
          if (!isDragging || !dragInfo || dragInfo.handleEl !== hEl) return;
          e.stopPropagation();
          e.preventDefault();

          const { camera, canvasEl, initialPoints, handleCfg, startX, startY, rawState } = dragInfo;
          const c = [initialPoints[0], initialPoints[1], initialPoints[2]];
          const r = [initialPoints[3], initialPoints[4], initialPoints[5]];
          const ax = getCuboidAxes(r);

          const norm = ax[handleCfg.axis];
          const sign = handleCfg.sign;
          const dirVec = [norm[0] * sign, norm[1] * sign, norm[2] * sign];

          const Vector3 = camera.position.constructor;
          const v0 = new Vector3(c[0], c[1], c[2]);
          const v1 = new Vector3(c[0] + dirVec[0], c[1] + dirVec[1], c[2] + dirVec[2]);
          v0.project(camera);
          v1.project(camera);

          const rect = canvasEl.getBoundingClientRect();
          const s0 = { x: (v0.x * 0.5 + 0.5) * rect.width, y: (-v0.y * 0.5 + 0.5) * rect.height };
          const s1 = { x: (v1.x * 0.5 + 0.5) * rect.width, y: (-v1.y * 0.5 + 0.5) * rect.height };

          const dx = s1.x - s0.x;
          const dy = s1.y - s0.y;
          const pxPerMeter = Math.hypot(dx, dy);
          if (pxPerMeter < 1e-3) return;

          const uX = dx / pxPerMeter;
          const uY = dy / pxPerMeter;

          const mouseDx = e.clientX - startX;
          const mouseDy = e.clientY - startY;
          const projPx = mouseDx * uX + mouseDy * uY;
          const deltaM = projPx / pxPerMeter;

          const dimIdx = handleCfg.dimIdx;
          const curDim = initialPoints[dimIdx];
          const newDim = Math.max(0.1, curDim + deltaM);
          const actualDelta = newDim - curDim;

          const shift = (actualDelta / 2) * sign;
          const newC = [
            c[0] + norm[0] * shift,
            c[1] + norm[1] * shift,
            c[2] + norm[2] * shift,
          ];

          const newPts = Array.from(initialPoints);
          newPts[0] = newC[0]; newPts[1] = newC[1]; newPts[2] = newC[2];
          newPts[dimIdx] = newDim;

          rawState.points = newPts;
          dragInfo.currentPoints = newPts;

          const dimName = dimIdx === 6 ? 'L' : (dimIdx === 7 ? 'W' : 'H');
          entry.tooltip.style.display = 'block';
          entry.tooltip.style.left = `${e.clientX - rect.left}px`;
          entry.tooltip.style.top = `${e.clientY - rect.top - 12}px`;
          entry.tooltip.textContent = `${dimName}: ${newDim.toFixed(2)}m (${actualDelta >= 0 ? '+' : ''}${actualDelta.toFixed(2)}m)`;

          // Cập nhật Three.js Mesh trực tiếp theo thời gian thực (Real-time 60fps) cho cả 4 góc nhìn
          const ci = ctx?.store?.getState?.()?.annotation?.canvas?.instance;
          const viewObj = ci?.view || ci;
          const cuboid = viewObj?.selectedCuboid || viewObj?.drawnObjects?.[+clientID]?.cuboid;
          if (cuboid) {
            cuboid.setPosition(newC[0], newC[1], newC[2]);
            cuboid.setScale(newPts[6], newPts[7], newPts[8]);
          }
          if (viewObj?.views) {
            ['perspective', 'top', 'side', 'front'].forEach((vk) => {
              const vData = viewObj.views[vk];
              if (vData?.renderer && vData?.scene && vData?.camera) {
                vData.renderer.render(vData.scene, vData.camera);
              }
            });
          }
          try { viewObj?.adjustPerspectiveCameras?.(); } catch {}
          try { viewObj?.updateResizeHelperPos?.(); } catch {}
          try { viewObj?.updateRotationHelperPos?.(); } catch {}
          try { (viewObj?.render || ci?.render)?.call(viewObj || ci); } catch {}
        });

        const onPointerEnd = async (e) => {
          if (!isDragging || !dragInfo || dragInfo.handleEl !== hEl) return;
          e.stopPropagation();
          e.preventDefault();
          isDragging = false;
          hEl.classList.remove('pd-dragging');
          try { hEl.releasePointerCapture(e.pointerId); } catch {}
          entry.tooltip.style.display = 'none';

          const { rawState, currentPoints, clientID } = dragInfo;
          dragInfo = null;

          if (currentPoints) {
            beginInternalOp();
            try {
              rawState.points = currentPoints;
              await rawState.save();
              await methods.refresh();
              emitEvt({ type: 'cvat-annotations-changed', source: 'native-edge-resize', clientID });
            } catch (err) {
              console.warn('[CVAT Super Pro] Lỗi lưu kích thước cạnh:', err);
            } finally {
              endInternalOp();
            }
          }
        };

        hEl.addEventListener('pointerup', onPointerEnd);
        hEl.addEventListener('pointercancel', onPointerEnd);
      }

      const tooltip = document.createElement('div');
      tooltip.className = 'pd-native-edge-tooltip';
      tooltip.style.display = 'none';
      container.appendChild(tooltip);

      let groundSvg = null;
      let groundLine = null;
      let toggleBtn = null;
      if (viewKey === 'side' || viewKey === 'front') {
        groundSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        groundSvg.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; z-index: 10;';
        groundLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        groundLine.setAttribute('stroke', '#13c2c2');
        groundLine.setAttribute('stroke-width', '1.5');
        groundLine.setAttribute('stroke-dasharray', '5 4');
        groundLine.setAttribute('opacity', '0.85');
        groundSvg.appendChild(groundLine);
        container.appendChild(groundSvg);

        toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'pd-ground-guide-btn';
        toggleBtn.title = 'Bật / Tắt tia mặt sàn (Chuẩn cao độ mặt đất)';
        toggleBtn.textContent = 'Tia mặt sàn';
        toggleBtn.style.cssText = `
          position: absolute;
          top: 8px;
          right: 8px;
          background: ${groundGuideEnabled ? '#1890ff' : 'rgba(255, 255, 255, 0.85)'};
          border: 1px solid ${groundGuideEnabled ? '#1890ff' : '#d9d9d9'};
          border-radius: 3px;
          color: ${groundGuideEnabled ? '#ffffff' : '#595959'};
          font-size: 11px;
          font-weight: 500;
          padding: 2px 8px;
          cursor: pointer;
          pointer-events: auto;
          line-height: 18px;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
          transition: all 0.15s ease;
          font-family: inherit;
          z-index: 100;
        `;
        toggleBtn.onclick = (e) => {
          e.stopPropagation();
          e.preventDefault();
          groundGuideEnabled = !groundGuideEnabled;
          document.querySelectorAll('.pd-ground-guide-btn').forEach((b) => {
            b.style.color = groundGuideEnabled ? '#ffffff' : '#595959';
            b.style.borderColor = groundGuideEnabled ? '#1890ff' : '#d9d9d9';
            b.style.background = groundGuideEnabled ? '#1890ff' : 'rgba(255, 255, 255, 0.85)';
          });
        };
        container.appendChild(toggleBtn);
      }

      entry = { container, handles, tooltip, groundSvg, groundLine, toggleBtn, neighborCanvas, neighborSig: '' };
      overlayMap.set(viewKey, entry);
      return entry;
    }

    function updateHandlesPosition() {
      requestAnimationFrame(updateHandlesPosition);

      const ci = ctx?.store?.getState?.()?.annotation?.canvas?.instance;
      if (!ci) {
        overlayMap.forEach((entry) => { entry.container.style.display = 'none'; });
        return;
      }

      const act = getActiveCuboidSync();
      if (!act) {
        overlayMap.forEach((entry) => { entry.container.style.display = 'none'; });
        return;
      }

      // Ưu tiên 1: Tọa độ khi đang kéo tay nắm PointDriven
      // Ưu tiên 2: Tọa độ thời gian thực (60fps) từ Three.js Mesh khi đang kéo nút chéo native của CVAT
      // Ưu tiên 3: Tọa độ từ Redux store
      let pts = (isDragging && dragInfo?.currentPoints) ? dragInfo.currentPoints : null;
      if (!pts) {
        try {
          const viewObj = ci?.view || ci;
          const cuboid = viewObj?.selectedCuboid || viewObj?.drawnObjects?.[+act.clientID]?.cuboid;
          const mesh = cuboid?.perspective || (cuboid?.position ? cuboid : null);
          if (mesh && mesh.position && mesh.scale) {
            const rot = mesh.rotation || { x: act.points[3], y: act.points[4], z: act.points[5] };
            pts = [
              mesh.position.x, mesh.position.y, mesh.position.z,
              rot.x ?? act.points[3], rot.y ?? act.points[4], rot.z ?? act.points[5],
              mesh.scale.x, mesh.scale.y, mesh.scale.z,
            ];
          } else if (Array.isArray(cuboid?.points) && cuboid.points.length >= 9) {
            pts = cuboid.points;
          }
        } catch {}
      }
      if (!pts) pts = act.points;
      const c = [pts[0], pts[1], pts[2]];
      const r = [pts[3], pts[4], pts[5]];
      const s = [pts[6], pts[7], pts[8]];
      const halfL = s[0] / 2;
      const halfW = s[1] / 2;
      const halfH = s[2] / 2;
      const ax = getCuboidAxes(r);

      const midpoints = {
        front: [c[0] + ax.ex[0] * halfL, c[1] + ax.ex[1] * halfL, c[2] + ax.ex[2] * halfL],
        back:  [c[0] - ax.ex[0] * halfL, c[1] - ax.ex[1] * halfL, c[2] - ax.ex[2] * halfL],
        left:  [c[0] + ax.ey[0] * halfW, c[1] + ax.ey[1] * halfW, c[2] + ax.ey[2] * halfW],
        right: [c[0] - ax.ey[0] * halfW, c[1] - ax.ey[1] * halfW, c[2] - ax.ey[2] * halfW],
        top:   [c[0] + ax.ez[0] * halfH, c[1] + ax.ez[1] * halfH, c[2] + ax.ez[2] * halfH],
        bottom:[c[0] - ax.ez[0] * halfH, c[1] - ax.ez[1] * halfH, c[2] - ax.ez[2] * halfH],
      };

      for (const viewKey of ['top', 'side', 'front']) {
        const sub = getSubViewData(ci, viewKey);
        if (!sub || !sub.camera || !sub.canvasEl) {
          const entry = overlayMap.get(viewKey);
          if (entry) entry.container.style.display = 'none';
          continue;
        }

        const entry = ensureOverlay(viewKey, sub.canvasEl);
        if (!entry) continue;

        entry.container.style.display = 'block';
        const camera = sub.camera;
        const canvasEl = sub.canvasEl;
        const rect = canvasEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          entry.container.style.display = 'none';
          continue;
        }

        const Vector3 = camera.position.constructor;
        const cfgList = VIEW_HANDLES_CONFIG[viewKey] || [];

        for (const cfg of cfgList) {
          const hEl = entry.handles.get(cfg.type);
          if (!hEl) continue;

          const p3d = midpoints[cfg.type];
          if (!p3d) { hEl.style.display = 'none'; continue; }

          const v = new Vector3(p3d[0], p3d[1], p3d[2]);
          v.project(camera);

          const px = (v.x * 0.5 + 0.5) * rect.width;
          const py = (-v.y * 0.5 + 0.5) * rect.height;

          if (px < -20 || px > rect.width + 20 || py < -20 || py > rect.height + 20) {
            hEl.style.display = 'none';
            continue;
          }

          hEl.style.display = 'block';
          hEl.style.left = `${px}px`;
          hEl.style.top = `${py}px`;

          const norm = ax[cfg.axis];
          const vNorm = new Vector3(p3d[0] + norm[0] * cfg.sign, p3d[1] + norm[1] * cfg.sign, p3d[2] + norm[2] * cfg.sign);
          vNorm.project(camera);
          const npx = (vNorm.x * 0.5 + 0.5) * rect.width;
          const npy = (-vNorm.y * 0.5 + 0.5) * rect.height;
          const adx = Math.abs(npx - px);
          const ady = Math.abs(npy - py);
          hEl.style.cursor = adx > ady * 1.5 ? 'ew-resize' : (ady > adx * 1.5 ? 'ns-resize' : 'nwse-resize');
        }

        if (entry.groundSvg && entry.groundLine) {
          if (!groundGuideEnabled) {
            entry.groundSvg.style.display = 'none';
          } else {
            entry.groundSvg.style.display = 'block';
            const bp = midpoints.bottom;
            if (bp) {
              const dir = viewKey === 'side' ? ax.ex : ax.ey;
              const p0 = [bp[0] - dir[0] * 12, bp[1] - dir[1] * 12, bp[2] - dir[2] * 12];
              const p1 = [bp[0] + dir[0] * 12, bp[1] + dir[1] * 12, bp[2] + dir[2] * 12];
              const v0 = new Vector3(p0[0], p0[1], p0[2]);
              const v1 = new Vector3(p1[0], p1[1], p1[2]);
              v0.project(camera);
              v1.project(camera);
              const x0 = (v0.x * 0.5 + 0.5) * rect.width;
              const y0 = (-v0.y * 0.5 + 0.5) * rect.height;
              const x1 = (v1.x * 0.5 + 0.5) * rect.width;
              const y1 = (-v1.y * 0.5 + 0.5) * rect.height;
              entry.groundLine.setAttribute('x1', String(x0));
              entry.groundLine.setAttribute('y1', String(y0));
              entry.groundLine.setAttribute('x2', String(x1));
              entry.groundLine.setAttribute('y2', String(y1));
            }
          }
        }
      }
    }

    requestAnimationFrame(updateHandlesPosition);
  }

  function renderNeighborOverlays() {
    if (!ctx?.store) {
      requestAnimationFrame(renderNeighborOverlays);
      return;
    }
    const st = ctx.store.getState?.();
    const annotations = st?.annotations || {};
    const states = Array.isArray(annotations.states) ? annotations.states : [];
    const frame = st?.annotation?.player?.frame ?? st?.annotation?.canvas?.frame ?? null;
    const activeId = annotations.activatedStateID ?? st?.canvas?.activeElement?.clientID ?? null;
    const ci = st?.annotation?.canvas?.instance;
    for (const viewKey of ['top', 'side', 'front']) {
      const entry = overlayMap.get(viewKey);
      if (!entry?.neighborCanvas) continue;
      const sub = getSubViewData(ci, viewKey);
      if (!sub?.camera) continue;
      const rect = sub.canvasEl.getBoundingRect?.() || sub.canvasEl.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const tw = Math.max(1, Math.round(rect.width * dpr));
      const th = Math.max(1, Math.round(rect.height * dpr));
      if (entry.neighborCanvas.width !== tw || entry.neighborCanvas.height !== th) {
        entry.neighborCanvas.width = tw;
        entry.neighborCanvas.height = th;
        entry.neighborSig = '';
      }
      const matrix = sub.camera.matrixWorldInverse?.elements?.join(',') || sub.camera.matrixWorld?.elements?.join(',') || '';
      let sig = `${frame}|${activeId}|${states.length}|${tw}|${th}|${matrix}`;
      for (const s of states) sig += `|${s.clientID}:${Array.isArray(s.points) ? s.points.slice(0, 9).join(',') : ''}`;
      if (sig === entry.neighborSig) continue;
      entry.neighborSig = sig;
      const ctx2d = entry.neighborCanvas.getContext('2d');
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx2d.clearRect(0, 0, rect.width, rect.height);
      const G = globalThis.CVATSuperPro?.geom;
      if (!G?.boxCorners || !window.THREE?.Vector3) continue;
      ctx2d.save();
      ctx2d.strokeStyle = '#8c8c8c';
      ctx2d.globalAlpha = 0.45;
      ctx2d.lineWidth = 1;
      ctx2d.setLineDash([]);
      for (const s of states) {
        if (s.clientID === activeId || s.outside || !Array.isArray(s.points) || s.points.length < 9) continue;
        const box = G.pointsToBox(s.points);
        const corners = G.boxCorners(box).map((p) => {
          const v = new window.THREE.Vector3(p[0], p[1], p[2]);
          v.project(sub.camera);
          return [(v.x * 0.5 + 0.5) * rect.width, (-v.y * 0.5 + 0.5) * rect.height];
        });
        ctx2d.beginPath();
        for (const [i, j] of G.BOX_EDGES) {
          ctx2d.moveTo(corners[i][0], corners[i][1]);
          ctx2d.lineTo(corners[j][0], corners[j][1]);
        }
        ctx2d.stroke();
      }
      ctx2d.restore();
    }
    requestAnimationFrame(renderNeighborOverlays);
  }

  requestAnimationFrame(renderNeighborOverlays);

  document.addEventListener(REQ, async (e) => {
    let msg;
    try { msg = JSON.parse(e.detail); } catch { return; }
    if (!msg || !methods[msg.method]) return;
    let reply;
    try {
      reply = { id: msg.id, ok: true, result: await methods[msg.method](msg.args || {}) };
    } catch (err) {
      reply = { id: msg.id, ok: false, error: String((err && err.message) || err) };
    }
    document.dispatchEvent(new CustomEvent(RES, { detail: JSON.stringify(reply) }));
  });
})();
