@echo off
chcp 65001 > nul
title Regie - 30 telephones
cd /d "%~dp0"
node server.js
echo.
echo Le serveur s'est arrete. Appuie sur une touche pour fermer.
pause > nul
