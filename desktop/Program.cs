using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;

namespace LocalShareMCP
{
    internal static class Program
    {
        private const string MutexName = "Local\\LocalShareMCP_Desktop_v4";
        private const string ShowEventName = "Local\\LocalShareMCP_Desktop_Show_v4";

        public static EventWaitHandle ShowSignal;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string lpPathName);

        private static string GetRuntimeDir(string[] args)
        {
            string dataDir = null;
            if (args != null)
            {
                for (int i = 0; i < args.Length - 1; i++)
                {
                    if (args[i] == "--data-dir" && !string.IsNullOrWhiteSpace(args[i + 1]))
                    {
                        dataDir = Path.GetFullPath(args[i + 1]);
                    }
                }
            }
            if (string.IsNullOrEmpty(dataDir))
            {
                string env = Environment.GetEnvironmentVariable("DATA_DIR");
                dataDir = !string.IsNullOrWhiteSpace(env)
                    ? Path.GetFullPath(env)
                    : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "local-share-mcp");
            }
            return Path.Combine(dataDir, "runtime", "v" + BackendHost.CoreVersion);
        }

        private static void ExtractEmbeddedFile(string resourceName, string outPath)
        {
            Stream res = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName);
            if (res == null) return;
            using (res)
            {
                bool need = true;
                if (File.Exists(outPath) && new FileInfo(outPath).Length == res.Length) need = false;
                if (!need) return;
                string tmp = outPath + ".tmp";
                using (FileStream fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 65536))
                {
                    res.CopyTo(fs);
                }
                if (File.Exists(outPath)) { try { File.Delete(outPath); } catch { } }
                File.Move(tmp, outPath);
            }
        }

        private static string PrepareWebView2Runtime(string runtimeDir)
        {
            if (!Directory.Exists(runtimeDir)) Directory.CreateDirectory(runtimeDir);
            ExtractEmbeddedFile("LocalShareMCP.WebView2.Core.dll", Path.Combine(runtimeDir, "Microsoft.Web.WebView2.Core.dll"));
            ExtractEmbeddedFile("LocalShareMCP.WebView2.Wpf.dll", Path.Combine(runtimeDir, "Microsoft.Web.WebView2.Wpf.dll"));
            ExtractEmbeddedFile("LocalShareMCP.WebView2Loader.dll", Path.Combine(runtimeDir, "WebView2Loader.dll"));
            SetDllDirectory(runtimeDir);
            return runtimeDir;
        }

        private static Window CreateMainWindow(string[] args)
        {
            bool forceWpf = false;
            if (args != null)
            {
                foreach (string a in args) if (a == "--classic-wpf") forceWpf = true;
            }
            if (!forceWpf)
            {
                try
                {
                    return CreateWebViewWindow(args);
                }
                catch
                {
                    // Graceful fallback to pure WPF if WebView2 runtime is absent.
                }
            }
            return new MainWindow(args);
        }

        private static Window CreateWebViewWindow(string[] args)
        {
            string ver = Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString();
            if (string.IsNullOrEmpty(ver)) throw new InvalidOperationException("WebView2 runtime not available");
            return new WebViewHostWindow(args);
        }

        [STAThread]
        public static void Main(string[] args)
        {
            string runtimeDir = GetRuntimeDir(args);
            try { PrepareWebView2Runtime(runtimeDir); } catch { }

            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e)
            {
                string simple = new AssemblyName(e.Name).Name;
                string candidate = Path.Combine(runtimeDir, simple + ".dll");
                if (File.Exists(candidate))
                {
                    return Assembly.LoadFrom(candidate);
                }
                return null;
            };

            try
            {
                ServicePointManager.SecurityProtocol =
                    SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;
            }
            catch
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    try
                    {
                        using (EventWaitHandle ev = EventWaitHandle.OpenExisting(ShowEventName)) ev.Set();
                    }
                    catch { }
                    return;
                }

                ShowSignal = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);

                Application app = new Application();
                app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
                app.DispatcherUnhandledException += delegate(object sender, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
                {
                    System.Windows.MessageBox.Show(
                        "程序出现未预期错误：\n" + e.Exception.Message,
                        "Local Share MCP",
                        MessageBoxButton.OK,
                        MessageBoxImage.Error);
                    e.Handled = true;
                };

                Window window = CreateMainWindow(args);
                app.MainWindow = window;
                window.Show();
                app.Run();

                if (ShowSignal != null)
                {
                    ShowSignal.Dispose();
                    ShowSignal = null;
                }
            }
        }
    }
}
