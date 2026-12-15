@echo off
cd /d "%~dp0"
"%LOCALAPPDATA%\Gradle\gradle-8.9\bin\gradle" assembleDebug --console=plain %*
echo.
if exist app\build\outputs\apk\debug\app-debug.apk echo APK: app\build\outputs\apk\debug\app-debug.apk
pause
