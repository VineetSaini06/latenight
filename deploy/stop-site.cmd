@echo off
title LateNightFun - type server password to stop the site
echo.
echo ============================================================
echo  TYPE THE INTERSERVER ROOT PASSWORD IN THIS WINDOW
echo  Nothing will appear while you type. Then press Enter.
echo  This pauses the live website. It does not delete videos.
echo ============================================================
echo.
ssh -t -o StrictHostKeyChecking=accept-new root@162.35.122.83 "pm2 stop velvet && pm2 status"
echo.
echo If pm2 shows velvet as stopped, the live site is paused.
pause
