# Compiles the device bridges as 32-bit (x86) .NET Framework 4 console apps.
# Both vendor SDKs are 32-bit, so the bridges must be x86.
#   BiomaxBridge.exe - Biomax FK623Attend.dll (P/Invoke)
#   ZKBridge.exe     - ZKTeco Standalone SDK zkemkeeper.dll (COM, late bound)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw ".NET Framework 4 compiler not found at $csc" }

& $csc /nologo /platform:x86 /target:exe /optimize+ "/out:$here\BiomaxBridge.exe" "$here\BiomaxBridge.cs"
if ($LASTEXITCODE -ne 0) { throw "BiomaxBridge build failed" }
Write-Host "Built $here\BiomaxBridge.exe"

& $csc /nologo /platform:x86 /target:exe /optimize+ /reference:Microsoft.CSharp.dll /reference:System.Core.dll "/out:$here\ZKBridge.exe" "$here\ZKBridge.cs"
if ($LASTEXITCODE -ne 0) { throw "ZKBridge build failed" }
Write-Host "Built $here\ZKBridge.exe"
