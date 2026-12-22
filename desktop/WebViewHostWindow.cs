using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Forms;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Color = System.Windows.Media.Color;
using Path = System.IO.Path;

namespace LocalShareMCP
{
    // Native Windows 10/11 Desktop Host wrapping our animated React + Motion + Libraries.dev UI via WebView2.
    // Falls back automatically to pure WPF MainWindow if WebView2 runtime is unavailable.
    internal sealed class WebViewHostWindow : Window
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private readonly string _dataDir;
        private readonly bool _openHarness;
        private readonly BackendHost _backend;
        private readonly CancellationTokenSource _lifetimeCts = new CancellationTokenSource();
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly NotifyIcon _trayIcon;
        private readonly Icon _appIcon;
        private readonly WebView2 _webView;

        private bool _isExiting;
        private bool _balloonShown;
        private bool _webReady;
        private string _pendingCfJson;

        public WebViewHostWindow(string[] args)
        {
            _dataDir = ResolveDataDir(args);
            _openHarness = HasArg(args, "--open-harness");
            _backend = new BackendHost(_dataDir);

            Title = "Local Share MCP — Gemini Harness";
            Width = 1220;
            Height = 790;
            MinWidth = 940;
            MinHeight = 620;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = new SolidColorBrush(Color.FromRgb(7, 9, 14));

            _appIcon = LoadAppIcon();
            if (_appIcon != null)
            {
                Icon = Imaging.CreateBitmapSourceFromHIcon(
                    _appIcon.Handle,
                    Int32Rect.Empty,
                    System.Windows.Media.Imaging.BitmapSizeOptions.FromEmptyOptions());
            }

            _trayIcon = CreateTrayIcon();

            _webView = new WebView2();
            _webView.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 7, 9, 14);
            Content = _webView;

            Loaded += async delegate
            {
                ApplyDarkTitleBar();
                StartShowSignalListener();
                await BootAsync();
            };

            Closing += OnWindowClosing;
            Closed += delegate
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                if (_appIcon != null) _appIcon.Dispose();
                _lifetimeCts.Cancel();
                _webView.Dispose();
                _backend.Dispose();
                if (System.Windows.Application.Current != null)
                {
                    System.Windows.Application.Current.Shutdown();
                }
            };
        }

        private static bool HasArg(string[] args, string flag)
        {
            if (args == null) return false;
            foreach (string a in args) if (a == flag) return true;
            return false;
        }

        private static string ResolveDataDir(string[] args)
        {
            if (args != null)
            {
                for (int i = 0; i < args.Length - 1; i++)
                {
                    if (args[i] == "--data-dir" && !string.IsNullOrWhiteSpace(args[i + 1]))
                        return Path.GetFullPath(args[i + 1]);
                }
            }
            string env = Environment.GetEnvironmentVariable("DATA_DIR");
            if (!string.IsNullOrWhiteSpace(env)) return Path.GetFullPath(env);
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "local-share-mcp");
        }

        private static Icon LoadAppIcon()
        {
            try { return System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location); }
            catch { return null; }
        }

        private void ApplyDarkTitleBar()
        {
            try
            {
                IntPtr hwnd = new WindowInteropHelper(this).Handle;
                int dark = 1;
                DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
                int round = 2;
                DwmSetWindowAttribute(hwnd, 33, ref round, sizeof(int));
            }
            catch { }
        }

        private void StartShowSignalListener()
        {
            Task.Run(delegate
            {
                while (!_lifetimeCts.IsCancellationRequested && Program.ShowSignal != null)
                {
                    try
                    {
                        if (Program.ShowSignal.WaitOne(500))
                            Dispatcher.BeginInvoke(new Action(RestoreWindow));
                    }
                    catch { break; }
                }
            });
        }

        private NotifyIcon CreateTrayIcon()
        {
            NotifyIcon icon = new NotifyIcon();
            icon.Text = "Local Share MCP — Gemini Harness";
            if (_appIcon != null) icon.Icon = _appIcon;
            icon.Visible = true;
            icon.DoubleClick += delegate { RestoreWindow(); };

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem openItem = new ToolStripMenuItem("打开工作台");
            openItem.Click += delegate { RestoreWindow(); };
            ToolStripMenuItem exitItem = new ToolStripMenuItem("彻底退出");
            exitItem.Click += delegate { _isExiting = true; Close(); };
            menu.Items.Add(openItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);
            icon.ContextMenuStrip = menu;
            return icon;
        }

        private void RestoreWindow()
        {
            Show();
            WindowState = WindowState.Normal;
            Activate();
        }

        private void OnWindowClosing(object sender, System.ComponentModel.CancelEventArgs e)
        {
            if (_isExiting) return;
            e.Cancel = true;
            Hide();
            if (!_balloonShown)
            {
                _balloonShown = true;
                try
                {
                    _trayIcon.ShowBalloonTip(
                        2500,
                        "Local Share MCP 仍在后台运行",
                        "已最小化到右下角托盘继续为 Gemini 提供服务，右键托盘图标可彻底退出。",
                        ToolTipIcon.Info);
                }
                catch { }
            }
        }

        private void DispatchJsEvent(string eventName, object detailObj)
        {
            string detailJson = _json.Serialize(detailObj);
            if (eventName == "lsm:cf-progress" && !_webReady)
            {
                _pendingCfJson = detailJson;
                return;
            }
            Dispatcher.BeginInvoke(new Action(delegate
            {
                try
                {
                    if (_webView.CoreWebView2 != null)
                    {
                        string script = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: " + detailJson + " }));";
                        _webView.CoreWebView2.ExecuteScriptAsync(script);
                    }
                }
                catch { }
            }));
        }

        private async Task BootAsync()
        {
            try
            {
                // 1) Initialize WebView2 immediately using isolated userDataFolder inside %APPDATA%
                string wvData = Path.Combine(_dataDir, "webview2-data");
                if (!Directory.Exists(wvData)) Directory.CreateDirectory(wvData);
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, wvData);
                await _webView.EnsureCoreWebView2Async(env);

                _webView.CoreWebView2.Settings.AreDevToolsEnabled = false;
                _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                _webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
                _webView.CoreWebView2.NavigationCompleted += delegate
                {
                    _webReady = true;
                    if (!string.IsNullOrEmpty(_pendingCfJson))
                    {
                        string pending = _pendingCfJson;
                        _pendingCfJson = null;
                        try
                        {
                            _webView.CoreWebView2.ExecuteScriptAsync(
                                "window.dispatchEvent(new CustomEvent('lsm:cf-progress', { detail: " + pending + " }));");
                        }
                        catch { }
                    }
                };

                // 2) Start embedded backend core first so the animated React UI shows up INSTANTLY (<0.8s)!
                string cfExisting = CfInstaller.LocateExisting(_dataDir);
                _backend.CloudflaredPath = cfExisting;
                await _backend.StartAsync(_lifetimeCts.Token);

                string targetUrl = "http://127.0.0.1:" + _backend.AdminPort + "/?desktop=1" + (_openHarness ? "&openHarness=1" : string.Empty);
                _webView.Source = new Uri(targetUrl);

                // 3) In background: auto-download official cloudflared.exe if missing, then auto-start tunnel!
                Task bg = Task.Run(async delegate
                {
                    await EnsureCloudflareAndStartTunnelAsync(false);
                });
            }
            catch (Exception ex)
            {
                System.Windows.MessageBox.Show(
                    "启动桌面应用失败：\n" + ex.Message,
                    "Local Share MCP",
                    MessageBoxButton.OK,
                    MessageBoxImage.Error);
            }
        }

        private async Task EnsureCloudflareAndStartTunnelAsync(bool forceRedownload)
        {
            string cf = CfInstaller.LocateExisting(_dataDir);
            if (string.IsNullOrEmpty(cf) || forceRedownload)
            {
                IProgress<CfDownloadProgress> prog = new Progress<CfDownloadProgress>(delegate(CfDownloadProgress p)
                {
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["percent"] = p.Percent;
                    d["downloadedBytes"] = p.DownloadedBytes;
                    d["totalBytes"] = p.TotalBytes;
                    d["bytesPerSecond"] = p.BytesPerSecond;
                    d["message"] = p.Message;
                    d["done"] = false;
                    DispatchJsEvent("lsm:cf-progress", d);
                });

                try
                {
                    cf = await CfInstaller.EnsureInstalledAsync(_dataDir, forceRedownload, prog, _lifetimeCts.Token);
                    _backend.CloudflaredPath = cf;
                    Dictionary<string, object> done = new Dictionary<string, object>();
                    done["percent"] = 100;
                    done["downloadedBytes"] = 0;
                    done["totalBytes"] = 0;
                    done["bytesPerSecond"] = 0;
                    done["message"] = "Cloudflare 环境配置完成";
                    done["done"] = true;
                    DispatchJsEvent("lsm:cf-progress", done);
                }
                catch (Exception ex)
                {
                    Dictionary<string, object> fail = new Dictionary<string, object>();
                    fail["percent"] = 0;
                    fail["downloadedBytes"] = 0;
                    fail["totalBytes"] = 0;
                    fail["bytesPerSecond"] = 0;
                    fail["message"] = "下载失败：" + ex.Message;
                    fail["error"] = ex.Message;
                    fail["done"] = true;
                    DispatchJsEvent("lsm:cf-progress", fail);
                }
            }

            try
            {
                Dictionary<string, object> st = await _backend.GetStatusAsync();
                string provider = st.ContainsKey("tunnelProvider") ? Convert.ToString(st["tunnelProvider"]) : "auto";
                string manualUrl = st.ContainsKey("manualTunnelUrl") ? Convert.ToString(st["manualTunnelUrl"]) : string.Empty;
                if (string.IsNullOrWhiteSpace(manualUrl) || forceRedownload)
                {
                    await _backend.StartTunnelAsync(provider);
                }
            }
            catch { }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                Dictionary<string, object> msg = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                if (msg == null || !msg.ContainsKey("action")) return;
                string action = Convert.ToString(msg["action"]);

                if (action == "pickFolder")
                {
                    string reqId = msg.ContainsKey("id") ? Convert.ToString(msg["id"]) : string.Empty;
                    string picked = null;
                    using (FolderBrowserDialog dlg = new FolderBrowserDialog())
                    {
                        dlg.Description = "选择要共享给 Gemini 的本地文件夹";
                        if (dlg.ShowDialog() == System.Windows.Forms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                        {
                            picked = dlg.SelectedPath;
                        }
                    }
                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["id"] = reqId;
                    reply["path"] = picked;
                    DispatchJsEvent("lsm:folder-picked", reply);
                }
                else if (action == "copyText" && msg.ContainsKey("text"))
                {
                    System.Windows.Clipboard.SetText(Convert.ToString(msg["text"]) ?? string.Empty);
                }
                else if (action == "redownloadCf")
                {
                    Task bg = Task.Run(async delegate { await EnsureCloudflareAndStartTunnelAsync(true); });
                }
                else if (action == "hideToTray")
                {
                    Hide();
                }
                else if (action == "quitApp")
                {
                    _isExiting = true;
                    Close();
                }
            }
            catch { }
        }
    }
}
