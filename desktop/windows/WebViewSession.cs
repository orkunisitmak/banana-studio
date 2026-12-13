namespace BananaStudio;

internal sealed class WebViewSession : IDisposable
{
    private const string LeaseName = ".banana-studio-webview-v1.lock";
    private const string ProfileName = "profile";
    private readonly DirectoryInfo folder;
    private readonly FileStream lease;
    internal string Profile { get; }

    internal WebViewSession(string dataDirectory)
    {
        if (!Path.IsPathFullyQualified(dataDirectory)) throw new IOException("Missing local data directory.");
        RequirePlainDirectory(new DirectoryInfo(dataDirectory), create: true);
        var root = new DirectoryInfo(Path.Combine(dataDirectory, "webview-sessions"));
        RequirePlainDirectory(root, create: true);

        var id = Guid.NewGuid();
        folder = new DirectoryInfo(Path.Combine(root.FullName, id.ToString()));
        RequirePlainDirectory(folder, create: true);
        if (folder.EnumerateFileSystemInfos().Any()) throw new IOException("Session directory already in use.");
        Profile = Path.Combine(folder.FullName, ProfileName);
        // Unlike the Local instance mutex, this lease excludes hosts in other Windows sessions.
        // Keep it outside the browser's profile so a failed cleanup leaves the marker intact.
        lease = new FileStream(Path.Combine(folder.FullName, LeaseName), FileMode.CreateNew, FileAccess.Write, FileShare.None);
        try
        {
            Span<byte> marker = stackalloc byte[16];
            id.TryWriteBytes(marker);
            lease.Write(marker);
            lease.Flush();
        }
        catch { lease.Dispose(); throw; }
    }

    internal bool OwnsProfile(string userDataFolder) =>
        Path.IsPathFullyQualified(userDataFolder) &&
        string.Equals(Path.TrimEndingDirectorySeparator(Path.GetFullPath(userDataFolder)), Profile, StringComparison.OrdinalIgnoreCase);

    // Walking old browser caches can take much longer than creating a fresh profile.
    // Run off the UI thread; cleanup is not a prerequisite for opening the workspace.
    internal void ReclaimAbandoned()
    {
        var root = folder.Parent!;
        try
        {
            RequirePlainDirectory(root);
            foreach (var candidate in root.EnumerateDirectories())
                if (candidate.Name != folder.Name) TryReclaim(candidate);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // The cache root may have disappeared or become unreadable during cleanup.
        }
    }

    private static void RequirePlainDirectory(DirectoryInfo directory, bool create = false)
    {
        if (directory.Parent is { } parent) RequirePlainDirectory(parent);
        if (create) directory.Create();
        if ((File.GetAttributes(directory.FullName) & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
            throw new IOException("Unsafe browser session directory.");
    }

    private static bool ContainsLink(DirectoryInfo profile)
    {
        var pending = new Stack<DirectoryInfo>();
        pending.Push(profile);
        while (pending.TryPop(out var directory))
        {
            foreach (var child in directory.EnumerateFileSystemInfos())
            {
                if ((child.Attributes & FileAttributes.ReparsePoint) != 0) return true;
                if (child is DirectoryInfo subdirectory) pending.Push(subdirectory);
            }
        }
        return false;
    }

    private static void TryReclaim(DirectoryInfo candidate)
    {
        // A GUID alone proves neither ownership nor inactivity. Leave legacy profiles alone.
        if (!Guid.TryParseExact(candidate.Name, "D", out var id) || id.ToString() != candidate.Name) return;
        try
        {
            RequirePlainDirectory(candidate);
            var file = new FileInfo(Path.Combine(candidate.FullName, LeaseName));
            if (!file.Exists || (file.Attributes & FileAttributes.ReparsePoint) != 0) return;
            using (var claim = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                Span<byte> marker = stackalloc byte[16];
                if (claim.Length != marker.Length) return;
                claim.ReadExactly(marker);
                if (new Guid(marker) != id) return;
                DirectoryInfo? profile = null;
                foreach (var entry in candidate.EnumerateFileSystemInfos())
                {
                    if ((entry.Attributes & FileAttributes.ReparsePoint) != 0) return;
                    if (entry.Name == LeaseName) continue;
                    if (entry.Name != ProfileName || entry is not DirectoryInfo child) return;
                    profile = child;
                }
                if (profile != null && !ContainsLink(profile)) profile.Delete(recursive: true);
                else if (profile != null) return;
            }
            file.Delete();
            candidate.Delete();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // An active lease, missing marker, or browser files still in use: leave for a later launch.
        }
    }

    public void Dispose()
    {
        lease.Dispose();
        TryReclaim(folder);
    }

    internal static void Test(string directory)
    {
        static string Seed(string profile)
        {
            var cache = Directory.CreateDirectory(Path.Combine(profile, "Cache"));
            var file = Path.Combine(cache.FullName, "data");
            File.WriteAllText(file, "synthetic");
            return file;
        }
        using var live = new WebViewSession(directory);
        var active = Seed(live.Profile);
        var root = live.folder.Parent!;
        var abandoned = new WebViewSession(directory);
        var pending = Seed(abandoned.Profile);
        abandoned.lease.Dispose(); // Simulate a crashed host: handle released without normal cleanup.
        var legacy = Seed(Path.Combine(root.FullName, Guid.NewGuid().ToString(), ProfileName));
        var foreign = root.CreateSubdirectory(Guid.NewGuid().ToString());
        File.WriteAllBytes(Path.Combine(foreign.FullName, LeaseName), Guid.NewGuid().ToByteArray());
        var unrelated = Seed(Path.Combine(foreign.FullName, ProfileName));
        var workspace = Directory.CreateDirectory(Path.Combine(directory, "workspace"));
        var saved = Seed(Path.Combine(workspace.FullName, ProfileName));
        var alias = Guid.NewGuid();
        File.WriteAllBytes(Path.Combine(workspace.FullName, LeaseName), alias.ToByteArray());
        var link = Path.Combine(root.FullName, alias.ToString());
        try { Directory.CreateSymbolicLink(link, workspace.FullName); }
        catch (IOException error) when ((error.HResult & 0xffff) == 1314) { /* No symlink privilege. */ }
        catch (UnauthorizedAccessException) { /* No symlink privilege. */ }
        string closed;
        using (var next = new WebViewSession(directory))
        {
            closed = Seed(next.Profile);
            if (!next.OwnsProfile(next.Profile + Path.DirectorySeparatorChar) || next.OwnsProfile(live.Profile) ||
                next.OwnsProfile(workspace.FullName)) throw new InvalidOperationException("Session isolation test failed.");
            using (new FileStream(pending, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                next.ReclaimAbandoned();
                if (!File.Exists(pending)) throw new InvalidOperationException("Browser cache still in use.");
            }
            next.ReclaimAbandoned();
            if (Directory.Exists(abandoned.folder.FullName) || !File.Exists(active) || !File.Exists(legacy) ||
                !File.Exists(unrelated) || !File.Exists(saved)) throw new InvalidOperationException("Session recovery test failed.");
        }
        if (File.Exists(closed) || !File.Exists(active)) throw new InvalidOperationException("Session close test failed.");
    }
}
