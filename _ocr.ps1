Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]

function Await($asyncOperation, $resultType) {
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  $netTask = $asTask.MakeGenericMethod($resultType).Invoke($null, @($asyncOperation))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$files = @("C:/Users/Admin/.gemini/antigravity/brain/773e584c-af47-4ad4-9322-71a8595f8300/.user_uploaded/media_1798823938923_cb58bb63.png","C:/Users/Admin/.gemini/antigravity/brain/773e584c-af47-4ad4-9322-71a8595f8300/.user_uploaded/media_1798823938929_a7571410.png","C:/Users/Admin/.gemini/antigravity/brain/773e584c-af47-4ad4-9322-71a8595f8300/.user_uploaded/media_1798823939938_37a38407.png")
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
foreach ($f in $files) {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  Write-Output "=== $(Split-Path $f -Leaf) ==="
  Write-Output $result.Text
}
