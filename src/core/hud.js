// hud.js - Thanh công cụ nổi mini (Floating Mini-HUD) trên màn hình 3D của CVAT
// Tác giả: taquanglocit-tech

(() => {
  const SP = (globalThis.CVATSuperPro ||= {});
  const { h } = SP.ui;

  let hudEl = null;
  let currentActiveId = null;
  let isLockedSize = false;
  let isDraggingHud = false;
  let isHoldingGhostBtn = false;
  let activeMenuEl = null;
  let lastHudSig = '';

  function loadHudPosition() {
    try {
      const saved = JSON.parse(localStorage.getItem('cvat_super_pro_hud_pos'));
      if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
        return {
          left: Math.max(10, Math.min(window.innerWidth - 320, saved.left)),
          top: Math.max(10, Math.min(window.innerHeight - 60, saved.top)),
        };
      }
    } catch {}
    return null;
  }

  function saveHudPosition(left, top) {
    try {
      localStorage.setItem('cvat_super_pro_hud_pos', JSON.stringify({ left, top }));
    } catch {}
  }

  function ensureHud() {
    if (hudEl) return hudEl;

    const savedPos = loadHudPosition();

    hudEl = h('div', {
      class: 'cvat-super-pro-hud',
      style: {
        position: 'fixed',
        top: savedPos ? `${savedPos.top}px` : '108px',
        left: savedPos ? `${savedPos.left}px` : '50%',
        transform: savedPos ? 'none' : 'translateX(-50%)',
        zIndex: '2147483005',
        background: 'rgba(30, 30, 30, 0.95)',
        backdropFilter: 'blur(8px)',
        border: '1px solid #434343',
        borderRadius: '4px',
        padding: '3px 8px',
        display: 'none',
        alignItems: 'center',
        gap: '6px',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.45)',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        fontSize: '12px',
        color: '#d9d9d9',
        userSelect: 'none',
        transition: 'opacity 0.15s',
      }
    });

    // Kéo thả thanh HUD (Draggable)
    let startX = 0, startY = 0, initialLeft = 0, initialTop = 0;
    hudEl.addEventListener('mousedown', (e) => {
      // Bỏ qua nếu click vào nút bấm
      if (e.target.closest('button')) return;
      isDraggingHud = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = hudEl.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      hudEl.style.transform = 'none';
      hudEl.style.cursor = 'grabbing';
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDraggingHud) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const newLeft = Math.max(8, Math.min(window.innerWidth - hudEl.offsetWidth - 8, initialLeft + dx));
      const newTop = Math.max(8, Math.min(window.innerHeight - hudEl.offsetHeight - 8, initialTop + dy));
      hudEl.style.left = `${newLeft}px`;
      hudEl.style.top = `${newTop}px`;
    });

    window.addEventListener('mouseup', () => {
      if (isDraggingHud) {
        isDraggingHud = false;
        hudEl.style.cursor = 'default';
        const rect = hudEl.getBoundingClientRect();
        saveHudPosition(rect.left, rect.top);
      }
    });

    document.body.append(hudEl);
    return hudEl;
  }

  function btn(iconNode, text, kbdText, title, onClick) {
    const b = h('button', {
      style: {
        background: '#1f1f1f',
        border: '1px solid #434343',
        borderRadius: '3px',
        padding: text ? '2px 8px' : '2px 6px',
        color: '#d9d9d9',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        font: 'inherit',
        fontSize: '12px',
        fontWeight: '400',
        transition: 'all 0.15s cubic-bezier(0.645, 0.045, 0.355, 1)',
      },
      title,
      onclick: async (e) => {
        e.stopPropagation();
        await onClick(e);
      }
    },
      iconNode,
      text ? h('span', {}, text) : null,
      kbdText ? h('span', {
        style: {
          background: '#262626',
          border: '1px solid #434343',
          borderRadius: '2px',
          padding: '0 4px',
          fontSize: '9px',
          lineHeight: '13px',
          color: '#8c8c8c',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace',
          fontWeight: '500',
          display: 'inline-block',
          boxShadow: '0 1px 0 rgba(0,0,0,0.25)',
          verticalAlign: 'middle',
          marginLeft: '2px',
          userSelect: 'none',
        }
      }, kbdText) : null
    );
    b.onmouseenter = () => { b.style.borderColor = '#177ddc'; b.style.color = '#177ddc'; b.style.background = '#262626'; };
    b.onmouseleave = () => { b.style.borderColor = '#434343'; b.style.color = '#d9d9d9'; b.style.background = '#1f1f1f'; };
    return b;
  }

  function showQuickProfileMenu(targetEl, activeId, frame, profiles, curProf) {
    if (activeMenuEl) { activeMenuEl.remove(); activeMenuEl = null; }
    const rect = targetEl.getBoundingClientRect();
    const pos = SP.ui.getFloatingPosition(rect, 175, 240, { gap: 6, margin: 8 });
    const menu = h('div', {
      style: {
        position: 'fixed',
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `${pos.maxHeight}px`,
        overflowY: 'auto',
        boxSizing: 'border-box',
        overscrollBehavior: 'contain',
        zIndex: '2147483030',
        background: '#1f1f1f',
        border: '1px solid #434343',
        borderRadius: '4px',
        padding: '4px',
        boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        minWidth: '160px',
        fontFamily: 'inherit',
        fontSize: '11px',
        color: '#d9d9d9',
      }
    });

    const close = () => { if (activeMenuEl) { activeMenuEl.remove(); activeMenuEl = null; } };
    const onDocClick = (e) => { if (!menu.contains(e.target)) { close(); document.removeEventListener('click', onDocClick); } };
    setTimeout(() => document.addEventListener('click', onDocClick), 10);

    const titleEl = h('div', { style: { padding: '4px 8px', color: '#8c8c8c', fontWeight: 600, borderBottom: '1px solid #303030' } }, `Cấu hình cho f${frame}:`);
    menu.append(titleEl);

    for (const p of profiles) {
      const isCur = curProf?.id === p.id;
      const item = h('div', {
        style: {
          padding: '5px 8px',
          borderRadius: '3px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: isCur ? 'rgba(23, 125, 220, 0.2)' : 'transparent',
          color: isCur ? '#40a9ff' : '#d9d9d9',
        },
        onclick: async () => {
          close();
          const pm = SP.app?.store?.profileManager;
          const t = SP.app?.store?.track(activeId);
          if (t && pm) {
            pm.assignFrames(activeId, [frame], p.id);
            t.applyProfile([frame], p.size);
            if (SP.app.store.syncTrackToCvat) await SP.app.store.syncTrackToCvat(t);
            SP.app.setStatus(`f${frame}: Đã gán cấu hình "${p.name}"`, 'ok');
            updateHud(true);
          }
        }
      },
        h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: p.color } }),
          p.name
        ),
        h('span', { style: { color: '#8c8c8c', fontSize: '10px' } }, `${p.size.map(v => v.toFixed(1)).join('×')}`)
      );
      item.onmouseenter = () => { item.style.background = '#262626'; };
      item.onmouseleave = () => { item.style.background = isCur ? 'rgba(23, 125, 220, 0.2)' : 'transparent'; };
      menu.append(item);
    }

    if (curProf) {
      const unassign = h('div', {
        style: { padding: '5px 8px', borderRadius: '3px', cursor: 'pointer', color: '#ff7875', borderTop: '1px solid #303030', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' },
        onclick: () => {
          close();
          const pm = SP.app?.store?.profileManager;
          pm?.assignFrames(activeId, [frame], null);
          SP.app.setStatus(`f${frame}: Đã hủy gán cấu hình`, 'ok');
          updateHud(true);
        }
      }, SP.icons.close(10), 'Hủy gán (Về mặc định)');
      unassign.onmouseenter = () => { unassign.style.background = '#262626'; };
      unassign.onmouseleave = () => { unassign.style.background = 'transparent'; };
      menu.append(unassign);
    }

    const addBtn = h('div', {
      style: { padding: '5px 8px', borderRadius: '3px', cursor: 'pointer', color: '#73d13d', borderTop: '1px solid #303030', marginTop: '2px' },
      onclick: (ev) => {
        ev.stopPropagation();
        close();
        const pos = SP.app?.store?.track(activeId)?.at(frame);
        if (pos) {
          showCreateProfilePopover(targetEl, activeId, frame, pos.box.s);
        }
      }
    }, '+ Tạo cấu hình mới từ box này');
    addBtn.onmouseenter = () => { addBtn.style.background = '#262626'; };
    addBtn.onmouseleave = () => { addBtn.style.background = 'transparent'; };
    menu.append(addBtn);

    document.body.append(menu);
    activeMenuEl = menu;
  }

  // Hộp nhập tên Profile nổi (Inline Popover) thay thế cho prompt() mặc định của trình duyệt
  function showCreateProfilePopover(targetEl, activeId, frame, curSize) {
    if (activeMenuEl) { activeMenuEl.remove(); activeMenuEl = null; }
    const pm = SP.app?.store?.profileManager;
    if (!pm) return;

    const existingCount = pm.getProfiles(activeId).length;
    const rect = targetEl.getBoundingClientRect();
    const pos = SP.ui.getFloatingPosition(rect, 220, 160, { gap: 6, margin: 8 });
    const pop = h('div', {
      style: {
        position: 'fixed',
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `${pos.maxHeight}px`,
        overflowY: 'auto',
        boxSizing: 'border-box',
        overscrollBehavior: 'contain',
        zIndex: '2147483035',
        background: '#1f1f1f',
        border: '1px solid #434343',
        borderRadius: '4px',
        padding: '8px',
        boxShadow: '0 6px 20px rgba(0,0,0,0.65)',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        width: '220px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        fontSize: '11px',
        color: '#d9d9d9',
      }
    });

    const close = () => { if (activeMenuEl === pop) { pop.remove(); activeMenuEl = null; } };
    const onDocClick = (e) => { if (!pop.contains(e.target)) { close(); document.removeEventListener('mousedown', onDocClick); } };
    setTimeout(() => document.addEventListener('mousedown', onDocClick), 10);

    const nameIn = h('input', {
      type: 'text',
      value: `Cấu hình ${existingCount + 1}`,
      placeholder: 'VD: Đứng, Ngồi, Xe có thùng...',
      style: {
        width: '100%',
        background: '#141414',
        border: '1px solid #177ddc',
        borderRadius: '3px',
        color: '#fff',
        padding: '4px 6px',
        fontSize: '12px',
        outline: 'none',
      }
    });

    const doSave = async () => {
      const name = nameIn.value.trim();
      if (!name) return;
      const newP = pm.createProfile(activeId, name, curSize);
      pm.assignFrames(activeId, [frame], newP.id);
      const t = SP.app?.store?.track(activeId);
      if (t) {
        t.applyProfile([frame], newP.size);
        if (SP.app.store.syncTrackToCvat) await SP.app.store.syncTrackToCvat(t);
      }
      close();
      SP.app?.setStatus(`Đã tạo và gán cấu hình "${newP.name}" cho f${frame}`, 'ok');
      updateHud(true);
    };

    nameIn.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); doSave(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });

    const saveBtn = h('button', {
      style: { background: '#177ddc', border: '1px solid #177ddc', color: '#fff', borderRadius: '3px', padding: '3px 10px', cursor: 'pointer', fontSize: '11px', fontWeight: '500' },
      onclick: (e) => { e.stopPropagation(); doSave(); }
    }, 'Lưu');

    const cancelBtn = h('button', {
      style: { background: '#262626', border: '1px solid #434343', color: '#d9d9d9', borderRadius: '3px', padding: '3px 8px', cursor: 'pointer', fontSize: '11px' },
      onclick: (e) => { e.stopPropagation(); close(); }
    }, 'Hủy');

    pop.append(
      h('div', { style: { fontWeight: '600', color: '#fff' } }, `Tạo cấu hình kích thước (f${frame})`),
      h('div', { style: { color: '#8c8c8c', fontSize: '10px' } }, `Kích thước: ${curSize.map((v) => Number(v).toFixed(2)).join(' × ')} m`),
      nameIn,
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '4px' } }, cancelBtn, saveBtn)
    );

    document.body.append(pop);
    activeMenuEl = pop;
    requestAnimationFrame(() => { nameIn.focus(); nameIn.select(); });
  }

  async function updateHud(force = false) {
    if (!force && (isDraggingHud || isHoldingGhostBtn || activeMenuEl)) return;

    const hud = ensureHud();
    if (!SP.app?.store) {
      lastHudSig = '';
      hud.style.display = 'none';
      return;
    }

    let active;
    try {
      active = await SP.bridge.getActiveElement();
    } catch {
      active = null;
    }

    const lockedId = SP.app?.lockedTrackId;
    let t = (lockedId != null && SP.app?.store) ? SP.app.store.track(lockedId) : null;
    // Chỉ tự động mở khóa an toàn khi Store ĐÃ TẢI XONG (tracks > 0) và chắc chắn track không còn tồn tại
    if (lockedId != null && SP.app?.store && SP.app.store.tracks && SP.app.store.tracks.size > 0 && !t) {
      SP.app.lockedTrackId = null;
      SP.app.lockedTrackMeta = null;
    }

    // Nếu không có đối tượng nào active và cũng không khóa đối tượng nào: Ẩn HUD
    if (lockedId == null && (!active || !active.activeId || !active.state)) {
      currentActiveId = null;
      lastHudSig = '';
      hud.style.display = 'none';
      return;
    }

    const frame = active?.frame ?? SP.app?.store?.frames?.[0] ?? 0;
    let activeId = null;
    let state = null;
    let isOutside = false;

    if (lockedId != null) {
      activeId = lockedId;
      if (t) {
        const curPos = t.at(frame);
        isOutside = !curPos || !!curPos.outside;

        if (!isOutside && active && active.activeId === activeId && active.state && Array.isArray(active.state.points)) {
          state = active.state;
        } else {
          const c = curPos?.box?.c || [0, 0, 0];
          const r = curPos?.box?.r || [0, 0, 0];
          const s = curPos?.box?.s || [1, 1, 1];
          state = {
            clientID: activeId,
            label: {
              id: t.labelId,
              name: SP.app?.store?.labelName?.(t.labelId) || 'Cuboid',
              color: SP.app?.store?.labelColor?.(t.labelId) || '#177ddc',
            },
            points: [c[0], c[1], c[2], r[0], r[1], r[2], s[0], s[1], s[2], 0, 0, 0, 0, 0, 0, 0],
            outside: isOutside,
          };
        }
      } else {
        // Trường hợp Store chưa nạp hoặc drawer chưa mở:
        if (active && active.activeId === activeId && active.state) {
          state = active.state;
          isOutside = !!state.outside;
        } else {
          // Chuột đang hover qua xe khác trong khi ĐANG KHÓA xe lockedId:
          // Bắt buộc giữ nguyên xe lockedId, không nhảy theo chuột!
          const meta = SP.app?.lockedTrackMeta;
          state = {
            clientID: activeId,
            label: {
              id: meta?.labelId || 0,
              name: meta?.labelName || 'Cuboid',
              color: meta?.labelColor || '#177ddc',
            },
            points: [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
            outside: false,
          };
          try {
            const trackState = await SP.bridge.call('getTrackAtFrame', { clientID: activeId, frame });
            if (trackState && Array.isArray(trackState.points)) {
              state.points = trackState.points;
              state.outside = !!trackState.outside;
              isOutside = !!trackState.outside;
            }
          } catch {}
        }
      }
    } else {
      activeId = active.activeId;
      state = active.state;
      isOutside = !!state.outside;
      t = SP.app?.store?.track?.(activeId);
    }

    const pm = SP.app?.store?.profileManager;
    const profiles = pm?.getProfiles(activeId) || [];
    const curProf = pm?.getFrameProfile(activeId, frame);
    const cloud = SP.app?.getFrames?.()?.clouds?.get(frame);
    const ptsKey = Array.isArray(state.points) ? state.points.map((v) => Number(v).toFixed(3)).join(',') : '';
    const profSig = `${profiles.length}:${curProf?.id || ''}:${curProf?.name || ''}`;
    const sig = `${activeId}|${frame}|${ptsKey}|${isLockedSize ? 1 : 0}|${lockedId != null ? lockedId : 0}|${isOutside ? 1 : 0}|${profSig}|${cloud?.xyz?.length || 0}`;

    if (!force && sig === lastHudSig && hud.style.display === 'flex') {
      return;
    }
    lastHudSig = sig;
    currentActiveId = activeId;
    hud.style.display = 'flex';

    hud.replaceChildren();

    const dot = h('span', {
      style: {
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        background: state.label?.color || '#58a6ff',
        display: 'inline-block',
      }
    });

    const title = h('span', {
      style: { fontWeight: '600', color: '#fff' }
    }, `Track #${activeId}`);

    const isLockedObj = SP.app?.lockedTrackId != null;
    const lockObjBtn = btn(
      isLockedObj ? SP.icons.lock(12) : SP.icons.unlock(12),
      isLockedObj ? (isOutside ? `Ghim #${activeId} (Outside)` : `Đã ghim #${activeId}`) : 'Ghim obj',
      'Alt+L',
      isLockedObj
        ? `Đang ghim đối tượng #${activeId} — Giữ cố định cả 3 side views CVAT (Alt+L hoặc P để mở)`
        : 'Ghim đối tượng này: Giữ cố định cả 3 side views CVAT, không bị đổi khi di chuột qua xe khác (Phím Alt+L hoặc P)',
      () => SP.app.toggleObjectLock(activeId)
    );
    if (isLockedObj) {
      lockObjBtn.style.background = isOutside ? 'rgba(250, 173, 20, 0.12)' : '#111d2c';
      lockObjBtn.style.color = isOutside ? '#ffc53d' : '#177ddc';
      lockObjBtn.style.borderColor = isOutside ? '#faad14' : '#177ddc';
    }

    // Đếm số điểm LiDAR bên trong box hiện tại (chỉ tính lại khi state/frame thay đổi)
    let ptCountText = '– pts';
    let isZeroPoints = false;
    const box = (state && Array.isArray(state.points) && state.points.length >= 9)
      ? SP.geom.pointsToBox(state.points)
      : { c: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] };
    if (!isOutside && cloud && cloud.xyz) {
      const count = SP.geom.countPointsInsideBox
        ? SP.geom.countPointsInsideBox(cloud.xyz, box)
        : SP.geom.getPointsInsideBox(cloud.xyz, box).length / 3;
      ptCountText = `${count} pts`;
      if (count === 0) isZeroPoints = true;
    }

    const badgePts = h('span', {
      style: {
        padding: '1px 5px',
        borderRadius: '3px',
        fontSize: '11px',
        fontVariantNumeric: 'tabular-nums',
        background: isOutside ? 'rgba(250, 173, 20, 0.15)' : (isZeroPoints ? 'rgba(255, 77, 79, 0.15)' : 'rgba(82, 196, 26, 0.12)'),
        border: `1px solid ${isOutside ? '#faad14' : (isZeroPoints ? '#ff4d4f' : '#52c41a')}`,
        color: isOutside ? '#ffc53d' : (isZeroPoints ? '#ff7875' : '#73d13d'),
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        cursor: 'default',
      },
      title: isOutside
        ? 'Đối tượng ở trạng thái Ngoài vùng (Outside) tại frame này'
        : (isZeroPoints ? 'Cảnh báo: Box này không chứa điểm LiDAR nào!' : 'Số điểm LiDAR trong box')
    },
      h('span', {
        style: {
          width: '5px',
          height: '5px',
          borderRadius: '50%',
          background: isOutside ? '#faad14' : (isZeroPoints ? '#ff4d4f' : '#52c41a'),
          display: 'inline-block',
        }
      }),
      isOutside ? 'Outside' : ptCountText
    );

    const distXY = box?.c ? Math.hypot(box.c[0], box.c[1]) : 0;
    const maxDistM = SP.qa.get(SP.app?.store?.labelName?.(t?.labelId)).maxDistM;
    const isFar = distXY > maxDistM;
    const badgeDist = h('span', {
      style: {
        padding: '1px 5px',
        borderRadius: '3px',
        fontSize: '11px',
        fontVariantNumeric: 'tabular-nums',
        background: isFar ? 'rgba(250, 173, 20, 0.18)' : 'rgba(56, 139, 253, 0.12)',
        border: `1px solid ${isFar ? '#faad14' : 'rgba(56, 139, 253, 0.4)'}`,
        color: isFar ? '#ffc53d' : '#58a6ff',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '3px',
        cursor: 'default',
      },
      title: isFar
        ? `Khoảng cách từ gốc LiDAR (0,0): ${distXY.toFixed(2)}m (Vượt ngưỡng ${maxDistM}m theo Guideline!)`
        : `Khoảng cách từ gốc LiDAR (0,0): ${distXY.toFixed(2)}m`
    }, isFar ? SP.icons.warning(10) : null, `${distXY.toFixed(1)}m`);

    const flipBtn = btn(SP.icons.flip(12), '180°', 'F', 'Đảo hướng 180 độ (Phím F)', async () => {
      await SP.bridge.flipActiveHeading(activeId, frame, false);
      if (SP.app?.store) await SP.app.store.syncFromCvat();
      updateHud(true);
    });

    const groundBtn = btn(SP.icons.ground(12), 'Hút đất', 'G', 'Hút đáy box sát đất theo laser LiDAR (Phím G)', async () => {
      await SP.app.snapTrackToGround(activeId);
      updateHud(true);
    });

    const lockBtn = btn(
      isLockedSize ? SP.icons.lock(12) : SP.icons.unlock(12),
      isLockedSize ? 'Đã khóa' : 'Khóa size',
      null,
      'Khóa kích thước hộp: Không cho chuột kéo méo kích thước box',
      () => {
        isLockedSize = !isLockedSize;
        SP.app.isSizeLocked = isLockedSize;
        updateHud(true);
      }
    );
    if (isLockedSize) {
      lockBtn.style.background = '#177ddc';
      lockBtn.style.color = '#fff';
      lockBtn.style.borderColor = '#177ddc';
    }

    // Nếu đối tượng đang Outside: Vô hiệu hóa an toàn các thao tác 3D
    let jumpVisibleBtn = null;
    if (isOutside) {
      flipBtn.style.opacity = '0.45';
      flipBtn.style.pointerEvents = 'none';
      flipBtn.title = 'Đối tượng đang Outside tại frame này';

      groundBtn.style.opacity = '0.45';
      groundBtn.style.pointerEvents = 'none';
      groundBtn.title = 'Đối tượng đang Outside tại frame này';

      lockBtn.style.opacity = '0.45';
      lockBtn.style.pointerEvents = 'none';

      // Nút tiện ích: Nhảy đến frame gần nhất có hình
      jumpVisibleBtn = btn(SP.icons.layers ? SP.icons.layers(12) : null, 'Tới frame thấy', null, 'Nhảy đến frame gần nhất đối tượng xuất hiện trong vùng quét', async () => {
        if (!t?.shapes) return;
        const visibleShapes = t.shapes.filter((s) => !s.outside);
        if (!visibleShapes.length) {
          SP.app?.setStatus?.('Đối tượng này không có frame nào hiển thị!', 'warn');
          return;
        }
        const nextShape = visibleShapes.find((s) => s.frame > frame) || visibleShapes[visibleShapes.length - 1];
        if (nextShape) {
          await SP.bridge.changeFrame(nextShape.frame);
        }
      });
      if (jumpVisibleBtn) {
        jumpVisibleBtn.style.borderColor = '#faad14';
        jumpVisibleBtn.style.color = '#ffc53d';
      }
    }

    let profileBtn = null;
    if (profiles.length > 0) {
      const profColor = curProf?.color || '#8c8c8c';
      profileBtn = btn(
        h('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: profColor, display: 'inline-block' } }),
        curProf ? curProf.name : 'Profile',
        null,
        `Cấu hình kích thước: ${curProf ? curProf.name + ' (' + curProf.size.map(v => v.toFixed(2)).join('×') + 'm)' : 'Chưa gán'}. Click để đổi`,
        async (e) => {
          const t = SP.app?.store?.track(activeId);
          if (!t) return;
          if (profiles.length === 2 && curProf) {
            const nextProf = profiles.find((p) => p.id !== curProf.id) || profiles[0];
            pm.assignFrames(activeId, [frame], nextProf.id);
            t.applyProfile([frame], nextProf.size);
            if (SP.app.store.syncTrackToCvat) await SP.app.store.syncTrackToCvat(t);
            SP.app.setStatus(`f${frame}: Đã chuyển sang cấu hình "${nextProf.name}"`, 'ok');
            updateHud(true);
          } else {
            showQuickProfileMenu(e.currentTarget, activeId, frame, profiles, curProf);
          }
        }
      );
      if (curProf) {
        profileBtn.style.borderColor = curProf.color;
        profileBtn.style.background = 'rgba(255,255,255,0.06)';
      }
    } else {
      profileBtn = btn(
        null,
        '+ Profile',
        null,
        'Lưu kích thước box frame này thành Cấu hình đặt tên (Đứng, Ngồi, Xe có thùng...)',
        (e) => {
          const curSize = [state.points[6], state.points[7], state.points[8]];
          showCreateProfilePopover(e.currentTarget, activeId, frame, curSize);
        }
      );
    }

    const registry = SP.app?.store?.staticRegistry;
    let staticBtn = null;
    if (registry?.has(activeId)) {
      const item = registry.get(activeId);
      staticBtn = btn(
        null,
        `Vật tĩnh (f${item.anchorFrame})`,
        null,
        'Quản lý vật tĩnh',
        () => SP.staticTransfer?.openModal?.(activeId)
      );
    } else {
      staticBtn = btn(
        null,
        '+ Vật tĩnh',
        null,
        'Đăng ký vật tĩnh tại frame hiện tại',
        async () => {
          await SP.staticTransfer?.registerCurrentTrack?.(activeId);
          updateHud(true);
        }
      );
    }
    let staticSyncBtn = null;
    if (registry?.has(activeId)) {
      staticSyncBtn = btn(
        SP.icons.autoFix ? SP.icons.autoFix(12) : null,
        'Nội suy tĩnh',
        null,
        'Đồng bộ các vật tĩnh khác tại frame hiện tại theo vật mốc này',
        async () => {
          await SP.staticTransfer?.syncRegisteredTrack?.(activeId);
          updateHud(true);
        }
      );
      staticSyncBtn.style.borderColor = '#52c41a';
      staticSyncBtn.style.color = '#73d13d';
    }

    const dragHandle = h('span', {
      style: {
        cursor: 'grab',
        display: 'inline-flex',
        alignItems: 'center',
        color: '#6e7681',
        padding: '0 2px',
        marginRight: '-2px',
      },
      title: 'Nhấn giữ chuột để kéo thanh công cụ này đến vị trí mong muốn'
    }, SP.icons.dragHandle ? SP.icons.dragHandle(12) : null);

    const ghostBtn = btn(
      SP.icons.trail ? SP.icons.trail(12) : null,
      'Soi vệt',
      'Alt+H',
      'Nhấn giữ nút này (hoặc giữ phím Alt+H) để soi vệt di chuyển & điểm laser 2 frame trước trên màn hình 3D',
      () => {}
    );
    ghostBtn.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      isHoldingGhostBtn = true;
      SP.app?.peekMain3DGhost?.();
    });
    ghostBtn.addEventListener('mouseup', (e) => {
      e.stopPropagation();
      isHoldingGhostBtn = false;
      SP.app?.clearMain3DGhost?.();
    });
    ghostBtn.addEventListener('mouseleave', () => {
      if (isHoldingGhostBtn) {
        isHoldingGhostBtn = false;
        SP.app?.clearMain3DGhost?.();
      }
    });

    const drawerBtn = btn(SP.icons.layers(12), 'Sửa chuỗi', null, 'Mở ngăn kéo chỉnh sửa nhiều frame (Alt+Space)', () => {
      SP.app.openDrawer({ trackId: activeId, tab: 'case2' });
    });

    const moreBtn = btn(SP.icons.more(12), '', null, 'Menu thao tác & cài đặt cuboid', (e) => {
      const sidebarMenuBtn = document.querySelector(`#cvat-objects-sidebar-state-item-${activeId} .cvat-object-item-menu-button`);
      if (sidebarMenuBtn) {
        sidebarMenuBtn.click();
      } else {
        const rect = moreBtn.getBoundingClientRect();
        SP.contextMenu.show(rect.left, rect.bottom + 6, activeId, {
          labelName: state.label?.name,
          labelColor: state.label?.color,
        });
      }
    });

    const items = [dragHandle, dot, title, lockObjBtn, badgePts, badgeDist];
    if (jumpVisibleBtn) items.push(jumpVisibleBtn);
    items.push(flipBtn, groundBtn, lockBtn, ghostBtn);
    if (profileBtn) items.push(profileBtn);
    if (staticBtn) items.push(staticBtn);
    if (staticSyncBtn) items.push(staticSyncBtn);
    items.push(drawerBtn, moreBtn);

    hud.append(...items);
  }

  setInterval(updateHud, 400);

  SP.hud = { update: updateHud };
})();
