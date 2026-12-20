@echo off
chcp 65001 >nul
rem Publish a new app version: test, build, check for private data, then push (GitHub Actions deploys).
rem Usage: 업데이트올리기.cmd 0.2.0 "새로 생긴 것 한 줄"
setlocal
cd /d "%~dp0"
if "%~1"=="" (echo 버전을 적어 주세요. 예: 업데이트올리기.cmd 0.2.0 "공지 화면 개선" & exit /b 1)
if "%~2"=="" (echo 새로 생긴 것을 한 줄로 적어 주세요. & exit /b 1)
node scripts\set-version.mjs "%~1" "%~2" || exit /b 1
call npm test || (echo [중단] 시험 실패 & exit /b 1)
call npm run build || (echo [중단] 빌드 실패 & exit /b 1)
git add -A
git commit -m "v%~1: %~2" || (echo [중단] 바뀐 것이 없음 & exit /b 1)
node scripts\public-check.mjs || (echo [중단] 공개되면 안 되는 내용이 있음. 커밋을 되돌리세요: git reset --soft HEAD~1 & exit /b 1)
git push || (echo [중단] 올리기 실패 & exit /b 1)
echo 올렸어요. 2~3분 뒤 사이트에 반영되고, 회원 앱은 다음에 열 때 저절로 새 버전으로 바뀌어요.
