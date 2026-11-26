@echo off
setlocal enabledelayedexpansion

echo =====================================================================
echo  PointDriven 3D - Bo Cai Dat Tu Dong Cho CVAT (Windows)
echo =====================================================================
echo.

:: 1. Kiem tra thu muc goc cua PointDriven
set "POINTDRIVEN_DIR=%~dp0"
:: Bo dau gach cheo cuoi cung neu co
if "%POINTDRIVEN_DIR:~-1%"=="\" set "POINTDRIVEN_DIR=%POINTDRIVEN_DIR:~0,-1%"

echo [*] Thu muc PointDriven: %POINTDRIVEN_DIR%

:: 2. Tu dong tim kiem thu muc CVAT
set "CVAT_DIR="

if exist "%POINTDRIVEN_DIR%\..\cvat\docker-compose.yml" (
    set "CVAT_DIR=%POINTDRIVEN_DIR%\..\cvat"
) else if exist "%POINTDRIVEN_DIR%\cvat\docker-compose.yml" (
    set "CVAT_DIR=%POINTDRIVEN_DIR%\cvat"
) else if exist "%POINTDRIVEN_DIR%\..\..\cvat\docker-compose.yml" (
    set "CVAT_DIR=%POINTDRIVEN_DIR%\..\..\cvat"
)

if "%CVAT_DIR%"=="" (
    echo [!] Khong tu dong tim thay thu muc CVAT (chua docker-compose.yml).
    set /p "CVAT_DIR=Nhap duong dan den thu muc cvat tren may cua ban: "
)

:: Lay duong dan tuyet doi cua CVAT
pushd "%CVAT_DIR%" 2>nul
if errorlevel 1 (
    echo [LOI] Duong dan thu muc CVAT khong hop le: %CVAT_DIR%
    pause
    exit /b 1
)
set "CVAT_DIR=%CD%"
popd

echo [*] Thu muc CVAT xac nhan tai: %CVAT_DIR%
echo.

:: 3. Kiem tra Node.js va npm
echo [*] Kiem tra moi truong Node.js...
where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] May cua ban chua cai dat Node.js. Vui long cai dat Node.js (v18+) roi chay lai.
    pause
    exit /b 1
)

:: 4. Cai dat dependencies & Build bundle
echo [*] Dang cai dat thu vien va build PointDriven (Webpack 5 + TypeScript)...
cd /d "%POINTDRIVEN_DIR%"
call npm install
if errorlevel 1 (
    echo [LOI] Khong the cai dat cac goi npm dependencies.
    pause
    exit /b 1
)

call npm run build
if errorlevel 1 (
    echo [LOI] Qua trinh build PointDriven that bai. Vui long kiem tra lai ma nguon.
    pause
    exit /b 1
)

if not exist "%POINTDRIVEN_DIR%\dist\point-driven.bundle.js" (
    echo [LOI] Khong tim thay file dist\point-driven.bundle.js sau khi build.
    pause
    exit /b 1
)
echo [OK] Build bundle thanh cong!
echo.

:: 5. Tao docker-compose.override.yml tu dong cho CVAT
echo [*] Cau hinh docker-compose.override.yml cho CVAT...

set "OVERRIDE_FILE=%CVAT_DIR%\docker-compose.override.yml"
set "DIST_BUNDLE=%POINTDRIVEN_DIR%\dist\point-driven.bundle.js"

:: Chuyen dau \ thanh / cho phu hop voi Docker Compose tren ca Windows va Linux
set "DIST_BUNDLE_DOCKER=%DIST_BUNDLE:\=/%"

(
echo services:
echo   cvat_ui:
echo     volumes:
echo       - "%DIST_BUNDLE_DOCKER%:/usr/share/nginx/html/assets/point-driven.bundle.js:ro"
) > "%OVERRIDE_FILE%"

echo [OK] Da tao cau hinh override tai: %OVERRIDE_FILE%
echo.

:: 6. Khoi dong lai container cvat_ui
echo [*] Khoi dong lai dich vu cvat_ui...
cd /d "%CVAT_DIR%"
docker compose up -d cvat_ui
if errorlevel 1 (
    echo [!] Khong the khoi dong lai cvat_ui bang docker compose.
    echo     Ban hay thu chay thu cong: cd "%CVAT_DIR%" ^&^& docker compose up -d cvat_ui
) else (
    echo.
    echo =====================================================================
    echo  HOAN TAT CAI DAT POINTDRIVEN 3D!
    echo  Mo trinh duyet vao http://localhost:8080 (hoac IP server)
    echo  Bam Alt+P hoac click vao nut o goc duoi trai de mo giao dien.
    echo =====================================================================
)

pause
