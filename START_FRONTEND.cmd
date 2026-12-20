@echo off
cd /d "%~dp0frontend"
if not exist node_modules (
  echo Installing FlowForge frontend dependencies...
  call npm install
)
echo Starting FlowForge Product Website & DAG Studio at http://localhost:5173
call npm run dev
