$ErrorActionPreference = "Stop"
$RepoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogFile = Join-Path $RepoDir "sync-git.log"
$Timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"

function Write-Log($msg) {
  Add-Content -Path $LogFile -Value "[$Timestamp] $msg" -Encoding UTF8
}

Set-Location $RepoDir

if (-not (Test-Path (Join-Path $RepoDir ".git"))) {
  Write-Log "ERRO: Esta pasta ainda nao e um repositorio Git. Rode 'git init' e configure o remote 'origin'."
  exit 1
}

try {
  Write-Log "Iniciando sincronizacao..."

  # Verifica se existe remote configurado
  $remotes = git remote 2>$null
  if (-not $remotes) {
    Write-Log "AVISO: Nenhum remote Git configurado. Configure com 'git remote add origin <URL>'."
    exit 0
  }

  # Atualiza do remoto antes de enviar
  git pull --rebase origin main 2>&1 | Out-Null

  # Verifica se ha mudancas para commitar
  $status = git status --porcelain
  if ($status) {
    git add planner-data.json index.html style.css script.js manifest.json
    $commitMsg = "sync: planner $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
    git commit -m $commitMsg 2>&1 | Out-Null
    git push origin main 2>&1 | Out-Null
    Write-Log "Sincronizacao concluida com commit e push."
  } else {
    Write-Log "Nenhuma alteracao local para enviar."
  }
} catch {
  Write-Log "ERRO na sincronizacao: $($_.Exception.Message)"
  exit 1
}
