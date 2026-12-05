@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PY="
python --version >nul 2>nul && set "PY=python"
if not defined PY (py -3 --version >nul 2>nul && set "PY=py -3")
if not defined PY (
  echo 未找到 Python，请先安装 Python 3.8 或更高版本：https://www.python.org/downloads/
  pause
  exit /b 1
)
rem 默认只读模式启动（仅浏览/搜索/收藏）；取消下一行 rem 并设置口令后可在页面设置中随时切换编辑
set "NAVESA_READONLY=1"
rem set "NAVESA_EDIT_KEY=请改成你自己的口令"
%PY% app.py
if errorlevel 1 pause
