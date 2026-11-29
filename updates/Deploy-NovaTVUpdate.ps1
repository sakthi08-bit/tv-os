<#
.SYNOPSIS
Deploys or rolls back a NovaTV OS incremental update on an existing Raspberry Pi Zero 2 W over SSH/SCP.

.DESCRIPTION
Verifies the local NovaTV-Update.tar.gz SHA-256 checksum, uploads the lightweight update package
via SCP to the Raspberry Pi, runs updates/install-novatv-update.sh remotely (preserving Wi-Fi,
Bluetooth pairings, Jio remote mappings, user settings, and installed apps), and cleans up temporary files.

.EXAMPLE
.\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local

.EXAMPLE
.\Deploy-NovaTVUpdate.ps1 -PiHost novatv@192.168.1.50 -PackagePath C:\Downloads\NovaTV-Update.tar.gz

.EXAMPLE
.\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local -Rollback
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$PiHost,

    [string]$PackagePath = (Join-Path $PSScriptRoot "NovaTV-Update.tar.gz"),

    [int]$Port = 22,

    [string]$IdentityFile = "",

    [switch]$Rollback,

    [string]$Snapshot = "latest",

    [switch]$ListBackups
)

$ErrorActionPreference = "Stop"

function Show-Usage {
    Write-Host "NovaTV OS Windows PowerShell Updater (SSH/SCP)" -ForegroundColor Cyan
    Write-Host "Usage:"
    Write-Host "  .\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local [-PackagePath .\NovaTV-Update.tar.gz]"
    Write-Host "  .\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local -ListBackups"
    Write-Host "  .\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local -Rollback [-Snapshot latest]"
}

if ([string]::IsNullOrWhiteSpace($PiHost)) {
    $PiHost = Read-Host "Enter Raspberry Pi SSH target (e.g. novatv@novatv.local or novatv@192.168.1.50)"
    if ([string]::IsNullOrWhiteSpace($PiHost)) {
        Show-Usage
        exit 1
    }
}

foreach ($tool in @("ssh", "scp")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "OpenSSH client command '$tool' was not found. Enable 'OpenSSH Client' in Windows Optional Features."
    }
}

$SshBaseArgs = @("-p", "$Port", "-o", "ConnectTimeout=10")
$ScpBaseArgs = @("-P", "$Port", "-o", "ConnectTimeout=10")
if (-not [string]::IsNullOrWhiteSpace($IdentityFile)) {
    if (-not (Test-Path -LiteralPath $IdentityFile)) {
        throw "SSH identity file not found: $IdentityFile"
    }
    $SshBaseArgs += @("-i", $IdentityFile)
    $ScpBaseArgs += @("-i", $IdentityFile)
}

function Invoke-PiSsh {
    param(
        [string]$RemoteCommand,
        [switch]$AllocateTty
    )
    $args = @()
    if ($AllocateTty) {
        $args += "-t"
    }
    $args += $SshBaseArgs
    $args += @($PiHost, $RemoteCommand)
    & ssh @args
    if ($LASTEXITCODE -ne 0) {
        throw "SSH command failed with exit code ${LASTEXITCODE}: $RemoteCommand"
    }
}

if ($ListBackups) {
    Write-Host "Listing rollback snapshots on $PiHost..." -ForegroundColor Cyan
    Invoke-PiSsh -AllocateTty -RemoteCommand "sudo bash /opt/novatv-os/updates/install-novatv-update.sh --list-backups"
    exit 0
}

if ($Rollback) {
    if ($Snapshot -notmatch '^[A-Za-z0-9._-]+$') {
        throw "Invalid snapshot name '$Snapshot'."
    }
    Write-Host "Rolling back NovaTV OS on $PiHost (snapshot: $Snapshot)..." -ForegroundColor Yellow
    Invoke-PiSsh -AllocateTty -RemoteCommand "sudo bash /opt/novatv-os/updates/install-novatv-update.sh --rollback '$Snapshot'"
    exit 0
}

if (-not (Test-Path -LiteralPath $PackagePath)) {
    throw "Update package not found at '$PackagePath'."
}

$ResolvedPackage = (Resolve-Path -LiteralPath $PackagePath).Path
$PackageDir = Split-Path -Parent $ResolvedPackage
$PackageName = Split-Path -Leaf $ResolvedPackage
$ShaSidecar = "$ResolvedPackage.sha256"
$SumsSidecar = Join-Path $PackageDir "SHA256SUMS"

Write-Host "[1/4] Verifying local package SHA-256 checksum..." -ForegroundColor Cyan
$ActualHash = (Get-FileHash -LiteralPath $ResolvedPackage -Algorithm SHA256).Hash.ToLowerInvariant()
$ExpectedHash = $null

if (Test-Path -LiteralPath $ShaSidecar) {
    $line = (Get-Content -LiteralPath $ShaSidecar -First 1).Trim()
    if ($line -match '^([0-9a-fA-F]{64})\s+') {
        $ExpectedHash = $Matches[1].ToLowerInvariant()
    }
} elseif (Test-Path -LiteralPath $SumsSidecar) {
    $matchLine = Get-Content -LiteralPath $SumsSidecar | Where-Object { $_ -match "\s+\*?$([regex]::Escape($PackageName))$" } | Select-Object -First 1
    if ($matchLine -and $matchLine -match '^([0-9a-fA-F]{64})\s+') {
        $ExpectedHash = $Matches[1].ToLowerInvariant()
    }
}

if ($ExpectedHash) {
    if ($ActualHash -ne $ExpectedHash) {
        throw "Local checksum mismatch! Expected $ExpectedHash, got $ActualHash"
    }
    Write-Host "  SHA-256 verified: $ActualHash" -ForegroundColor Green
} else {
    Write-Host "  No local .sha256 sidecar found; bundle MANIFEST signature will be verified on the Pi." -ForegroundColor Yellow
}

$RemoteTmp = "/tmp/novatv-update-" + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Write-Host "[2/4] Uploading $PackageName to ${PiHost}:${RemoteTmp}..." -ForegroundColor Cyan

Invoke-PiSsh -RemoteCommand "mkdir -p '$RemoteTmp'"

try {
    $FilesToCopy = @($ResolvedPackage)
    if (Test-Path -LiteralPath $ShaSidecar) {
        $FilesToCopy += $ShaSidecar
    }
    $ScpArgs = @() + $ScpBaseArgs + $FilesToCopy + @("${PiHost}:${RemoteTmp}/")
    & scp @ScpArgs
    if ($LASTEXITCODE -ne 0) {
        throw "SCP upload failed with exit code $LASTEXITCODE"
    }

    Write-Host "[3/4] Running verified on-device installer (sudo)..." -ForegroundColor Cyan
    $InstallCmd = "tar -xzf '$RemoteTmp/$PackageName' -C '$RemoteTmp' NovaTV-Update/updates/install-novatv-update.sh && " +
                  "sudo bash '$RemoteTmp/NovaTV-Update/updates/install-novatv-update.sh' '$RemoteTmp/$PackageName'"
    Invoke-PiSsh -AllocateTty -RemoteCommand $InstallCmd
}
finally {
    Write-Host "[4/4] Cleaning up temporary files on $PiHost..." -ForegroundColor Cyan
    try {
        Invoke-PiSsh -RemoteCommand "rm -rf '$RemoteTmp'"
    } catch {
        Write-Warning "Failed to clean up ${RemoteTmp} on ${PiHost}: $_"
    }
}

Write-Host "NovaTV OS incremental update completed successfully on $PiHost!" -ForegroundColor Green
