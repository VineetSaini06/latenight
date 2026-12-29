@echo off
title LateNightFun - type server password to publish stock
cd /d "E:\Streaming Platform"
echo.
echo ============================================================
echo  TYPE THE INTERSERVER ROOT PASSWORD IN THIS WINDOW
echo  Nothing will appear while you type. Then press Enter.
echo  If it asks again, type the same password and press Enter.
echo  Do not type the password in the chat.
echo  This copies videos saved on this computer to the live site.
echo ============================================================
echo.
powershell -ExecutionPolicy Bypass -File "E:\Streaming Platform\deploy\publish-stock.ps1" -Ip 162.35.122.83 -Domain latenight.fun
echo.
echo If the stock was published, you can close this window.
pause
