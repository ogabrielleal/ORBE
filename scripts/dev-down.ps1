$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
docker compose --env-file .env -f infra/docker/docker-compose.yml down
