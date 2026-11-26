#!/usr/bin/env bash
# =====================================================================
# PointDriven 3D - Bo Cai Dat Tu Dong Cho CVAT (Linux / Docker Server)
# =====================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "====================================================================="
echo " PointDriven 3D - Installer (Linux / Bash)"
echo " Thu muc goc PointDriven: ${SCRIPT_DIR}"
echo "====================================================================="

# 1. Tu dong tim kiem thu muc cvat
CVAT_DIR=""

if [ -f "${SCRIPT_DIR}/../cvat/docker-compose.yml" ]; then
    CVAT_DIR="$(cd "${SCRIPT_DIR}/../cvat" && pwd)"
elif [ -f "${SCRIPT_DIR}/cvat/docker-compose.yml" ]; then
    CVAT_DIR="$(cd "${SCRIPT_DIR}/cvat" && pwd)"
elif [ -f "${SCRIPT_DIR}/../../cvat/docker-compose.yml" ]; then
    CVAT_DIR="$(cd "${SCRIPT_DIR}/../../cvat" && pwd)"
fi

if [ -z "${CVAT_DIR}" ]; then
    echo "[!] Khong tim thay thu muc cvat mac dinh."
    read -p "Vui long nhap duong dan den thu muc cvat tren may: " CVAT_DIR
    if [ ! -f "${CVAT_DIR}/docker-compose.yml" ]; then
        echo "[LOI] Khong tim thay docker-compose.yml tai ${CVAT_DIR}"
        exit 1
    fi
    CVAT_DIR="$(cd "${CVAT_DIR}" && pwd)"
fi

echo "[*] Thu muc CVAT xac nhan tai: ${CVAT_DIR}"

# 2. Kiem tra Node & npm
if ! command -v node >/dev/null 2>&1; then
    echo "[LOI] Node.js chua duoc cai dat. Vui long cai dat Node.js (v18+) tren server."
    exit 1
fi

# 3. Cai dat thu vien & Build
echo "[*] Cai dat thu vien npm va bien dich PointDriven bundle..."
cd "${SCRIPT_DIR}"
npm install
npm run build

if [ ! -f "${SCRIPT_DIR}/dist/point-driven.bundle.js" ]; then
    echo "[LOI] Khong tim thay file dist/point-driven.bundle.js sau khi build."
    exit 1
fi
echo "[OK] Build bundle thanh cong!"

# 4. Ghi de docker-compose.override.yml
OVERRIDE_FILE="${CVAT_DIR}/docker-compose.override.yml"
echo "[*] Tao file cau hinh override tai: ${OVERRIDE_FILE}"

cat <<EOF > "${OVERRIDE_FILE}"
services:
  cvat_ui:
    volumes:
      - "${SCRIPT_DIR}/dist/point-driven.bundle.js:/usr/share/nginx/html/assets/point-driven.bundle.js:ro"
EOF

# 5. Khoi dong lai cvat_ui
echo "[*] Khoi dong lai dich vu cvat_ui..."
cd "${CVAT_DIR}"
if command -v docker >/dev/null 2>&1; then
    docker compose up -d cvat_ui || echo "[!] Khong the khoi dong lai container tu dong, vui long chay: cd ${CVAT_DIR} && docker compose up -d cvat_ui"
fi

echo "====================================================================="
echo " HOAN TAT CAI DAT POINTDRIVEN 3D!"
echo " Truy cap http://localhost:8080 hoac IP server tren trinh duyet."
echo "====================================================================="
