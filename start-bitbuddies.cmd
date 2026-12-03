@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1

where docker.exe >nul 2>&1
if errorlevel 1 (
    echo O Docker Desktop nao foi encontrado.
    goto failed
)

docker.exe info --format "{{.ServerVersion}}" >nul 2>&1
if errorlevel 1 (
    echo A iniciar o Docker Desktop...
    docker.exe desktop start --timeout 90
    if errorlevel 1 (
        echo Abre o Docker Desktop, aguarda que fique pronto e tenta de novo.
        goto failed
    )
)

if exist ".runtime\container-bridge\bitbuddies-backend.exe" (
    ".runtime\container-bridge\bitbuddies-backend.exe" docker start
) else (
    where cargo.exe >nul 2>&1
    if errorlevel 1 (
        echo Nao foi encontrado o executavel do BitBuddies nem o Cargo.
        goto failed
    )
    cargo.exe run --locked -- docker start
)
if errorlevel 1 (
    echo Nao foi possivel iniciar o BitBuddies.
    goto failed
)

if /i "%~1"=="/no-browser" goto success
set "START_URL="
for /f "tokens=1,2 delims=:" %%A in ('docker.exe container port bitbuddies 4747/tcp 2^>nul') do (
    if "%%A"=="127.0.0.1" set "START_URL=http://127.0.0.1:%%B/"
)
if not defined START_URL (
    echo O BitBuddies arrancou, mas nao foi encontrada a porta local para abrir o navegador.
    goto failed
)
start "" "%START_URL%"
if errorlevel 1 goto failed

:success
popd
exit /b 0

:failed
popd
if /i not "%~1"=="/no-browser" pause
exit /b 1
