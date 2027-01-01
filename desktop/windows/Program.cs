using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Text.Json;
using System.Runtime.InteropServices;
using System.Windows.Forms.Automation;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BananaStudio;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Contains("--test-vault")) { try { KeyVault.Test(); return 0; } catch { return 1; } }
        if (args.Contains("--test-window-placement")) { try { WindowPlacement.Test(); return 0; } catch { return 1; } }
        if (args.Contains("--test-startup-surface")) { try { StartupSurface.Test(); return 0; } catch { return 1; } }
        if (args.Contains("--test-updater")) { try { Updater.Test(); return 0; } catch { return 1; } }
        if (args.Length == 3 && args[0] == "--test-update-manifest") { try { Updater.TestManifest(args[1], args[2]); return 0; } catch { return 1; } }
        if (args.Length == 4 && args[0] == "--apply-update") { ApplicationConfiguration.Initialize(); return Updater.RunApply(args[1], args[2], args[3]); }
        Updater.ReportHealthWhenReady(args);
        ApplicationConfiguration.Initialize();
        using var instance = new Mutex(true, "Local\\BananaStudio.Workspace", out var first);
        if (!first)
        {
            if (!ActivateExistingWindow()) MessageBox.Show("Banana Studio is already running. Open its existing window.", "Banana Studio");
            return 0;
        }
        Application.Run(new StudioWindow());
        return 0;
    }
    private static bool ActivateExistingWindow()
    {
        using var current = Process.GetCurrentProcess();
        foreach (var other in Process.GetProcessesByName(current.ProcessName))
        {
            using (other)
            {
                var window = other.MainWindowHandle;
                if (other.Id == current.Id || window == IntPtr.Zero) continue;
                // SW_RESTORE keeps the window's maximized state.
                if (IsIconic(window)) ShowWindowAsync(window, 9);
                return SetForegroundWindow(GetLastActivePopup(window));
            }
        }
        return false;
    }
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetLastActivePopup(IntPtr window);
}

internal sealed class StudioWindow : Form
{
    private readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Prizma.Background };
    private readonly WorkspaceProcess workspace = new();
    private Uri? origin;
    private WebViewSession? session;
    private bool closed;
    private Rectangle normalWindowBounds;
    private bool placementReady;
    private bool fullscreenTransition;
    private bool updateInProgress;
    private bool healthReported;
    private FormWindowState lastVisibleState = FormWindowState.Normal;
    private readonly StartupSurface status = new() { Dock = DockStyle.Fill };

    internal StudioWindow()
    {
        Text = "Banana Studio"; Width = 1400; Height = 900; MinimumSize = new Size(760, 560);
        StartPosition = FormStartPosition.CenterScreen; BackColor = Prizma.Background;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        HandleCreated += (_, _) => Prizma.UseDarkTitleBar(Handle);
        var menu = new MenuStrip { BackColor = BackColor, ForeColor = Prizma.Text, Renderer = new ToolStripProfessionalRenderer(new PrizmaMenuColors()) };
        var file = new ToolStripMenuItem("File");
        var keyItem = new ToolStripMenuItem("Provider API Keys…", null, async (_, _) => await ShowKeys()) { ShortcutKeys = Keys.Control | Keys.Oemcomma, ShortcutKeyDisplayString = "Ctrl+," };
        file.DropDownItems.Add(keyItem);
        file.DropDownItems.Add("Open Local Data Folder", null, (_, _) => OpenDataFolder());
        file.DropDownItems.Add("Check for Updates…", null, async (_, _) => await CheckForUpdates());
        file.DropDownItems.Add("Exit", null, (_, _) => Close());
        var view = new ToolStripMenuItem("View");
        view.DropDownItems.Add("Full Screen (F11, Esc to exit)", null, (_, _) => ToggleFullScreen());
        foreach (var item in file.DropDownItems.Cast<ToolStripItem>().Concat(view.DropDownItems.Cast<ToolStripItem>())) item.ForeColor = Prizma.Text;
        menu.Items.Add(file); menu.Items.Add(view); MainMenuStrip = menu;
        // The first control is frontmost: the launch surface covers the empty browser until it loads.
        Controls.Add(status); Controls.Add(web); Controls.Add(menu);
        Shown += async (_, _) =>
        {
            var placement = WindowPlacement.Load(WorkspaceProcess.DataDirectory);
            ApplyWindowBounds(placement?.Bounds ?? Bounds);
            placementReady = true; CaptureNormalWindowBounds();
            // Maximize after capturing, so un-maximizing returns to the saved size.
            if (placement?.Maximized == true) WindowState = FormWindowState.Maximized;
            await StartWorkspace();
        };
        LocationChanged += (_, _) => CaptureNormalWindowBounds();
        SizeChanged += (_, _) =>
        {
            if (WindowState != FormWindowState.Minimized) lastVisibleState = WindowState;
            CaptureNormalWindowBounds();
        };
        DpiChanged += (_, _) => { if (placementReady) BeginInvoke(KeepWindowReachable); };
        FormClosing += (_, _) =>
        {
            CaptureNormalWindowBounds();
            var fullScreen = FormBorderStyle == FormBorderStyle.None;
            var maximized = (fullScreen ? previousState : lastVisibleState) == FormWindowState.Maximized;
            if (placementReady) WindowPlacement.Save(WorkspaceProcess.DataDirectory, normalWindowBounds, maximized);
        };
        FormClosed += (_, _) =>
        {
            closed = true;
            try { workspace.Dispose(); }
            finally
            {
                try { web.Dispose(); }
                finally { session?.Dispose(); }
            }
        };
        workspace.Failed += () =>
        {
            // Process.Exited runs off the UI thread and can race handle destruction.
            try { BeginInvoke(() => ShowFailure("The local workspace stopped. Reopen Banana Studio. Your saved gallery is kept on this PC.")); }
            catch (InvalidOperationException) when (!IsHandleCreated) { }
        };
    }
    private void CaptureNormalWindowBounds()
    {
        if (!placementReady || fullscreenTransition || FormBorderStyle == FormBorderStyle.None) return;
        var state = WindowState;
        if (state == FormWindowState.Minimized) return;
        normalWindowBounds = WindowPlacement.NormalBounds(state == FormWindowState.Maximized, Bounds, RestoreBounds, normalWindowBounds);
    }
    private void ApplyWindowBounds(Rectangle bounds)
    {
        var fitted = WindowPlacement.Constrain(bounds, Screen.AllScreens.OrderByDescending(screen => screen.Primary).Select(screen => screen.WorkingArea).ToArray(), new Size(760, 560));
        MinimumSize = new Size(Math.Min(760, fitted.Width), Math.Min(560, fitted.Height));
        Bounds = fitted;
    }
    private void KeepWindowReachable()
    {
        if (IsDisposed || !placementReady || FormBorderStyle == FormBorderStyle.None || WindowState != FormWindowState.Normal) return;
        ApplyWindowBounds(Bounds); CaptureNormalWindowBounds();
    }
    protected override void WndProc(ref Message message)
    {
        base.WndProc(ref message);
        // WM_DISPLAYCHANGE also covers a disconnected external monitor.
        if (message.Msg == 0x007E && placementReady && IsHandleCreated && !IsDisposed) BeginInvoke(KeepWindowReachable);
    }
    private sealed class PrizmaMenuColors : ProfessionalColorTable
    {
        private static Color Background => Prizma.Panel;
        public override Color ToolStripDropDownBackground => Background;
        public override Color ImageMarginGradientBegin => Background;
        public override Color ImageMarginGradientMiddle => Background;
        public override Color ImageMarginGradientEnd => Background;
        public override Color MenuItemSelected => Prizma.Selected;
        public override Color MenuItemSelectedGradientBegin => MenuItemSelected;
        public override Color MenuItemSelectedGradientEnd => MenuItemSelected;
        public override Color MenuItemPressedGradientBegin => MenuItemSelected;
        public override Color MenuItemPressedGradientMiddle => MenuItemSelected;
        public override Color MenuItemPressedGradientEnd => MenuItemSelected;
        public override Color MenuBorder => Prizma.Line;
        public override Color MenuItemBorder => MenuBorder;
    }
    private bool Local(string? value) => Uri.TryCreate(value, UriKind.Absolute, out var uri) && origin != null && uri.Scheme == origin.Scheme && uri.Host == origin.Host && uri.Port == origin.Port;
    /// <summary>
    /// Opens an external https URL in the default browser. Only https URLs without user info are allowed.
    /// Shows a warning message if the URL cannot be opened.
    /// </summary>
    private void OpenExternal(string url) { if (Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == "https" && string.IsNullOrEmpty(uri.UserInfo)) OpenWithShell(uri.AbsoluteUri, "The link could not be opened. Check that a default web browser is set in Windows Settings."); }
    /// <summary>
    /// Creates the local data folder if it does not exist yet, then opens it in Windows Explorer.
    /// Shows a warning with the folder path if it cannot be opened.
    /// </summary>
    private void OpenDataFolder()
    {
        try { Directory.CreateDirectory(WorkspaceProcess.DataDirectory); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { }
        OpenWithShell(WorkspaceProcess.DataDirectory, "The local data folder could not be opened. It is at " + WorkspaceProcess.DataDirectory + ".");
    }
    /// <summary>
    /// Attempts to open a file or folder using the Windows shell. Shows a failure message if the shell cannot handle the target.
    /// </summary>
    private void OpenWithShell(string target, string failure)
    {
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true })?.Dispose(); }
        catch (Exception error) when (error is System.ComponentModel.Win32Exception or IOException or InvalidOperationException) { MessageBox.Show(this, failure, "Banana Studio", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }
    private async Task CheckForUpdates()
    {
        var publicKey = Updater.PublicKey;
        var current = Updater.CurrentVersion;
        if (publicKey == null || current == null || updateInProgress) { if (!updateInProgress) OpenExternal(Updater.ReleasesPage); return; }
        updateInProgress = true;
        try
        {
            using var checking = new CancellationTokenSource(TimeSpan.FromMinutes(1));
            var update = await Updater.Check(publicKey, current, checking.Token);
            if (update == null) { MessageBox.Show(this, $"Banana Studio {current} is the latest version.", "Check for Updates"); return; }
            if (MessageBox.Show(this, $"Banana Studio {update.Version} is available. You have {current}.\n\nInstall it now? Let running jobs finish first. The app closes, updates and reopens. Your gallery and keys are kept.", "Check for Updates", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            status.ShowProgress($"Downloading and verifying Banana Studio {update.Version}…");
            using var downloading = new CancellationTokenSource(TimeSpan.FromMinutes(20));
            var stage = await Updater.Prepare(update, publicKey, downloading.Token);
            try { Updater.StartApply(stage); } catch { Updater.DiscardStage(stage); throw; }
            Close();
        }
        catch (Exception error) when (error is HttpRequestException or IOException or InvalidDataException or OperationCanceledException or System.Text.Json.JsonException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            status.EndProgress();
            if (MessageBox.Show(this, "The update could not be completed, and nothing was changed. " + error.Message + "\n\nOpen the releases page to download it manually?", "Check for Updates", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes) OpenExternal(Updater.ReleasesPage);
        }
        finally { updateInProgress = false; }
    }

    // Only a loaded workspace page proves an update works; a started server alone does not.
    // NavigationCompleted fires for every navigation, so this runs once.
    private void ReportWorkspaceOpened()
    {
        if (healthReported) return;
        healthReported = true;
        _ = Task.Run(async () =>
        {
            await Updater.ReportHealthy();
            // The updater still runs from its stage until it has seen the marker.
            await Task.Delay(TimeSpan.FromSeconds(30));
            Updater.CleanFinishedStages();
        });
    }

    private void ShowFailure(string message) { if (!closed) status.ShowFailure(message); }
    private async Task StartWorkspace()
    {
        try
        {
            // A fresh browser profile matches the Mac shell's nonpersistent session.
            // Durable user data lives in the shared SQLite workspace, never here.
            session = new WebViewSession(WorkspaceProcess.DataDirectory);
            _ = Task.Run(session.ReclaimAbandoned);
            var environment = await CoreWebView2Environment.CreateAsync(null, session.Profile);
            if (closed) return;
            // WebView2 policy or environment overrides can redirect the requested folder.
            if (!session.OwnsProfile(environment.UserDataFolder))
            {
                ShowFailure("WebView2 redirected the browser profile. Banana Studio requires a separate local profile for each session.");
                return;
            }
            await web.EnsureCoreWebView2Async(environment);
            if (closed) return;
            var core = web.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Dark;
            core.NavigationStarting += (_, args) => { if (Local(args.Uri) || args.Uri == "about:blank" || (args.Uri.StartsWith("blob:") && Local(core.Source))) return; args.Cancel = true; if (args.IsUserInitiated) OpenExternal(args.Uri); };
            core.NewWindowRequested += (_, args) => { args.Handled = true; if (args.IsUserInitiated) OpenExternal(args.Uri); };
            core.PermissionRequested += (_, args) => { args.State = CoreWebView2PermissionState.Deny; };
            core.WebMessageReceived += async (_, args) =>
            {
                if (closed || !Local(args.Source)) return;
                string? action;
                try
                {
                    using var value = JsonDocument.Parse(args.WebMessageAsJson);
                    if (value.RootElement.ValueKind != JsonValueKind.Object ||
                        !value.RootElement.TryGetProperty("action", out var command) || command.ValueKind != JsonValueKind.String) return;
                    action = command.GetString();
                }
                catch (JsonException) { return; }
                if (action is not ("keys" or "lock")) return;
                // Do not dispose WebView2 or enter a modal loop inside its callback.
                await Task.Yield();
                if (closed || !Local(core.Source)) return;
                if (action == "keys") await ShowKeys();
                else Close();
            };
            core.DownloadStarting += (_, args) =>
            {
                var uri = args.DownloadOperation.Uri;
                if (!Local(uri) && !(uri.StartsWith("blob:") && Local(core.Source))) { args.Cancel = true; return; }
                using var save = new SaveFileDialog { FileName = Path.GetFileName(args.ResultFilePath), OverwritePrompt = true };
                if (save.ShowDialog(this) == DialogResult.OK) { args.ResultFilePath = save.FileName; args.Handled = true; } else args.Cancel = true;
            };
            web.KeyDown += (_, args) =>
            {
                if (args.KeyCode == Keys.F11) { args.Handled = args.SuppressKeyPress = true; BeginInvoke(ToggleFullScreen); }
                if (args.KeyCode == Keys.Escape && FormBorderStyle == FormBorderStyle.None) BeginInvoke(ToggleFullScreen);
                if (args.Control && args.KeyCode == Keys.Oemcomma) { args.Handled = args.SuppressKeyPress = true; BeginInvoke(async () => await ShowKeys()); }
                // Editing shortcuts remain native WebView2 actions so clipboard images,
                // Unicode text, undo and selection retain real clipboard semantics.
            };
            var ready = await workspace.Start();
            if (closed) return;
            origin = ready.Origin;
            core.NavigationCompleted += (_, args) =>
            {
                if (args.IsSuccess && Local(core.Source)) { status.WorkspaceOpened(); ReportWorkspaceOpened(); }
                else if (!args.IsSuccess) ShowFailure("The workspace could not open. Reopen Banana Studio.");
            };
            var request = environment.CreateWebResourceRequest(new Uri(origin, "/local/bootstrap").AbsoluteUri, "GET", null, "X-Banana-Bootstrap: " + ready.Bootstrap + "\r\n");
            core.NavigateWithWebResourceRequest(request);
            ReportUnreadableKeys();
        }
        catch (WebView2RuntimeNotFoundException) { ShowFailure("Microsoft Edge WebView2 Runtime is required. Install it from microsoft.com/edge/webview2, then reopen Banana Studio."); }
        catch { workspace.Dispose(); ShowFailure("The local workspace could not start. Reopen Banana Studio. Your saved gallery is kept on this PC."); }
    }
    private FormBorderStyle previousBorder;
    private FormWindowState previousState;
    private void ToggleFullScreen()
    {
        CaptureNormalWindowBounds(); fullscreenTransition = true;
        try
        {
            if (FormBorderStyle != FormBorderStyle.None)
            {
                var display = Screen.FromControl(this).Bounds;
                previousBorder = FormBorderStyle; previousState = WindowState;
                WindowState = FormWindowState.Normal;
                MinimumSize = Size.Empty;
                FormBorderStyle = FormBorderStyle.None; MainMenuStrip!.Visible = false;
                Bounds = display;
            }
            else
            {
                WindowState = FormWindowState.Normal;
                FormBorderStyle = previousBorder; MainMenuStrip!.Visible = true;
                // Fit the normal rectangle to today's displays before maximizing again.
                ApplyWindowBounds(normalWindowBounds);
                normalWindowBounds = Bounds;
                WindowState = previousState;
            }
        }
        finally { fullscreenTransition = false; CaptureNormalWindowBounds(); }
    }
    private void ReportUnreadableKeys()
    {
        if (closed || workspace.KeysComplete) return;
        MessageBox.Show(this, "Some provider keys could not be read. Your gallery works without them, but new generations need a key. Open File > Provider API Keys and save the missing keys again.", "Provider API Keys", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
    private bool keysOpen;
    private async Task ShowKeys()
    {
        if (closed || keysOpen || origin == null) return;
        keysOpen = true;
        try
        {
            using var dialog = new ProviderKeysDialog(KeyVault.All().Keys.ContainsKey);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            var changes = dialog.TakeChanges();
            foreach (var (name, value) in changes) KeyVault.Save(name, value);
            await workspace.RefreshKeys(changes.Where(change => change.Value == null).Select(change => change.Name).ToArray());
            ReportUnreadableKeys();
        }
        catch { if (!closed) MessageBox.Show(this, "The keys could not be saved or activated. Check Windows Credential Manager and try again.", "Provider API Keys", MessageBoxButtons.OK, MessageBoxIcon.Error); }
        finally { keysOpen = false; }
    }
}

internal static class Prizma
{
    internal static readonly Color Background = Color.FromArgb(9, 15, 31);
    internal static readonly Color Glow = Color.FromArgb(20, 38, 86);
    internal static readonly Color Panel = Color.FromArgb(22, 35, 66);
    internal static readonly Color Field = Color.FromArgb(12, 23, 48);
    internal static readonly Color Selected = Color.FromArgb(38, 66, 132);
    internal static readonly Color Line = Color.FromArgb(52, 78, 134);
    internal static readonly Color Rim = Color.FromArgb(96, 130, 200);
    internal static readonly Color Text = Color.FromArgb(247, 250, 255);
    internal static readonly Color Muted = Color.FromArgb(180, 195, 223);
    internal static readonly Color Light = Color.FromArgb(169, 201, 255);
    internal static readonly Color Focus = Color.FromArgb(152, 196, 255);
    internal static readonly Color Accent = Color.FromArgb(36, 85, 230);
    internal static readonly Color AccentTop = Color.FromArgb(52, 102, 240);
    internal static readonly Color Warning = Color.FromArgb(245, 190, 90);

    internal static int Dp(this Control control, int value) => control.LogicalToDeviceUnits(value);

    // Pixel sizes from the control's own DPI stay correct on mixed-DPI displays.
    internal static Font Font(Control control, int size, bool strong = false) => new(strong ? "Segoe UI Semibold" : "Segoe UI", control.Dp(size), GraphicsUnit.Pixel);

    internal static void Smooth(Graphics graphics)
    {
        graphics.SmoothingMode = SmoothingMode.AntiAlias;
        graphics.PixelOffsetMode = PixelOffsetMode.Half;
    }
    internal static GraphicsPath Rounded(RectangleF bounds, float radius)
    {
        var size = Math.Max(1, Math.Min(radius * 2, Math.Min(bounds.Width, bounds.Height)));
        var path = new GraphicsPath();
        path.AddArc(bounds.Left, bounds.Top, size, size, 180, 90);
        path.AddArc(bounds.Right - size, bounds.Top, size, size, 270, 90);
        path.AddArc(bounds.Right - size, bounds.Bottom - size, size, size, 0, 90);
        path.AddArc(bounds.Left, bounds.Bottom - size, size, size, 90, 90);
        path.CloseFigure();
        return path;
    }
    internal static void DrawSurface(Graphics graphics, Rectangle bounds, float radius, Color fill, Color line, int stroke)
    {
        Smooth(graphics);
        using var path = Rounded(RectangleF.Inflate(bounds, -stroke / 2f, -stroke / 2f), radius);
        using var brush = new SolidBrush(fill);
        using var pen = new Pen(line, stroke);
        graphics.FillPath(brush, path);
        graphics.DrawPath(pen, path);
    }

    internal static void UseDarkTitleBar(IntPtr window)
    {
        var dark = 1; var caption = ColorTranslator.ToWin32(Background);
        _ = DwmSetWindowAttribute(window, 20, ref dark, sizeof(int));
        // DWMWA_CAPTION_COLOR needs Windows 11. Windows 10 keeps its standard dark title bar.
        _ = DwmSetWindowAttribute(window, 35, ref caption, sizeof(int));
    }
    internal static void UseDarkScrollBars(IntPtr window) => _ = SetWindowTheme(window, "DarkMode_Explorer", null);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] private static extern int SetWindowTheme(IntPtr window, string? application, string? classes);
}

/// <summary>Covers the browser while the workspace opens, and when it cannot continue.</summary>
internal sealed class StartupSurface : Control
{
    private bool failed;
    // What the workspace last reported. Update progress covers it for a while and never replaces it.
    private string workspaceMessage = "Opening your local workspace…";
    private bool workspaceFailed;
    private bool workspaceOpened;
    private bool progressShown;
    private Icon? mark;
    private int markSize;

    internal StartupSurface()
    {
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false);
        TabStop = false; BackColor = Prizma.Background; ForeColor = Prizma.Text;
        AccessibleRole = AccessibleRole.StaticText;
        Text = workspaceMessage;
    }
    internal void ShowProgress(string message) { progressShown = true; Present(message, false); }
    internal void EndProgress()
    {
        if (!progressShown) return;
        progressShown = false;
        if (workspaceOpened) Visible = false; else Present(workspaceMessage, workspaceFailed);
    }
    internal void ShowFailure(string message)
    {
        workspaceMessage = message; workspaceFailed = true; workspaceOpened = false; progressShown = false;
        Present(message, true);
    }
    internal void WorkspaceOpened()
    {
        workspaceOpened = true; workspaceFailed = false;
        if (!progressShown) Visible = false;
    }
    private void Present(string message, bool failure)
    {
        failed = failure; AccessibleRole = failure ? AccessibleRole.Alert : AccessibleRole.StaticText;
        Text = message; Visible = true; BringToFront(); Invalidate();
        AccessibilityNotifyClients(AccessibleEvents.NameChange, -1);
        if (failure) AccessibilityObject.RaiseAutomationNotification(AutomationNotificationKind.Other, AutomationNotificationProcessing.ImportantMostRecent, message);
    }
    protected override void OnTextChanged(EventArgs e) { base.OnTextChanged(e); Invalidate(); }
    protected override void OnPaintBackground(PaintEventArgs e)
    {
        if (ClientSize.Width < 1 || ClientSize.Height < 1) return;
        using var brush = new LinearGradientBrush(ClientRectangle, Prizma.Glow, Prizma.Background, 60f);
        e.Graphics.FillRectangle(brush, ClientRectangle);
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        const TextFormatFlags wrap = TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix;
        const string brand = "Banana Studio";
        int pad = this.Dp(20), gap = this.Dp(14), icon = this.Dp(56);
        var width = Math.Min(this.Dp(520), ClientSize.Width - pad * 2);
        if (width <= pad * 2) return;
        using var title = Prizma.Font(this, 28, strong: true);
        using var body = Prizma.Font(this, 15);
        var titleHeight = TextRenderer.MeasureText(e.Graphics, brand, title, new Size(width, int.MaxValue), wrap).Height;
        var textHeight = TextRenderer.MeasureText(e.Graphics, Text, body, new Size(width - pad * 2, int.MaxValue), wrap).Height;
        var height = titleHeight + gap + textHeight + pad * 2;
        // The message matters most: a very short window gives up the mark first.
        var showMark = height + icon + gap <= ClientSize.Height && Mark(icon) != null;
        if (showMark) height += icon + gap;
        var left = (ClientSize.Width - width) / 2;
        var top = Math.Max(0, (ClientSize.Height - height) / 2);
        if (showMark)
        {
            e.Graphics.DrawIcon(mark!, new Rectangle((ClientSize.Width - icon) / 2, top, icon, icon));
            top += icon + gap;
        }
        TextRenderer.DrawText(e.Graphics, brand, title, new Rectangle(left, top, width, titleHeight), Prizma.Text, wrap);
        top += titleHeight + gap;
        Prizma.DrawSurface(e.Graphics, new Rectangle(left, top, width, textHeight + pad * 2), this.Dp(20), Prizma.Panel, failed ? Prizma.Warning : Prizma.Line, this.Dp(1));
        TextRenderer.DrawText(e.Graphics, Text, body, new Rectangle(left + pad, top + pad, width - pad * 2, textHeight), failed ? Prizma.Text : Prizma.Muted, wrap);
    }
    private Icon? Mark(int size)
    {
        if (markSize == size) return mark;
        mark?.Dispose(); markSize = size;
        return mark = Icon.ExtractIcon(Application.ExecutablePath, 0, size);
    }
    protected override void Dispose(bool disposing) { if (disposing) mark?.Dispose(); base.Dispose(disposing); }

    internal static void Test()
    {
        static void Require(bool value, string name) { if (!value) throw new InvalidOperationException("Startup surface test failed: " + name); }
        const string failure = "The workspace could not open.";
        const string progress = "Downloading an update…";
        static bool Failing(StartupSurface surface) => surface.Visible && surface.Text == failure && surface.AccessibleRole == AccessibleRole.Alert;

        // A failed update check or download returns to what the workspace last reported.
        using (var surface = new StartupSurface())
        {
            surface.ShowFailure(failure); surface.EndProgress();
            Require(Failing(surface), "a failure stays when the update check fails");
            surface.ShowProgress(progress);
            Require(surface.Visible && surface.Text == progress && surface.AccessibleRole == AccessibleRole.StaticText, "progress covers a failure");
            surface.EndProgress();
            Require(Failing(surface), "a failure returns after a failed download");
        }
        using (var surface = new StartupSurface())
        {
            surface.ShowProgress(progress); surface.ShowFailure(failure); surface.EndProgress();
            Require(Failing(surface), "a failure during the download stays");
        }
        using (var surface = new StartupSurface())
        {
            var opening = surface.Text;
            surface.ShowProgress(progress); surface.EndProgress();
            Require(surface.Visible && surface.Text == opening, "an opening workspace stays covered");
            surface.ShowProgress(progress); surface.WorkspaceOpened();
            Require(surface.Visible && surface.Text == progress, "progress stays when the workspace opens");
            surface.EndProgress();
            Require(!surface.Visible, "an open workspace is uncovered");
            surface.ShowProgress(progress); surface.EndProgress();
            Require(!surface.Visible, "an open workspace is uncovered again");
        }
    }
}

/// <summary>Collects provider keys. It receives only whether a key is saved, and never reads or writes the vault.</summary>
internal sealed class ProviderKeysDialog : Form
{
    private readonly ProviderKeyList list;
    private readonly PrizmaButton cancel = new(primary: false) { Text = "Cancel", DialogResult = DialogResult.Cancel, TabIndex = 1 };
    private readonly PrizmaButton save = new(primary: true) { Text = "Save", DialogResult = DialogResult.OK, TabIndex = 2 };
    private Font[] fonts = [];

    internal ProviderKeysDialog(Func<string, bool> isSaved)
    {
        SuspendLayout();
        // Layout and fonts follow the DPI explicitly, so WinForms must not scale them again.
        AutoScaleMode = AutoScaleMode.None;
        Text = "Provider API Keys"; StartPosition = FormStartPosition.Manual;
        MaximizeBox = false; MinimizeBox = false; ShowIcon = false; ShowInTaskbar = false;
        BackColor = Prizma.Background; ForeColor = Prizma.Text;
        SetStyle(ControlStyles.ResizeRedraw, true);
        list = new ProviderKeyList(isSaved) { TabIndex = 0 };
        Controls.Add(list); Controls.Add(cancel); Controls.Add(save);
        AcceptButton = save; CancelButton = cancel;
        ResumeLayout(false);
        ApplyFonts();
    }
    /// <summary>Returns the requested changes and clears the fields. A null value removes the saved key.</summary>
    internal List<(string Name, string? Value)> TakeChanges() => list.TakeChanges();

    private int FooterHeight => this.Dp(72);
    private void ApplyFonts()
    {
        var previous = fonts;
        // Controls ignore a new font that equals their current one, so the instance they still use must survive.
        Font Keep(int index, Font next)
        {
            if (previous.Length == 0 || !next.Equals(previous[index])) return next;
            next.Dispose();
            return previous[index];
        }
        fonts = [Keep(0, Prizma.Font(this, 14)), Keep(1, Prizma.Font(this, 14, strong: true)), Keep(2, Prizma.Font(this, 24, strong: true))];
        Font = fonts[0];
        list.UseFonts(fonts[1], fonts[2]);
        PerformLayout();
        foreach (var font in previous) if (!fonts.Any(current => ReferenceEquals(current, font))) font.Dispose();
    }
    private void LimitSize(Rectangle area) => MinimumSize = new Size(Math.Min(this.Dp(360), area.Width), Math.Min(this.Dp(300), area.Height));
    private void FitToScreen()
    {
        ApplyFonts();
        var area = Screen.FromControl(Owner ?? (Control)this).WorkingArea;
        var frame = Size - ClientSize;
        var width = Math.Min(this.Dp(700) + frame.Width, area.Width);
        var height = Math.Min(list.ContentHeight(width - frame.Width) + FooterHeight + frame.Height, area.Height);
        LimitSize(area);
        var anchor = Owner?.Bounds ?? area;
        Bounds = new Rectangle(
            Math.Clamp(anchor.X + (anchor.Width - width) / 2, area.Left, area.Right - width),
            Math.Clamp(anchor.Y + (anchor.Height - height) / 2, area.Top, area.Bottom - height), width, height);
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Prizma.UseDarkTitleBar(Handle); }
    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        var dpi = DeviceDpi;
        FitToScreen();
        // Moving to the owner's display can change the DPI, and with it the needed size.
        if (DeviceDpi != dpi) FitToScreen();
    }
    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        ApplyFonts(); LimitSize(Screen.FromControl(this).WorkingArea);
    }
    protected override void OnLayout(LayoutEventArgs e)
    {
        int pad = this.Dp(28), gap = this.Dp(10), footer = FooterHeight, buttonWidth = this.Dp(112), buttonHeight = this.Dp(44);
        var top = ClientSize.Height - footer;
        list.SetBounds(0, 0, ClientSize.Width, Math.Max(0, top));
        save.SetBounds(ClientSize.Width - pad - buttonWidth, top + (footer - buttonHeight) / 2, buttonWidth, buttonHeight);
        cancel.SetBounds(save.Left - gap - buttonWidth, save.Top, buttonWidth, buttonHeight);
        base.OnLayout(e);
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using var line = new SolidBrush(Prizma.Line);
        e.Graphics.FillRectangle(line, 0, ClientSize.Height - FooterHeight, ClientSize.Width, this.Dp(1));
    }
    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        if (DialogResult != DialogResult.OK) list.ClearKeys();
    }
    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing) foreach (var font in fonts) font.Dispose();
    }
}

internal sealed class ProviderKeyList : Panel
{
    private sealed record Row(string Name, Label Label, KeyField Field, PrizmaCheckBox Remove);
    private readonly Label brand = new() { Text = "Banana Studio", ForeColor = Prizma.Light };
    private readonly Label title = new() { Text = "Provider API Keys" };
    private readonly Label info = new() { Text = "Add only the providers you use. OpenRouter covers text, images and supported Seedance video; fal.ai covers images and video; Anthropic runs Claude Opus 5.5 directly. Select routes in AI settings. Keys stay in Windows Credential Manager. Blank fields keep saved keys. Remove clears a key.", ForeColor = Prizma.Muted };
    private readonly List<Row> rows = [];
    private Rectangle card;

    internal ProviderKeyList(Func<string, bool> isSaved)
    {
        SuspendLayout();
        DoubleBuffered = true; ResizeRedraw = true; AutoScroll = true;
        BackColor = Prizma.Background;
        Controls.AddRange([brand, title, info]);
        foreach (var provider in KeyVault.Providers)
        {
            var saved = isSaved(provider.Name);
            var label = new Label { Text = provider.Label, BackColor = Prizma.Panel };
            var field = new KeyField(provider.Label + " API key", saved ? "Saved in Credential Manager" : "Paste your API key", saved);
            var remove = new PrizmaCheckBox { Text = "Remove", BackColor = Prizma.Panel, AccessibleName = "Remove " + provider.Label + " API key" };
            Controls.AddRange([label, field, remove]);
            rows.Add(new Row(provider.Name, label, field, remove));
        }
        ResumeLayout(false);
    }
    internal void UseFonts(Font strong, Font heading)
    {
        brand.Font = strong; title.Font = heading;
        foreach (var row in rows) row.Label.Font = strong;
        PerformLayout();
    }
    internal List<(string Name, string? Value)> TakeChanges()
    {
        var changes = new List<(string Name, string? Value)>();
        foreach (var row in rows)
        {
            if (row.Remove.Checked) changes.Add((row.Name, null));
            else if (!string.IsNullOrWhiteSpace(row.Field.Box.Text)) changes.Add((row.Name, row.Field.Box.Text.Trim()));
        }
        ClearKeys();
        return changes;
    }
    internal void ClearKeys() { foreach (var row in rows) row.Field.Box.Clear(); }
    internal int ContentHeight(int width) => Arrange(width, apply: false);

    /// <summary>Places every row, or only measures. Returns the full height of the content.</summary>
    private int Arrange(int width, bool apply)
    {
        // The side margin is wider than a scroll bar, so showing one never changes this layout.
        int margin = this.Dp(28), inset = this.Dp(20), gap = this.Dp(12);
        var content = Math.Max(this.Dp(240), width - margin * 2);
        var offset = AutoScrollPosition.Y;
        var y = this.Dp(24);
        void Place(Control control, int x, int top, int w, int h) { if (apply) control.SetBounds(x, top + offset, w, h); }
        void Heading(Label label, int after)
        {
            var height = label.GetPreferredSize(new Size(content, 10000)).Height;
            Place(label, margin, y, content, height);
            y += height + after;
        }
        Heading(brand, this.Dp(2)); Heading(title, this.Dp(8)); Heading(info, this.Dp(20));

        var cardTop = y;
        int left = margin + inset, inner = content - inset * 2;
        var labelSize = Size.Empty;
        foreach (var row in rows)
        {
            var size = row.Label.GetPreferredSize(Size.Empty);
            labelSize = new Size(Math.Max(labelSize.Width, size.Width), Math.Max(labelSize.Height, size.Height));
        }
        var removeSize = rows[0].Remove.GetPreferredSize(Size.Empty);
        var fieldHeight = rows[0].Field.FieldHeight;
        var fieldWidth = inner - labelSize.Width - removeSize.Width - gap * 2;
        var inline = fieldWidth >= this.Dp(220);
        y += inset;
        foreach (var row in rows)
        {
            if (inline)
            {
                var height = Math.Max(fieldHeight, removeSize.Height);
                Place(row.Label, left, y + (height - labelSize.Height) / 2, labelSize.Width, labelSize.Height);
                Place(row.Field, left + labelSize.Width + gap, y + (height - fieldHeight) / 2, fieldWidth, fieldHeight);
                Place(row.Remove, left + inner - removeSize.Width, y + (height - removeSize.Height) / 2, removeSize.Width, removeSize.Height);
                y += height + gap;
            }
            else
            {
                // Narrow window or high scaling: the field gets a full-width line of its own.
                var height = Math.Max(labelSize.Height, removeSize.Height);
                Place(row.Label, left, y + (height - labelSize.Height) / 2, inner - removeSize.Width, labelSize.Height);
                Place(row.Remove, left + inner - removeSize.Width, y + (height - removeSize.Height) / 2, removeSize.Width, removeSize.Height);
                y += height + this.Dp(4);
                Place(row.Field, left, y, inner, fieldHeight);
                y += fieldHeight + gap;
            }
        }
        y += inset - gap;
        if (apply)
        {
            var next = new Rectangle(margin, cardTop, content, y - cardTop);
            if (next != card) { card = next; Invalidate(); }
        }
        return y + this.Dp(24);
    }
    protected override void OnLayout(LayoutEventArgs e)
    {
        AutoScrollMinSize = new Size(0, Arrange(Width, apply: true));
        base.OnLayout(e);
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Prizma.UseDarkScrollBars(Handle); }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var bounds = card; bounds.Offset(0, AutoScrollPosition.Y);
        Prizma.DrawSurface(e.Graphics, bounds, this.Dp(20), Prizma.Panel, Prizma.Line, this.Dp(1));
    }
}

internal sealed class KeyField : Panel
{
    internal KeyBox Box { get; }
    internal int FieldHeight => Math.Max(this.Dp(38), Box.PreferredHeight + this.Dp(14));

    internal KeyField(string name, string hint, bool saved)
    {
        DoubleBuffered = true; ResizeRedraw = true;
        BackColor = Prizma.Panel; Cursor = Cursors.IBeam;
        Box = new KeyBox(hint, saved ? Prizma.Light : Prizma.Muted) { AccessibleName = name, AccessibleDescription = hint };
        Box.GotFocus += (_, _) => Invalidate();
        Box.LostFocus += (_, _) => Invalidate();
        Controls.Add(Box);
    }
    protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); Box.Focus(); }
    protected override void OnLayout(LayoutEventArgs e)
    {
        var pad = this.Dp(12);
        Box.SetBounds(pad, (Height - Box.PreferredHeight) / 2, Math.Max(0, Width - pad * 2), Box.PreferredHeight);
        base.OnLayout(e);
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Prizma.DrawSurface(e.Graphics, ClientRectangle, this.Dp(11), Prizma.Field, Box.Focused ? Prizma.Focus : Prizma.Rim, this.Dp(Box.Focused ? 2 : 1));
    }
}

/// <summary>A masked key input. The system placeholder color is too dark on navy, so the hint is drawn here.</summary>
internal sealed class KeyBox : TextBox
{
    private readonly string hint;
    private readonly Color hintColor;
    internal KeyBox(string hint, Color hintColor)
    {
        this.hint = hint; this.hintColor = hintColor;
        UseSystemPasswordChar = true; BorderStyle = BorderStyle.None;
        BackColor = Prizma.Field; ForeColor = Prizma.Text;
    }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }
    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        // WM_PAINT, and WM_PRINTCLIENT for window captures.
        if (m.Msg is not (0x000F or 0x0318) || TextLength != 0 || Focused) return;
        using var graphics = m.Msg == 0x0318 ? Graphics.FromHdc(m.WParam) : CreateGraphics();
        TextRenderer.DrawText(graphics, hint, Font, ClientRectangle, hintColor, BackColor,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
    }
}

/// <summary>A native check box drawn with a high-contrast box, check mark and focus ring.</summary>
internal sealed class PrizmaCheckBox : CheckBox
{
    internal PrizmaCheckBox() { AutoSize = false; Cursor = Cursors.Hand; ForeColor = Prizma.Text; }
    public override Size GetPreferredSize(Size proposedSize)
    {
        var text = TextRenderer.MeasureText(Text, Font, Size.Empty, TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
        return new Size(text.Width + this.Dp(38), Math.Max(text.Height + this.Dp(8), this.Dp(32)));
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        var graphics = e.Graphics; graphics.Clear(BackColor);
        int size = this.Dp(18), left = this.Dp(6), top = (Height - size) / 2;
        Prizma.DrawSurface(graphics, new Rectangle(left, top, size, size), this.Dp(5), Checked ? Prizma.Accent : Prizma.Field, Checked ? Prizma.Light : Prizma.Muted, this.Dp(1));
        if (Checked)
        {
            using var pen = new Pen(Color.White, this.Dp(2)) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
            graphics.DrawLines(pen, new PointF[] { new(left + size * .26f, top + size * .52f), new(left + size * .43f, top + size * .69f), new(left + size * .75f, top + size * .33f) });
        }
        var textLeft = left + size + this.Dp(8);
        TextRenderer.DrawText(graphics, Text, Font, new Rectangle(textLeft, 0, Width - textLeft, Height), ForeColor, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
        if (!Focused) return;
        var stroke = this.Dp(2);
        using var ring = Prizma.Rounded(RectangleF.Inflate(ClientRectangle, -stroke / 2f, -stroke / 2f), this.Dp(9));
        using var focus = new Pen(Prizma.Focus, stroke);
        graphics.DrawPath(focus, ring);
    }
}

/// <summary>A native button drawn as a royal blue (primary) or outlined (secondary) pill.</summary>
internal sealed class PrizmaButton : Button
{
    private readonly bool primary;
    private bool hovered, pressed;
    internal PrizmaButton(bool primary) { this.primary = primary; BackColor = Prizma.Background; ForeColor = Prizma.Text; Cursor = Cursors.Hand; }
    protected override void OnMouseEnter(EventArgs e) { hovered = true; base.OnMouseEnter(e); Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { hovered = false; base.OnMouseLeave(e); Invalidate(); }
    protected override void OnMouseDown(MouseEventArgs e) { pressed = true; base.OnMouseDown(e); Invalidate(); }
    protected override void OnMouseUp(MouseEventArgs e) { pressed = false; base.OnMouseUp(e); Invalidate(); }
    protected override void OnPaint(PaintEventArgs e)
    {
        var graphics = e.Graphics; graphics.Clear(BackColor); Prizma.Smooth(graphics);
        int stroke = this.Dp(2), space = this.Dp(4);
        var body = RectangleF.Inflate(ClientRectangle, -space, -space);
        if (body.Width < 1 || body.Height < 1) return;
        var top = primary ? Prizma.AccentTop : Prizma.Panel;
        var bottom = primary ? Prizma.Accent : Prizma.Field;
        if (pressed) top = bottom;
        else if (hovered) bottom = primary ? top : Prizma.Selected;
        using (var path = Prizma.Rounded(body, body.Height / 2))
        using (var fill = new LinearGradientBrush(body, top, bottom, LinearGradientMode.Vertical))
        using (var rim = new Pen(primary ? Prizma.Light : Prizma.Rim, this.Dp(1)))
        {
            graphics.FillPath(fill, path); graphics.DrawPath(rim, path);
        }
        TextRenderer.DrawText(graphics, Text, Font, ClientRectangle, ForeColor, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        if (!Focused) return;
        var outer = RectangleF.Inflate(ClientRectangle, -stroke / 2f, -stroke / 2f);
        using var ring = Prizma.Rounded(outer, outer.Height / 2);
        using var focus = new Pen(Prizma.Focus, stroke);
        graphics.DrawPath(focus, ring);
    }
}
