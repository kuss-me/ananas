@echo off
cd /d "%~dp0"
echo ===================================
echo ANANAS 2.4 - Local development
echo ===================================
echo Installing dependencies...
call npm install
if errorlevel 1 goto failed
echo Running tests...
call npm test
if errorlevel 1 goto failed
echo Checking client JavaScript...
node --check public/app.js
if errorlevel 1 goto failed
echo Starting server...
echo Open http://127.0.0.1:3000/?dev=1
call npm run dev
pause
exit /b
:failed
echo Installation or tests failed
pause
