// static-transfer.js - Căn chỉnh vật tĩnh theo mốc chuẩn (Static Rigid Reference Transfer)
// Thiết kế giao diện Modal trực tiếp, tối giản, chuẩn Ant Design Dark đồng bộ 100% với CVAT
// Tác giả & Ý tưởng: taquanglocit-tech

(() => {
  const SP = (globalThis.CVATSuperPro ||= {});
  const { h } = SP.ui;

  let modalEl = null;

  function getApp() { return SP.app; }
  function getStore() { return SP.app?.store; }

  async function getCurrentCvatFrame() {
    try {
      const fr = await SP.bridge.call('getFrame', {}, 1000);
      if (typeof fr === 'number') return fr;
      if (fr && typeof fr.frame === 'number') return fr.frame;
    } catch {}
    return SP.app?.frame ?? SP.app?.store?.playerFrame ?? 0;
  }

  function openModal(defaultTgtId = null) {
    if (modalEl) {
      modalEl.remove();
      modalEl = null;
    }

    const app = getApp();
    const store = getStore();
    const curTrackId = defaultTgtId ?? app?.currentTrackId ?? null;

    // Overlay nền mờ tối chuẩn Ant Design Dark
    const overlay = h('div', {
      id: 'pd-static-modal-overlay',
      style: {
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        background: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(3px)',
        zIndex: 2147483015,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        fontSize: '12px',
        color: '#d9d9d9',
      }
    });

    // Thẻ Card chính
    const card = h('div', {
      style: {
        background: '#1f1f1f',
        borderRadius: '6px',
        width: '460px',
        maxWidth: '92vw',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.7)',
        border: '1px solid #303030',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }
    });

    // Header
    const header = h('div', {
      style: {
        padding: '12px 16px',
        borderBottom: '1px solid #303030',
        background: '#262626',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
      }
    },
      h('div', { style: { fontWeight: 600, fontSize: '13px', color: '#ffffff' } }, 'Căn chỉnh vật tĩnh theo mốc chuẩn'),
      h('button', {
        type: 'button',
        style: {
          background: 'transparent',
          border: 'none',
          color: '#8c8c8c',
          cursor: 'pointer',
          fontSize: '14px',
          padding: '2px 6px',
          borderRadius: '4px',
        },
        title: 'Đóng (Esc)',
        onclick: closeModal
      }, '✕')
    );

    // Form inputs
    const inputStyle = {
      width: '80px',
      padding: '4px 8px',
      border: '1px solid #434343',
      borderRadius: '4px',
      background: '#141414',
      color: '#d9d9d9',
      fontSize: '12px',
      outline: 'none',
    };

    const srcFrameInput = h('input', {
      type: 'number',
      style: { ...inputStyle },
      placeholder: 'Frame'
    });

    const refIdInput = h('input', {
      type: 'number',
      style: { ...inputStyle },
      placeholder: 'ID Mốc B'
    });

    const getBtnStyle = {
      padding: '4px 10px',
      background: '#262626',
      border: '1px solid #434343',
      borderRadius: '4px',
      color: '#d9d9d9',
      cursor: 'pointer',
      fontSize: '11px',
      whiteSpace: 'nowrap',
    };

    const getSrcBtn = h('button', {
      type: 'button',
      style: { ...getBtnStyle },
      title: 'Lấy Frame và Track ID đang chọn trên CVAT',
      onclick: async () => {
        const fr = await getCurrentCvatFrame();
        srcFrameInput.value = fr;
        if (app?.currentTrackId != null) refIdInput.value = app.currentTrackId;
      }
    }, 'Lấy hiện tại');

    const dstFrameInput = h('input', {
      type: 'number',
      style: { ...inputStyle },
      placeholder: 'Frame'
    });

    const tgtIdInput = h('input', {
      type: 'number',
      style: { ...inputStyle },
      placeholder: 'ID Đích A'
    });

    const getDstBtn = h('button', {
      type: 'button',
      style: { ...getBtnStyle },
      title: 'Lấy Frame và Track ID đang chọn trên CVAT',
      onclick: async () => {
        const fr = await getCurrentCvatFrame();
        dstFrameInput.value = fr;
        if (app?.currentTrackId != null) tgtIdInput.value = app.currentTrackId;
      }
    }, 'Lấy hiện tại');

    // Mặc định điền sẵn dữ liệu hiện tại
    getCurrentCvatFrame().then((fr) => {
      dstFrameInput.value = fr;
      srcFrameInput.value = Math.max(0, fr - 1);
    });
    if (curTrackId != null) {
      tgtIdInput.value = curTrackId;
    }

    // Tùy chọn dải frame
    const rangeCheckbox = h('input', { type: 'checkbox', style: { marginRight: '6px', accentColor: '#177ddc' } });
    const rangeEndInput = h('input', {
      type: 'number',
      disabled: true,
      style: { width: '70px', padding: '2px 6px', border: '1px solid #303030', borderRadius: '4px', background: '#141414', color: '#595959' },
      placeholder: 'Đến f…'
    });

    rangeCheckbox.onchange = () => {
      rangeEndInput.disabled = !rangeCheckbox.checked;
      rangeEndInput.style.background = rangeCheckbox.checked ? '#141414' : '#141414';
      rangeEndInput.style.color = rangeCheckbox.checked ? '#d9d9d9' : '#595959';
      rangeEndInput.style.borderColor = rangeCheckbox.checked ? '#434343' : '#303030';
      if (rangeCheckbox.checked && !rangeEndInput.value) {
        rangeEndInput.value = Number(dstFrameInput.value) + 10;
      }
    };

    // Body
    const body = h('div', { style: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', background: '#141414' } },
      // Nhóm 1: Mốc chuẩn
      h('div', { style: { background: '#1f1f1f', border: '1px solid #303030', borderRadius: '4px', padding: '10px 12px' } },
        h('div', { style: { fontWeight: 500, marginBottom: '8px', color: '#fff' } }, '1. Mốc chuẩn B (Frame cả hai vật đều rõ)'),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { style: { color: '#8c8c8c', width: '42px' } }, 'Frame:'),
          srcFrameInput,
          h('span', { style: { color: '#8c8c8c', width: '50px', marginLeft: '6px' } }, 'ID Mốc:'),
          refIdInput,
          getSrcBtn
        )
      ),

      // Nhóm 2: Vật cần tính
      h('div', { style: { background: '#1f1f1f', border: '1px solid #303030', borderRadius: '4px', padding: '10px 12px' } },
        h('div', { style: { fontWeight: 500, marginBottom: '8px', color: '#fff' } }, '2. Vật cần tính A (Frame vật A bị mờ)'),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { style: { color: '#8c8c8c', width: '42px' } }, 'Frame:'),
          dstFrameInput,
          h('span', { style: { color: '#8c8c8c', width: '50px', marginLeft: '6px' } }, 'ID Đích:'),
          tgtIdInput,
          getDstBtn
        )
      ),

      // Tùy chọn dải frame
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#8c8c8c', paddingLeft: '4px' } },
        rangeCheckbox,
        h('span', {}, 'Áp dụng liên tục tới frame:'),
        rangeEndInput
      )
    );

    // Footer buttons
    const cancelBtn = h('button', {
      type: 'button',
      style: {
        padding: '5px 14px',
        background: '#262626',
        border: '1px solid #434343',
        borderRadius: '4px',
        color: '#d9d9d9',
        cursor: 'pointer',
        fontSize: '12px',
        transition: 'all 0.15s',
      },
      onclick: closeModal
    }, 'Hủy');

    const submitBtn = h('button', {
      type: 'button',
      style: {
        padding: '5px 16px',
        background: '#177ddc',
        border: '1px solid #177ddc',
        borderRadius: '4px',
        color: '#ffffff',
        cursor: 'pointer',
        fontSize: '12px',
        fontWeight: 500,
        transition: 'all 0.15s',
      },
      onclick: async () => {
        const srcFrame = Number(srcFrameInput.value);
        const refId = Number(refIdInput.value);
        const dstFrame = Number(dstFrameInput.value);
        const tgtId = Number(tgtIdInput.value);

        if (isNaN(srcFrame) || isNaN(refId) || isNaN(dstFrame) || isNaN(tgtId)) {
          alert('Vui lòng điền đầy đủ Frame và Track ID cho cả 2 nhóm!');
          return;
        }

        if (refId === tgtId) {
          alert('Vật mốc B và vật đích A phải là 2 Track ID khác nhau!');
          return;
        }

        const refTrack = store?.track(refId);
        const tgtTrack = store?.track(tgtId);

        if (!refTrack) {
          alert(`Không tìm thấy dữ liệu cho Track mốc #${refId}!`);
          return;
        }
        if (!tgtTrack) {
          alert(`Không tìm thấy dữ liệu cho Track đích #${tgtId}!`);
          return;
        }

        if (!refTrack.at(srcFrame) || !tgtTrack.at(srcFrame)) {
          alert(`Tại frame nguồn f${srcFrame}, cả 2 vật #${refId} và #${tgtId} đều phải có box chuẩn!`);
          return;
        }

        // Tạo danh sách frame đích cần áp dụng
        const targetFrames = [];
        if (rangeCheckbox.checked && rangeEndInput.value) {
          const endF = Number(rangeEndInput.value);
          const startF = Math.min(dstFrame, endF);
          const finishF = Math.max(dstFrame, endF);
          for (let f = startF; f <= finishF; f++) {
            if (f !== srcFrame && refTrack.at(f) != null) {
              targetFrames.push(f);
            }
          }
        } else {
          if (!refTrack.at(dstFrame)) {
            alert(`Vật mốc #${refId} không có box tại frame đích f${dstFrame} để làm điểm tựa!`);
            return;
          }
          targetFrames.push(dstFrame);
        }

        if (targetFrames.length === 0) {
          alert('Không có frame đích nào thỏa mãn (vật mốc B phải có box ở các frame đó)!');
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang tính toán…';

        try {
          const res = tgtTrack.transferStaticFromReference(refTrack, srcFrame, targetFrames);
          if (res.ok) {
            if (app?.history) app.history.push([tgtTrack.id]);
            await store.syncTrackToCvat(tgtTrack);
            await SP.bridge.call('refresh');
            app?.setStatus?.(`Đã căn chỉnh vật #${tgtId} sang ${res.count} frame theo mốc #${refId}`, 'ok');
            closeModal();
          } else {
            alert(`Lỗi tính toán: ${res.reason}`);
          }
        } catch (err) {
          alert(`Lỗi: ${err.message || err}`);
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Tính toán vị trí';
        }
      }
    }, 'Tính toán vị trí');

    const footer = h('div', {
      style: {
        padding: '10px 16px',
        borderTop: '1px solid #303030',
        display: 'flex',
        justifyContent: 'flex-end',
        gap: '8px',
        background: '#1f1f1f',
      }
    }, cancelBtn, submitBtn);

    card.append(header, body, footer);
    overlay.append(card);

    overlay.onclick = (e) => {
      if (e.target === overlay) closeModal();
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeModal();
      } else if (e.key === 'Enter' && !e.shiftKey) {
        if (document.activeElement !== cancelBtn) {
          e.stopPropagation();
          submitBtn.click();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    overlay._onKey = onKey;

    document.body.appendChild(overlay);
    modalEl = overlay;
  }

  function closeModal() {
    if (modalEl) {
      if (modalEl._onKey) window.removeEventListener('keydown', modalEl._onKey, true);
      modalEl.remove();
      modalEl = null;
    }
  }

  function toggleMode(initialTargetId) {
    if (modalEl) closeModal();
    else openModal(initialTargetId);
  }

  function isActive() {
    return modalEl !== null;
  }

  function handleObjectActivated(id) {
    if (!modalEl || id == null) return;
    // Nếu modal đang mở và người dùng đang chọn ô input nào đó, tự điền ID vào
    const active = document.activeElement;
    if (active && (active.placeholder?.includes('ID Mốc') || active.placeholder?.includes('ID Đích'))) {
      active.value = id;
    }
  }

  SP.staticTransfer = {
    openModal,
    closeModal,
    toggleMode,
    isActive,
    handleObjectActivated,
  };
})();
