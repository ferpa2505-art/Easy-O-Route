# IA Barata de Verdade - atalhos claude-eco, claude-rap, claude-all (Windows)
$ErrorActionPreference = 'Stop'
$dest   = Join-Path $env:USERPROFILE 'omniroute-atalhos'
$keyDir = Join-Path $env:USERPROFILE '.omniroute'
New-Item -ItemType Directory -Force -Path $dest, $keyDir | Out-Null

Write-Host ''
Write-Host ' Cria 3 atalhos que ligam o Claude Code aos seus combos do OmniRoute:'
Write-Host '   claude-eco -> combo economico (uso geral gastando o minimo)'
Write-Host '   claude-rap -> combo rapido    (tarefas curtas, so gratuitos)'
Write-Host '   claude-all -> combo melhores  (projetos de codigo)'
Write-Host ' O comando "claude" normal continua indo direto para a Anthropic.'
Write-Host ''
$sec = Read-Host ' Cole a chave de API do OmniRoute (NORMAL, nao a manage). Ela nao aparece' -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if ([string]::IsNullOrWhiteSpace($key)) { Write-Host 'Nenhuma chave digitada.'; exit 1 }

$map = [ordered]@{ eco = 'economico'; rap = 'rapido'; all = 'melhores' }
foreach ($a in $map.Keys) {
  $combo = $map[$a]
  [IO.File]::WriteAllText((Join-Path $keyDir "claude-$a.key"), $key.Trim())
  $vars = 'ANTHROPIC_MODEL','ANTHROPIC_DEFAULT_OPUS_MODEL','ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_HAIKU_MODEL','ANTHROPIC_SMALL_FAST_MODEL','CLAUDE_CODE_SUBAGENT_MODEL'
  $lines = @('@echo off','setlocal',
    "set `"KEYFILE=%USERPROFILE%\.omniroute\claude-$a.key`"",
    'set /p ANTHROPIC_AUTH_TOKEN=<"%KEYFILE%"',
    'set "ANTHROPIC_API_KEY="',
    'set "ANTHROPIC_BASE_URL=http://localhost:20128"')
  $lines += $vars | ForEach-Object { "set `"$_=combo/$combo`"" }
  $lines += 'set "CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000"'
  $lines += 'if exist "%USERPROFILE%\.local\bin\claude.exe" ("%USERPROFILE%\.local\bin\claude.exe" %*) else (claude %*)'
  $lines += 'endlocal'
  [IO.File]::WriteAllText((Join-Path $dest "claude-$a.cmd"), ($lines -join "`r`n") + "`r`n")
  Write-Host "  criado: $dest\claude-$a.cmd"
}
$key = $null

$p = [Environment]::GetEnvironmentVariable('Path','User'); if (-not $p) { $p = '' }
if (($p -split ';') -notcontains $dest) {
  [Environment]::SetEnvironmentVariable('Path', (($p.TrimEnd(';') + ';' + $dest).TrimStart(';')), 'User')
  Write-Host '  PATH do usuario atualizado.'
}
Write-Host ''
Write-Host ' Pronto. FECHE e ABRA o terminal e teste:  claude-eco -p "Responda apenas: ok"'
Write-Host ' Sem /v1 no endereco do Claude Code. O OmniRoute precisa estar ligado.'
