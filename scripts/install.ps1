$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Resolve-Path (Join-Path $ScriptDir "..")
$LocalPackageJson = Join-Path $ProjectRoot "package.json"
$Package = if ($env:WELLAU_INSTALLER_PACKAGE) {
  $env:WELLAU_INSTALLER_PACKAGE
} elseif ($env:WELLAU_CODEX_PACKAGE) {
  $env:WELLAU_CODEX_PACKAGE
} elseif (Test-Path $LocalPackageJson) {
  $ProjectRoot.ProviderPath
} else {
  "@wellau/installer"
}
$KnownTargets = @("codex", "claude", "all")
$Target = "all"
$InstallArgs = $args
if ($args.Count -gt 0 -and $KnownTargets -contains $args[0]) {
  $Target = $args[0]
  $InstallArgs = @()
  if ($args.Count -gt 1) {
    $InstallArgs = $args[1..($args.Count - 1)]
  }
}
$NodeVersion = "v24.16.0"
$MinNodeMajor = 24
$NodeBaseUrl = "https://nodejs.org/dist/$NodeVersion"
$script:Step = 0
$script:TotalSteps = 3

function Write-Step($Message) {
  $script:Step += 1
  Write-Host ""
  Write-Host "[$script:Step/$script:TotalSteps] $Message" -ForegroundColor Cyan
}

function Write-Info($Message) {
  Write-Host "  - $Message" -ForegroundColor Yellow
}

function Write-Ok($Message) {
  Write-Host "  OK $Message" -ForegroundColor Green
}

function Throw-Error($Message) {
  Write-Host "Error: $Message" -ForegroundColor Red
  throw $Message
}

function Test-Command($Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Get-NodeMajor {
  try {
    return [int](node -p "process.versions.node.split('.')[0]")
  } catch {
    return 0
  }
}

function Test-NodeReady {
  return (Test-Command "node") -and (Test-Command "npm") -and ((Get-NodeMajor) -ge $MinNodeMajor)
}

function Update-ProcessPath {
  $MachinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$MachinePath;$UserPath"
}

function Wait-ForNode {
  param([int]$TimeoutSeconds = 180)

  $Deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $Deadline) {
    Update-ProcessPath
    if (Test-NodeReady) {
      Write-Ok "Node.js and npm are available"
      return
    }
    Write-Info "Waiting for Node.js/npm to appear in PATH..."
    Start-Sleep -Seconds 2
  }

  Throw-Error "Node.js was installed, but node/npm are still not available in PATH."
}

function Install-NodeOfficial {
  $Architecture = (Get-CimInstance Win32_OperatingSystem).OSArchitecture
  if ($Architecture -match "ARM") {
    $Arch = "arm64"
  } else {
    $Arch = "x64"
  }

  $Msi = "node-$NodeVersion-$Arch.msi"
  $Url = "$NodeBaseUrl/$Msi"
  $Installer = Join-Path $env:TEMP $Msi

  Write-Info "Downloading: $Url"
  Invoke-WebRequest -Uri $Url -OutFile $Installer

  Write-Info "Installing official Windows Node.js $NodeVersion. An admin prompt may appear."
  $Process = Start-Process msiexec.exe -ArgumentList "/i", "`"$Installer`"", "/qn", "/norestart" -Wait -PassThru -Verb RunAs
  if (($Process.ExitCode -ne 0) -and ($Process.ExitCode -ne 3010)) {
    Throw-Error "Node.js MSI install failed. Exit code: $($Process.ExitCode)"
  }

  Wait-ForNode
}

function Ensure-NodeAndNpm {
  Write-Step "Check Node.js and npm"

  if (Test-NodeReady) {
    Write-Ok "Node.js $(node --version)"
    Write-Ok "npm $(npm --version)"
    return
  }

  if (Test-Command "node") {
    Write-Info "Node.js $MinNodeMajor+ is required. Current version: $(node --version)"
  } else {
    Write-Info "Node.js/npm were not found"
  }

  Install-NodeOfficial

  if (-not (Test-NodeReady)) {
    Throw-Error "Node.js $MinNodeMajor+ is required. Current version: $(node --version)"
  }
}

Write-Host "Wellau Installer" -ForegroundColor Cyan
Write-Host "This script prepares Node.js/npm and the Wellau CLI, then runs 'wellau $Target install'." -ForegroundColor DarkGray

Ensure-NodeAndNpm

Write-Step "Install Wellau package"
Write-Ok "Node.js $(node --version)"
Write-Ok "npm $(npm --version)"

if (Test-Command "wellau") {
  Write-Ok "Found existing wellau command: $((Get-Command wellau).Source)"
  Write-Info "npm install -g will still run to ensure the requested package is used"
}

Write-Info "Installing package: $Package"
npm install -g $Package
if ($LASTEXITCODE -ne 0) {
  Throw-Error "npm install -g failed with exit code $LASTEXITCODE"
}
Write-Ok "Wellau package installed"

Write-Step "Run Wellau $Target install"
Write-Info "Running: wellau $Target install $InstallArgs"
wellau $Target install @InstallArgs
if ($LASTEXITCODE -ne 0) {
  Throw-Error "wellau $Target install failed with exit code $LASTEXITCODE"
}
