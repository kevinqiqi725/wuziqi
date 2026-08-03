@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo =========================================
echo  糯米五子棋 P2P - 局域网服务器
echo =========================================
echo.
echo 请把下面显示的 IPv4 地址发给同一个 Wi-Fi 下的朋友：
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { 'http://' + $_.IPAddress + ':4173' }"
echo.
echo 如果 Windows 防火墙弹窗，请允许 Python 访问专用网络。
echo 关闭这个窗口即可停止服务器。
echo.

where python >nul 2>nul
if %errorlevel%==0 (
  python p2p_server.py
) else (
  py p2p_server.py
)

pause
