[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$printers = Get-CimInstance Win32_Printer | ForEach-Object {
    $p = $_
    $capDesc = @($p.CapabilityDescriptions)
    $papers = @($p.PrinterPaperNames)
    $hasColor = ($capDesc -contains 'Color') -or ($p.Capabilities -contains 2) -or ($p.Capabilities -contains 3)
    $hasDuplex = ($capDesc -contains 'Duplex') -or ($p.Capabilities -contains 4)
    [PSCustomObject]@{
        deviceId = $p.DeviceID
        name = $p.Name
        isDefault = [bool]$p.Default
        isOnline = (-not $p.WorkOffline) -and ($p.PrinterStatus -ne 7)
        supportsColor = [bool]$hasColor
        supportsDuplex = [bool]$hasDuplex
        supportedPapers = $papers
    }
}
$printers | ConvertTo-Json -Depth 3

