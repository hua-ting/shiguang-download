using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Threading;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Drawing;
using System.Security.Cryptography;

[assembly: AssemblyTitle("拾光下载开源版")]
[assembly: AssemblyDescription("本地批量识别、下载视频及图集")]
[assembly: AssemblyVersion("2.10.0.0")]
[assembly: AssemblyFileVersion("2.10.0.0")]

static class Launcher {
#if COMIC
    const string UiStyle = "comic", StyleLabel = "漫画版", DefaultHome = "ShiguangBatch-comic";
#else
    const string UiStyle = "simple", StyleLabel = "简约版", DefaultHome = "ShiguangBatch-custom";
#endif
    static string url, profile;
    static Process server;
    static NotifyIcon tray;
    static Mutex mutex;
    static bool quitting, ownsMutex;
    static readonly Version CurrentVersion = Assembly.GetExecutingAssembly().GetName().Version;
    static string VersionLabel { get { return CurrentVersion.ToString(3); } }
    static object logLock = new object();
    [STAThread]
    static void Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool quiet = Array.IndexOf(args, "--no-open") >= 0;
        try {
            string root = Environment.GetEnvironmentVariable("DOUYIN_DESKTOP_HOME");
            if (String.IsNullOrEmpty(root)) root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), DefaultHome);
            root = Path.GetFullPath(root);
            Directory.CreateDirectory(root);
            profile = Path.Combine(root, "data");
            Directory.CreateDirectory(profile);
            string identity;
            using (var sha = SHA256.Create()) identity = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(root.ToLowerInvariant()))).Replace("-", "").Substring(0, 16);
            mutex = new Mutex(false, @"Local\DouyinBatch-" + identity);
            string addressFile = Path.Combine(root, "address.txt");
            using (var upgrade = new Mutex(false, @"Local\DouyinBatch-Upgrade-" + identity)) {
                bool locked = false;
                try {
                    try { locked = upgrade.WaitOne(20000); } catch (AbandonedMutexException) { locked = true; }
                    if (!locked) throw new Exception("另一个窗口正在切换版本，请稍后重试。");
                    if (!AcquireOrUpgrade(addressFile, quiet)) return;
                } finally { if (locked) upgrade.ReleaseMutex(); }
            }
            string appPath;
            using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")) {
                string hash;
                using (var sha = SHA256.Create()) hash = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").Substring(0, 16);
                payload.Position = 0;
                appPath = Path.Combine(root, "app-" + hash);
                if (!File.Exists(Path.Combine(appPath, ".ready"))) {
                    Directory.CreateDirectory(appPath);
                    using (var zip = new ZipArchive(payload, ZipArchiveMode.Read, true)) {
                        foreach (var entry in zip.Entries) {
                            if (String.IsNullOrEmpty(entry.Name)) continue;
                            string target = Path.GetFullPath(Path.Combine(appPath, entry.FullName));
                            if (!target.StartsWith(appPath + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new Exception("打包文件路径不正确。");
                            Directory.CreateDirectory(Path.GetDirectoryName(target));
                            using (var input = entry.Open()) using (var output = File.Create(target)) input.CopyTo(output);
                        }
                    }
                    File.WriteAllText(Path.Combine(appPath, ".ready"), hash);
                }
            }
            int port = 17863;
            for (; port <= 17893; port++) {
                try { var listener = new TcpListener(IPAddress.Loopback, port); listener.Start(); listener.Stop(); break; } catch (SocketException) { }
            }
            if (port > 17893) throw new Exception("本机端口不可用，请关闭旧版工具后重试。");
            url = "http://127.0.0.1:" + port;
            var start = new ProcessStartInfo(Path.Combine(appPath, "runtime", "node.exe"), "server.cjs");
            start.WorkingDirectory = appPath;
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.WindowStyle = ProcessWindowStyle.Hidden;
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;
            start.StandardOutputEncoding = Encoding.UTF8;
            start.StandardErrorEncoding = Encoding.UTF8;
            start.EnvironmentVariables["DOUYIN_BATCH_DATA"] = profile;
            start.EnvironmentVariables["DOUYIN_BATCH_PORT"] = port.ToString();
            start.EnvironmentVariables["DOUYIN_UI_STYLE"] = UiStyle;
            server = new Process(); server.StartInfo = start;
            server.OutputDataReceived += Log; server.ErrorDataReceived += Log;
            server.Start(); server.BeginOutputReadLine(); server.BeginErrorReadLine();
            bool ready = false;
            for (int i = 0; i < 100; i++) {
                if (server.HasExited) throw new Exception("服务启动失败。请查看 " + Path.Combine(profile, "desktop.log"));
                try { string state = Get(url + "/api/state"); if (ReadVersion(state).Equals(CurrentVersion) && MatchesStyle(state)) { ready = true; break; } } catch { }
                Thread.Sleep(200);
            }
            if (!ready) throw new Exception("启动超时，请重新打开工具。");
            File.WriteAllText(addressFile, url);
            var menu = new ContextMenuStrip();
            menu.Items.Add("打开拾光下载 · " + StyleLabel + " v" + VersionLabel, null, delegate { OpenVersion(url, VersionLabel); });
            menu.Items.Add("退出工具", null, delegate { Quit(); });
            tray = new NotifyIcon { Icon = SystemIcons.Application, Text = "拾光下载 · " + StyleLabel + " v" + VersionLabel, ContextMenuStrip = menu, Visible = true };
            tray.DoubleClick += delegate { OpenVersion(url, VersionLabel); };
            if (!quiet) OpenVersion(url, VersionLabel);
            var timer = new System.Windows.Forms.Timer { Interval = 1000 };
            timer.Tick += delegate { if (server.HasExited) { timer.Stop(); Quit(); } };
            timer.Start();
            Application.Run();
        } catch (Exception error) {
            if (server != null) { try { if (!server.HasExited) server.Kill(); } catch { } }
            try { File.AppendAllText(Path.Combine(profile, "launcher.log"), DateTime.Now.ToString("s") + " v" + VersionLabel + " " + error.Message + Environment.NewLine, Encoding.UTF8); } catch { }
            Environment.ExitCode = 1;
            if (quiet) Console.Error.WriteLine(error.Message);
            else MessageBox.Show(error.Message, "拾光下载开源版 v" + VersionLabel, MessageBoxButtons.OK, MessageBoxIcon.Information);
        } finally { if (tray != null) tray.Dispose(); if (mutex != null) { if (ownsMutex) mutex.ReleaseMutex(); mutex.Dispose(); } }
    }
    static bool AcquireMutex(int timeout) {
        try { ownsMutex = mutex.WaitOne(timeout); } catch (AbandonedMutexException) { ownsMutex = true; }
        return ownsMutex;
    }
    static Version ReadVersion(string state) {
        if (!Regex.IsMatch(state, "\"app\"\\s*:\\s*\"douyin-batch-local\"")) throw new Exception("运行中的服务不是下载工具。");
        var match = Regex.Match(state, "\"version\"\\s*:\\s*\"([0-9.]+)\"");
        Version version;
        if (!match.Success || !Version.TryParse(match.Groups[1].Value, out version)) throw new Exception("无法确认运行版本，请退出旧版后重试。");
        return new Version(version.Major, version.Minor, Math.Max(0, version.Build), Math.Max(0, version.Revision));
    }
    static bool Flag(string state, string key, bool value) { return Regex.IsMatch(state, "\"" + key + "\"\\s*:\\s*" + (value ? "true" : "false") + "\\b"); }
    static bool MatchesStyle(string state) {
        var match = Regex.Match(state, "\"uiStyle\"\\s*:\\s*\"(simple|comic)\"");
        return (match.Success ? match.Groups[1].Value : "simple") == UiStyle;
    }
    static string LocalAddress(string file) {
        string address = File.ReadAllText(file).Trim();
        Uri uri;
        if (!Uri.TryCreate(address, UriKind.Absolute, out uri) || uri.Scheme != "http" || uri.Host != "127.0.0.1" || uri.Port < 17863 || uri.Port > 17893 || uri.AbsolutePath != "/" || uri.Query != "" || uri.Fragment != "" || uri.UserInfo != "") throw new Exception("本地地址记录不正确，请退出旧版后重试。");
        return uri.GetLeftPart(UriPartial.Authority);
    }
    static bool AcquireOrUpgrade(string addressFile, bool quiet) {
        if (AcquireMutex(0)) return true;
        string activeUrl = null, state = null;
        // Another launcher may still be extracting or starting its service.
        for (int i = 0; i < 30; i++) {
            if (AcquireMutex(100)) return true;
            try { activeUrl = LocalAddress(addressFile); state = Get(activeUrl + "/api/state"); ReadVersion(state); break; }
            catch { state = null; Thread.Sleep(100); }
        }
        if (state == null) throw new Exception("另一个下载工具正在启动或退出，请稍后重新打开 v" + VersionLabel + "。若一直无法启动，请从托盘退出旧版。");
        Version running = ReadVersion(state);
        if (running.CompareTo(CurrentVersion) >= 0 && MatchesStyle(state)) {
            if (!quiet) OpenVersion(activeUrl, running.ToString(3));
            return false;
        }
        if (running.CompareTo(CurrentVersion) > 0) throw new Exception("当前数据目录已有更新版本的其他主题正在运行，请先退出，或为两种主题使用不同的数据目录。");
        // Never interrupt a download, verification window, or maintenance operation.
        if (!Flag(state, "busy", false) || !Flag(state, "paused", true) || Flag(state, "verifying", true) || Flag(state, "maintenance", true))
            throw new Exception("检测到旧版 v" + running.ToString(3) + " 仍在处理任务或等待验证。请在旧版暂停队列，等待当前任务完成并关闭验证窗口，再双击 v" + VersionLabel + "。记录和文件会保留。");
        Post(activeUrl, "shutdown");
        if (!AcquireMutex(15000)) throw new Exception("已通知旧版退出，但尚未完成。请稍后重新打开 v" + VersionLabel + "，不要删除程序数据。");
        return true;
    }
    static void OpenVersion(string address, string version) { Open(address + "/?v=" + Uri.EscapeDataString(version)); }
    static void Post(string address, string action) {
        var match = Regex.Match(Get(address), "name=\"app-token\" content=\"([^\"]+)\"");
        if (!match.Success) throw new Exception("无法读取本地程序凭据，请退出旧版后重试。");
        var request = (HttpWebRequest)WebRequest.Create(address + "/api/" + action);
        request.Proxy = null; request.Method = "POST"; request.ContentType = "application/json"; request.Headers["X-App-Token"] = match.Groups[1].Value; request.Timeout = 3000;
        byte[] body = Encoding.UTF8.GetBytes("{}"); request.ContentLength = body.Length;
        using (var stream = request.GetRequestStream()) stream.Write(body, 0, body.Length);
        using (var response = request.GetResponse()) { }
    }
    static void Log(object sender, DataReceivedEventArgs e) {
        if (String.IsNullOrEmpty(e.Data)) return;
        lock (logLock) { try { File.AppendAllText(Path.Combine(profile, "desktop.log"), DateTime.Now.ToString("s") + " " + e.Data + Environment.NewLine, Encoding.UTF8); } catch { } }
    }
    static string Get(string target) {
        var request = (HttpWebRequest)WebRequest.Create(target); request.Proxy = null; request.Timeout = 1200;
        using (var response = request.GetResponse()) using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
    }
    static void Open(string target) { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
    static void Quit() {
        if (quitting) return; quitting = true;
        try {
            if (server != null && !server.HasExited) {
                Post(url, "shutdown");
                if (!server.WaitForExit(5000)) server.Kill();
            }
        } catch { try { if (server != null && !server.HasExited) server.Kill(); } catch { } }
        if (tray != null) tray.Visible = false;
        Application.Exit();
    }
}
