param([string]$SenderEmail)
$ErrorActionPreference = "Stop"
$taskNodePath = (Get-Command node -ErrorAction Stop).Source
if ([string]::IsNullOrWhiteSpace($SenderEmail)) {
    $SenderEmail = Read-Host "Gmail or Google Workspace sender address"
}
Write-Host "Create an app password at https://myaccount.google.com/apppasswords"
Write-Host "Enable 2-Step Verification first. Keep the app password out of chat."
$taskAppPassword = Read-Host "Google app password (hidden)" -AsSecureString
$taskPasswordPointer = [IntPtr]::Zero
$taskExitCode = 1
try {
    $taskPasswordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskAppPassword)
    $taskPayload = @{ sender = $SenderEmail; password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPasswordPointer) } | ConvertTo-Json -Compress
    $taskPayload | & $taskNodePath (Join-Path $PSScriptRoot "configure-gmail.js")
    $taskExitCode = $LASTEXITCODE
} finally {
    if ($taskPasswordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPasswordPointer) }
    $taskAppPassword.Dispose()
    Remove-Variable taskPayload -ErrorAction SilentlyContinue
}
exit $taskExitCode
