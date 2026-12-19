param(
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$Files
)

$ErrorActionPreference = 'Stop'
$format = 'yyyy-MM-ddTHH:mm:ss.fffZ'
$results = @()
foreach ($relative in $Files) {
    $candidate = [System.IO.Path]::GetFullPath((Join-Path $Root $relative))
    $rootPath = [System.IO.Path]::GetFullPath($Root).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
    if (-not $candidate.StartsWith($rootPath, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'File is outside the application directory.' }
    if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { throw 'File is missing.' }
    $signature = Get-AuthenticodeSignature -LiteralPath $candidate
    $certificate = $signature.SignerCertificate
    $timestamper = $signature.TimeStamperCertificate
    $publisherName = $null
    $subject = $null
    $thumbprint = $null
    $eku = @()
    $notBefore = $null
    $notAfter = $null
    if ($null -ne $certificate) {
        $subject = $certificate.Subject
        $publisherName = $certificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
        $thumbprint = $certificate.Thumbprint
        $eku = @($certificate.EnhancedKeyUsageList | ForEach-Object { $_.Value })
        $notBefore = $certificate.NotBefore.ToUniversalTime().ToString($format)
        $notAfter = $certificate.NotAfter.ToUniversalTime().ToString($format)
    }
    $timestamp = $null
    if ($null -ne $timestamper) { $timestamp = $timestamper.NotBefore.ToUniversalTime().ToString($format) }
    $results += [ordered]@{
        name = $relative.Replace('\', '/')
        status = $signature.Status.ToString()
        subject = $subject
        publisherName = $publisherName
        thumbprint = $thumbprint
        eku = $eku
        timestamped = ($null -ne $timestamper)
        timestamp = $timestamp
        notBefore = $notBefore
        notAfter = $notAfter
    }
}
ConvertTo-Json -InputObject @($results) -Compress -Depth 5
