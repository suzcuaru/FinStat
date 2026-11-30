@echo off
rem FinFlow: back up the database before any change.
rem Output: backups\custom-<date>-<time>.db and backups\.env.<date>-<time>.bak
rem Set BACKUP_KEEP_DAYS to change how long local copies are kept (default 7, 0 = never delete).
setlocal
pushd "%~dp0.." || exit /b 1
where python >nul 2>nul
if errorlevel 1 (
    echo ERROR python not found, it is required for a consistent database backup.
    popd & exit /b 1
)
python scripts\backup.py
set "RESULT=%ERRORLEVEL%"
popd
exit /b %RESULT%
