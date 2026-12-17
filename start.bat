@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul || goto :missing_node
where corepack >nul 2>nul || goto :missing_corepack
if not exist "backend\.env" copy /Y "backend\.env.example" "backend\.env" >nul || goto :fail

if not exist "backend\node_modules\.bin\prisma.cmd" (
  pushd backend
  call corepack pnpm install --frozen-lockfile || goto :fail
  popd
)
if not exist "frontend\node_modules\.bin\next.cmd" (
  pushd frontend
  call corepack pnpm install --frozen-lockfile || goto :fail
  popd
)

for /f %%M in ('node backend\scripts\db-mode.js') do set "PUMPERP_DB_MODE=%%M"
if not defined PUMPERP_DB_MODE goto :fail
if "%PUMPERP_DB_MODE%"=="bundled" (
  node backend\scripts\wait-for-port.js 5434 1000 >nul 2>nul
  if errorlevel 1 start "PumpERP Database" /D "%~dp0backend" cmd /k "node scripts\db.js"
  node backend\scripts\wait-for-port.js 5434 60000 || goto :fail
)

pushd backend
call corepack pnpm exec prisma migrate deploy || goto :fail
node -e "new (require('@prisma/client').PrismaClient)()" >nul 2>nul
if errorlevel 1 call corepack pnpm generate || goto :fail
call corepack pnpm seed || goto :fail
popd

node backend\scripts\wait-for-port.js 4000 1000 >nul 2>nul
if errorlevel 1 start "PumpERP Backend :4000" /D "%~dp0backend" cmd /k "corepack pnpm dev"
node backend\scripts\wait-for-port.js 3001 1000 >nul 2>nul
if errorlevel 1 start "PumpERP Frontend :3001" /D "%~dp0frontend" cmd /k "corepack pnpm dev"

node backend\scripts\wait-for-port.js 4000 60000 || goto :fail
node backend\scripts\wait-for-port.js 3001 60000 || goto :fail
echo.
echo  Frontend : http://localhost:3001
echo  API docs : http://localhost:4000/api/docs
if exist "backend\setup-credentials.txt" echo  First login: backend\setup-credentials.txt
echo.
exit /b 0

:missing_node
echo Node.js is required to start PumpERP.
exit /b 1

:missing_corepack
echo Corepack is required to install and run PumpERP packages.
exit /b 1

:fail
echo Startup failed. Check the error above and the database, backend, or frontend window.
exit /b 1
