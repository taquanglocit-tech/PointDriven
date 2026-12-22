// context-menu.js - Tích hợp các công cụ chuyên sâu trực tiếp vào Menu 3 chấm (...) của CVAT
// Loại bỏ hoàn toàn lỗi menu bị lòi ra ngoài trước khi mở
// Tác giả & Ý tưởng: taquanglocit-tech

(() => {
  const SP = (globalThis.CVATSuperPro ||= {});

  let lastClickedTrackId = null;

  // 1. Chèn CSS chống giật & chống lòi menu ra ngoài khi Ant Design ẩn dropdown
  if (!document.getElementById('pd-context-menu-style')) {
    const style = document.createElement('style');
    style.id = 'pd-context-menu-style';
    style.textContent = `
      .ant-dropdown-hidden,
      .ant-dropdown-hidden .pd-menu-item-injected {
        display: none !important;
        visibility: hidden !important;
        pointer-events: none !important;
      }
      .pd-menu-item-injected {
        transition: background 0.12s ease;
      }
      .pd-menu-item-injected:hover {
        background-color: #262626 !important;
        color: #ffffff !important;
      }
    `;
    document.head.appendChild(style);
  }

  // Lắng nghe khi người dùng click vào nút 3 chấm (...) của một đối tượng trên sidebar
  document.addEventListener('click', (e) => {
    const itemEl = e.target.closest?.('.cvat-objects-sidebar-state-item');
    if (itemEl) {
      const match = itemEl.id?.match(/cvat-objects-sidebar-state-item-(\d+)/);
      if (match && match[1]) {
        lastClickedTrackId = Number(match[1]);
      }
    }
  }, true);

  // Theo dõi khi Ant Design mở dropdown menu của item (.cvat-object-item-menu)
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const menuEl = node.classList?.contains('cvat-object-item-menu')
          ? node
          : node.querySelector?.('.cvat-object-item-menu');
        if (menuEl) {
          injectCustomMenuItems(menuEl);
        }
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  function createMenuItem(label, shortcut, onClick) {
    const item = document.createElement('li');
    item.className = 'ant-dropdown-menu-item pd-menu-item pd-menu-item-injected';
    item.style.cssText = 'padding: 6px 12px; font-size: 12px; cursor: pointer; color: #d9d9d9; display: flex; align-items: center; justify-content: space-between;';
    item.innerHTML = `<span>${label}</span> <span style="color: #8c8c8c; font-size: 10px; margin-left: 12px; font-family: monospace;">${shortcut || ''}</span>`;
    item.onclick = async (e) => {
      e.stopPropagation();
      document.body.click(); // Đóng dropdown sau khi bấm
      await onClick();
    };
    return item;
  }

  function injectCustomMenuItems(menuEl) {
    if (!menuEl || menuEl.querySelector('.pd-menu-item-injected')) return;

    // Kiểm tra dropdown cha: nếu đang ẩn thì không chèn vội để tránh lỗi lòi ra ngoài
    const dropdownParent = menuEl.closest('.ant-dropdown');
    if (dropdownParent && dropdownParent.classList.contains('ant-dropdown-hidden')) {
      return;
    }

    const trackId = lastClickedTrackId ?? SP.app?.currentTrackId ?? null;

    // 0. Đường kẻ phân cách & Tiêu đề nhóm PointDriven
    const divider = document.createElement('li');
    divider.className = 'ant-dropdown-menu-item-divider pd-menu-item-injected';

    const header = document.createElement('li');
    header.className = 'pd-menu-item-injected';
    header.style.cssText = 'padding: 4px 12px 2px; font-size: 10px; font-weight: 600; color: #8c8c8c; text-transform: uppercase; letter-spacing: 0.5px; user-select: none; pointer-events: none;';
    header.textContent = 'PointDriven 3D Tools';

    // 1. Sửa chuỗi frame (Mở Drawer)
    const drawerItem = createMenuItem('Sửa chuỗi frame (Drawer)', 'Alt+Space', () => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      if (activeId != null) {
        SP.app?.openDrawer?.({ trackId: activeId, tab: 'case2' });
      }
    });

    // 2. Đảo đầu xe 180° (Frame này)
    const flipItem = createMenuItem('Đảo đầu xe 180°', 'F', async () => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      if (activeId != null) {
        if (SP.app?.store?.track(activeId)) SP.app.snapshot([activeId]);
        await SP.bridge.flipActiveHeading(activeId, SP.app?.currentFrame, false);
        if (SP.app?.store) {
          await SP.app.store.syncFromCvat();
          SP.app.changed?.();
        }
        SP.hud?.update?.(true);
      }
    });

    // 3. Đảo đầu xe 180° (Toàn bộ track)
    const flipAllItem = createMenuItem('Đảo đầu xe 180° (Cả track)', 'Shift+F', async () => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      if (activeId != null) {
        if (SP.app?.store?.track(activeId)) SP.app.snapshot([activeId]);
        await SP.bridge.flipActiveHeading(activeId, SP.app?.currentFrame, true);
        if (SP.app?.store) {
          await SP.app.store.syncFromCvat();
          SP.app.changed?.();
        }
        SP.hud?.update?.(true);
      }
    });

    // 4. Hút đáy sát mặt đất (Snap Ground)
    const snapItem = createMenuItem('Hút đáy sát mặt đất', 'G', async () => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      if (activeId != null) {
        if (SP.app?.store?.track(activeId)) SP.app.snapshot([activeId]);
        await SP.app?.snapTrackToGround?.(activeId);
        SP.hud?.update?.(true);
      }
    });

    // 5. Căn theo mốc tĩnh…
    const staticItem = createMenuItem('Căn theo mốc tĩnh…', 'Shift+M', () => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      SP.staticTransfer?.openModal?.(activeId);
    });

    // 6. Kiểm tra va chạm Overlap (Case 3)
    const overlapItem = createMenuItem('Kiểm tra va chạm Overlap', '', () => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      SP.app?.openDrawer?.({ trackId: activeId, tab: 'case3' });
    });

    // 7. Bảng phím tắt CAD
    const helpItem = createMenuItem('Bảng phím tắt CAD', '?', () => {
      SP.hotkeys?.show?.();
    });

    menuEl.append(divider, header, drawerItem, flipItem, flipAllItem, snapItem, staticItem, overlapItem, helpItem);
  }

  // API giữ nguyên để tương thích
  SP.contextMenu = {
    show: (x, y, trackId) => {
      const activeId = trackId ?? SP.app?.currentTrackId;
      if (activeId != null) {
        SP.app?.openDrawer?.({ trackId: activeId, tab: 'case2' });
        SP.app?.setStatus?.(`Đã mở Sửa chuỗi cho Track #${activeId}`, 'ok');
      }
    },
    close: () => {},
  };
})();
