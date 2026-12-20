@echo off
chcp 65001 >nul
rem Undo the last published version (adds a revert commit; history stays).
setlocal
cd /d "%~dp0"
git log -1 --format="되돌릴 버전: %%s"
choice /m "이 버전을 되돌릴까요"
if errorlevel 2 exit /b 0
git revert --no-edit HEAD || exit /b 1
node scripts\public-check.mjs || exit /b 1
git push || exit /b 1
echo 되돌렸어요. 2~3분 뒤 이전 버전이 다시 올라가요.
