@echo off
title LateNightFun - type server password here
cd /d "E:\Streaming Platform"
echo.
echo ============================================================
echo  TYPE THE INTERSERVER ROOT PASSWORD IN THIS WINDOW
echo  Nothing will appear while you type. Then press Enter.
echo  If it asks again, type the same password and press Enter.
echo  Do not type the password in the chat.
echo ============================================================
echo.
powershell -ExecutionPolicy Bypass -File "E:\Streaming Platform\deploy\deploy.ps1" -Ip 162.35.122.83 -Domain latenight.fun
echo.
echo If the site updated, you can close this window.
pause
