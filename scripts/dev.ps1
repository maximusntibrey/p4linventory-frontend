# Run the frontend locally on Windows: installs deps if needed, copies .env, starts the Vite dev server.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path node_modules)) {
  npm ci
  if ($LASTEXITCODE -ne 0) { Write-Error 'npm ci failed'; exit $LASTEXITCODE }
}
# Optional: install the git pre-commit hooks (gitleaks secret scan). Needs: pip install pre-commit==4.7.0
if ((Get-Command pre-commit -ErrorAction SilentlyContinue) -and (Test-Path .git)) {
  pre-commit install
} else {
  Write-Warning 'pre-commit not installed or no .git folder: secret-scan hook skipped (see README, Secret scanning).'
}
npm run dev
