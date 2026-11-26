// register.js - Bộ điều phối đăng ký Content Scripts linh hoạt theo Origin của CVAT
// Tác giả: taquanglocit-tech

const CONTENT_SCRIPT_ID = 'cvat-3d-super-pro';
const BRIDGE_SCRIPT_ID = 'cvat-3d-super-pro-bridge';

const CONTENT_SCRIPT_FILES = [
  'src/core/icons.js',
  'src/core/ui.js',
  'src/core/geom.js',
  'src/core/iou3d.js',
  'src/core/api.js',
  'src/core/bridge.js',
  'src/core/zip.js',
  'src/core/pcd.js',
  'src/core/store.js',
  'src/core/frames.js',
  'src/core/views.js',
  'src/core/case1.js',
  'src/core/case2.js',
  'src/core/case3.js',
  'src/core/case4.js',
  'src/core/context-menu.js',
  'src/core/hud.js',
  'src/core/hotkeys.js',
  'src/core/static-transfer.js',
  'src/core/app.js',
  'src/core/interaction-tools.js',
];

function normalizeOrigin(raw) {
  const url = new URL(String(raw).trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ giao thức http:// hoặc https://');
  }
  return url.origin;
}

function originToPermission(origin) {
  return `${origin}/*`;
}

async function getOrigins() {
  const { origins } = await chrome.storage.local.get('origins');
  return Array.isArray(origins) ? origins : [];
}

async function syncContentScripts() {
  const origins = await getOrigins();
  const granted = [];
  for (const origin of origins) {
    if (await chrome.permissions.contains({ origins: [originToPermission(origin)] })) {
      granted.push(origin);
    }
  }

  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CONTENT_SCRIPT_ID, BRIDGE_SCRIPT_ID] });
  if (existing.length) {
    await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
  }
  if (!granted.length) return granted;

  const matches = [...new Set(granted.map(originToPermission))];
  await chrome.scripting.registerContentScripts([
    {
      id: CONTENT_SCRIPT_ID,
      matches,
      js: CONTENT_SCRIPT_FILES,
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
    {
      // Chạy trong ngữ cảnh trang (world: MAIN) để kết nối trực tiếp với window.cvatUI
      id: BRIDGE_SCRIPT_ID,
      matches,
      js: ['src/core/bridge-main.js'],
      world: 'MAIN',
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]);
  return granted;
}
