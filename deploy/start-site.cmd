@echo off
title LateNightFun - type server password to start the site
echo.
echo ============================================================
echo  TYPE THE INTERSERVER ROOT PASSWORD IN THIS WINDOW
echo  Nothing will appear while you type. Then press Enter.
echo  This starts the live website again. It does not delete videos.
echo ============================================================
echo.
ssh -t -o StrictHostKeyChecking=accept-new root@162.35.122.83 "pm2 start velvet && pm2 status"
echo.
echo If pm2 shows velvet as online, the live site is starting.
pause
