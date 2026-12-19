using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace BananaStudio;

internal sealed record WindowsUpdateResult(string Status, string? Version, string? Sequence, string? Publisher, string? PublisherName, string? Folder, string? Message, string? Code);

internal static class WindowsUpdate
{
    internal static async Task<WindowsUpdateResult> RunAsync(string command, string dataDirectory)
    {
        var root = AppContext.BaseDirectory;
        var start = new ProcessStartInfo(Path.Combine(root, "runtime", "node.exe"))
        {
            WorkingDirectory = Path.Combine(root, "workspace"), UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8
        };
        start.Environment.Clear();
        foreach (var key in new[] { "SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA" })
            if (Environment.GetEnvironmentVariable(key) is { } value) start.Environment[key] = value;
        start.ArgumentList.Add(Path.Combine(root, "workspace", "update-check.mjs"));
        start.ArgumentList.Add(command);
        start.ArgumentList.Add("--app-dir");
        start.ArgumentList.Add(root);
        start.ArgumentList.Add("--data-dir");
        start.ArgumentList.Add(dataDirectory);
        using var process = new Process { StartInfo = start };
        if (!process.Start()) return new WindowsUpdateResult("rejected", null, null, null, null, null, "The update checker could not start.", "unavailable");
        var output = process.StandardOutput.ReadToEndAsync();
        _ = process.StandardError.ReadToEndAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(10));
        try { await process.WaitForExitAsync(timeout.Token); }
        catch (OperationCanceledException)
        {
            try { process.Kill(true); } catch (InvalidOperationException) { }
            return new WindowsUpdateResult("rejected", null, null, null, null, null, "The update check timed out.", "unavailable");
        }
        WindowsUpdateResult? parsed = null;
        foreach (var line in (await output).Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            try
            {
                using var document = JsonDocument.Parse(line);
                var value = document.RootElement;
                if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.String) continue;
                string? Text(string name) => value.TryGetProperty(name, out var field) && field.ValueKind == JsonValueKind.String ? field.GetString() : null;
                parsed = new WindowsUpdateResult(Text("status")!, Text("version"), Text("sequence"), Text("publisher"), Text("publisherName"), Text("folder"), Text("message"), Text("code"));
            }
            catch (JsonException) { }
        }
        return parsed ?? new WindowsUpdateResult("rejected", null, null, null, null, null, "The update response could not be verified.", "rejected");
    }
}
