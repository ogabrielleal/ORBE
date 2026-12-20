$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

node scripts/init-env.mjs
if ($LASTEXITCODE -ne 0) { throw "Environment initialization failed." }

docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres keycloak
if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed." }

Write-Host 'Waiting for PostgreSQL...'
$PostgresReady = $false
for ($i = 0; $i -lt 60; $i++) {
  docker compose --env-file .env -f infra/docker/docker-compose.yml exec -T postgres pg_isready -U postgres -d orbe *> $null
  if ($LASTEXITCODE -eq 0) { $PostgresReady = $true; break }
  Start-Sleep -Seconds 2
}
if (-not $PostgresReady) { throw 'PostgreSQL did not become ready in time.' }

Write-Host 'Waiting for Keycloak...'
$KeycloakReady = $false
for ($i = 0; $i -lt 90; $i++) {
  try {
    $null = Invoke-WebRequest -Uri 'http://localhost:8080/realms/orbe/.well-known/openid-configuration' -TimeoutSec 3
    $KeycloakReady = $true
    break
  } catch {
    Start-Sleep -Seconds 2
  }
}
if (-not $KeycloakReady) { throw 'Keycloak did not become ready in time.' }

Write-Host 'Applying PostgreSQL foundation migration...'
pnpm db:migrate
if ($LASTEXITCODE -ne 0) { throw 'Database migration failed.' }

Write-Host 'Provisioning local Keycloak user and ORBE demo tenant...'
node scripts/bootstrap-dev.mjs
if ($LASTEXITCODE -ne 0) { throw 'Local bootstrap failed.' }

Write-Host 'Infrastructure is ready. Start applications with: pnpm dev'
