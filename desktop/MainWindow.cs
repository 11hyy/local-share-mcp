using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Forms;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Threading;
using Brush = System.Windows.Media.Brush;
using Brushes = System.Windows.Media.Brushes;
using Button = System.Windows.Controls.Button;
using Color = System.Windows.Media.Color;
using ComboBox = System.Windows.Controls.ComboBox;
using Control = System.Windows.Controls.Control;
using Cursors = System.Windows.Input.Cursors;
using FontFamily = System.Windows.Media.FontFamily;
using HorizontalAlignment = System.Windows.HorizontalAlignment;
using MessageBox = System.Windows.MessageBox;
using Orientation = System.Windows.Controls.Orientation;
using Path = System.IO.Path;
using ProgressBar = System.Windows.Controls.ProgressBar;
using TextBox = System.Windows.Controls.TextBox;
using VerticalAlignment = System.Windows.VerticalAlignment;

namespace LocalShareMCP
{
    internal sealed class MainWindow : Window
    {
        // DWM attributes for Windows 10/11 dark titlebar & rounded corners
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private readonly string _dataDir;
        private readonly BackendHost _backend;
        private readonly CancellationTokenSource _lifetimeCts = new CancellationTokenSource();
        private readonly DispatcherTimer _pollTimer;
        private readonly DispatcherTimer _copyResetTimerUrl;
        private readonly DispatcherTimer _copyResetTimerToken;
        private readonly NotifyIcon _trayIcon;
        private readonly Icon _appIcon;

        private bool _isExiting;
        private bool _balloonShown;
        private bool _drawerOpen;
        private bool _tokenVisible;
        private bool _isBusyStarting;
        private string _currentPublicUrl = string.Empty;
        private string _currentToken = string.Empty;
        private string _currentRoot = string.Empty;
        private bool _currentAllowWrite;
        private string _currentProvider = "auto";
        private string _currentCfPath = string.Empty;
        private string _lastTunnelStatus = string.Empty;
        private bool _updatingControls;

        // UI palette
        private static readonly Brush BgCanvas = Freeze(12, 16, 22);
        private static readonly Brush BgCard = Freeze(20, 26, 36);
        private static readonly Brush BgInset = Freeze(13, 18, 26);
        private static readonly Brush BorderSubtle = Freeze(43, 55, 72);
        private static readonly Brush InkPrimary = Freeze(244, 247, 251);
        private static readonly Brush InkMuted = Freeze(150, 164, 184);

        private static readonly Brush Emerald = Freeze(34, 197, 139);
        private static readonly Brush EmeraldBg = Freeze(14, 42, 34);
        private static readonly Brush Cerulean = Freeze(59, 158, 255);
        private static readonly Brush CeruleanCardBg = Freeze(15, 32, 56);
        private static readonly Brush CeruleanBtn = Freeze(37, 120, 235);
        private static readonly Brush CeruleanBtnHover = Freeze(56, 140, 250);
        private static readonly Brush Amber = Freeze(245, 166, 35);
        private static readonly Brush AmberCardBg = Freeze(40, 30, 12);
        private static readonly Brush AmberBtn = Freeze(217, 138, 16);
        private static readonly Brush AmberBtnHover = Freeze(242, 164, 38);
        private static readonly Brush Coral = Freeze(240, 86, 92);
        private static readonly Brush CoralBg = Freeze(50, 20, 24);

        private static readonly FontFamily FontUi = new FontFamily("Segoe UI Variable Text, Microsoft YaHei UI, Segoe UI");
        private static readonly FontFamily FontMono = new FontFamily("Cascadia Mono, Consolas, Courier New");

        // Header controls
        private Ellipse _statusDot;
        private TextBlock _statusTitle;
        private TextBlock _statusSub;
        private Button _restartBtn;
        private Button _stopStartBtn;
        private Border _progressContainer;
        private ProgressBar _progressBar;
        private TextBlock _progressLabel;

        // Hero Step 1 (URL)
        private Border _urlCard;
        private TextBox _urlTextBox;
        private Button _copyUrlBtn;
        private TextBlock _urlHint;

        // Hero Step 2 (Token)
        private TextBox _tokenTextBox;
        private Button _toggleTokenBtn;
        private Button _copyTokenBtn;

        // Quick row
        private TextBlock _rootPathText;
        private Border _writeSwitchTrack;
        private Ellipse _writeSwitchThumb;
        private TextBlock _writeStateText;

        // Collapsible drawer
        private Button _drawerToggleBtn;
        private Border _drawerPanel;
        private TextBlock _cfInfoText;
        private Button _redownloadCfBtn;
        private ComboBox _providerCombo;
        private TextBox _manualUrlBox;
        private TextBlock _oauthSummaryText;
        private TextBox _logBox;

        public MainWindow(string[] args)
        {
            _dataDir = ResolveDataDir(args);
            _backend = new BackendHost(_dataDir);
            _backend.LogLine += OnBackendLog;

            Title = "Local Share MCP — Gemini 连接器";
            Width = 810;
            Height = 560;
            MinWidth = 720;
            MinHeight = 500;
            SizeToContent = SizeToContent.Height;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = BgCanvas;
            Foreground = InkPrimary;
            FontFamily = FontUi;
            ResizeMode = ResizeMode.CanMinimize;

            _appIcon = LoadAppIcon();
            if (_appIcon != null)
            {
                Icon = Imaging.CreateBitmapSourceFromHIcon(
                    _appIcon.Handle,
                    Int32Rect.Empty,
                    System.Windows.Media.Imaging.BitmapSizeOptions.FromEmptyOptions());
            }

            _trayIcon = CreateTrayIcon();

            Content = BuildLayout();

            _copyResetTimerUrl = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
            _copyResetTimerUrl.Tick += delegate
            {
                _copyResetTimerUrl.Stop();
                _copyUrlBtn.Content = "复制地址";
                _copyUrlBtn.Background = CeruleanBtn;
            };

            _copyResetTimerToken = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
            _copyResetTimerToken.Tick += delegate
            {
                _copyResetTimerToken.Stop();
                _copyTokenBtn.Content = "复制口令";
                _copyTokenBtn.Background = AmberBtn;
            };

            _pollTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
            _pollTimer.Tick += async delegate { await RefreshStatusAndLogsAsync(); };

            Loaded += async delegate
            {
                ApplyDarkTitleBar();
                StartShowSignalListener();
                await InitializeAndAutoStartAsync(false);
                _pollTimer.Start();
            };

            Closing += OnWindowClosing;
            Closed += delegate
            {
                _pollTimer.Stop();
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                if (_appIcon != null) _appIcon.Dispose();
                _lifetimeCts.Cancel();
                _backend.Dispose();
                if (System.Windows.Application.Current != null)
                {
                    System.Windows.Application.Current.Shutdown();
                }
            };
        }

        private static string ResolveDataDir(string[] args)
        {
            if (args != null)
            {
                for (int i = 0; i < args.Length - 1; i++)
                {
                    if (args[i] == "--data-dir" && !string.IsNullOrWhiteSpace(args[i + 1]))
                    {
                        return Path.GetFullPath(args[i + 1]);
                    }
                }
            }
            string env = Environment.GetEnvironmentVariable("DATA_DIR");
            if (!string.IsNullOrWhiteSpace(env)) return Path.GetFullPath(env);
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            return Path.Combine(appData, "local-share-mcp");
        }

        private static Icon LoadAppIcon()
        {
            try
            {
                return System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location);
            }
            catch
            {
                return null;
            }
        }

        private static Brush Freeze(byte r, byte g, byte b)
        {
            SolidColorBrush brush = new SolidColorBrush(Color.FromRgb(r, g, b));
            brush.Freeze();
            return brush;
        }

        private void ApplyDarkTitleBar()
        {
            try
            {
                IntPtr hwnd = new WindowInteropHelper(this).Handle;
                int dark = 1;
                DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
                int round = 2; // DWMWCP_ROUND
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
                        {
                            Dispatcher.BeginInvoke(new Action(RestoreWindow));
                        }
                    }
                    catch
                    {
                        break;
                    }
                }
            });
        }

        private NotifyIcon CreateTrayIcon()
        {
            NotifyIcon icon = new NotifyIcon();
            icon.Text = "Local Share MCP — Gemini 连接器";
            if (_appIcon != null) icon.Icon = _appIcon;
            icon.Visible = true;
            icon.DoubleClick += delegate { RestoreWindow(); };

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem openItem = new ToolStripMenuItem("打开主窗口");
            openItem.Click += delegate { RestoreWindow(); };
            ToolStripMenuItem copyUrlItem = new ToolStripMenuItem("复制 Gemini 地址");
            copyUrlItem.Click += delegate { CopyUrlToClipboard(); };
            ToolStripMenuItem copyTokItem = new ToolStripMenuItem("复制授权口令");
            copyTokItem.Click += delegate { CopyTokenToClipboard(); };
            ToolStripMenuItem restartItem = new ToolStripMenuItem("重启隧道");
            restartItem.Click += async delegate { await RestartTunnelAsync(false); };
            ToolStripMenuItem exitItem = new ToolStripMenuItem("彻底退出");
            exitItem.Click += delegate { ExitApp(); };

            menu.Items.Add(openItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(copyUrlItem);
            menu.Items.Add(copyTokItem);
            menu.Items.Add(restartItem);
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
                        "Local Share MCP 仍在运行",
                        "已最小化到右下角托盘继续为 Gemini 提供连接，右键托盘图标可彻底退出。",
                        ToolTipIcon.Info);
                }
                catch { }
            }
        }

        private void ExitApp()
        {
            _isExiting = true;
            Close();
        }

        // ==================== UI BUILD ====================

        private UIElement BuildLayout()
        {
            ScrollViewer scroller = new ScrollViewer
            {
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
                MaxHeight = 820
            };

            StackPanel root = new StackPanel
            {
                Margin = new Thickness(24, 20, 24, 20)
            };

            // 1. Header Status Bar
            root.Children.Add(BuildHeader());

            // 2. Progress Bar (shown during CF auto-download)
            _progressContainer = BuildProgressBanner();
            root.Children.Add(_progressContainer);

            // 3. HERO Step 1 — Gemini MCP URL
            _urlCard = BuildStep1Card();
            root.Children.Add(_urlCard);

            // 4. HERO Step 2 — Access Token / Passcode
            root.Children.Add(BuildStep2Card());

            // 5. Compact Quick Row (Folder + Write Toggle)
            root.Children.Add(BuildQuickRow());

            // 6. Collapsible Advanced & Logs Drawer
            _drawerToggleBtn = new Button
            {
                Content = "▸  更多设置 / 日志（CF 环境 · 备用通道 · 重置口令）",
                HorizontalAlignment = HorizontalAlignment.Left,
                Margin = new Thickness(2, 12, 0, 0),
                Padding = new Thickness(6, 4, 6, 4),
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = InkMuted,
                FontSize = 12.5,
                Cursor = Cursors.Hand
            };
            _drawerToggleBtn.Click += delegate { ToggleDrawer(); };
            root.Children.Add(_drawerToggleBtn);

            _drawerPanel = BuildAdvancedDrawer();
            _drawerPanel.Visibility = Visibility.Collapsed;
            root.Children.Add(_drawerPanel);

            scroller.Content = root;
            return scroller;
        }

        private UIElement BuildHeader()
        {
            Grid grid = new Grid { Margin = new Thickness(0, 0, 0, 14) };
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel left = new StackPanel();
            StackPanel titleRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };

            _statusDot = new Ellipse
            {
                Width = 12,
                Height = 12,
                Fill = Amber,
                Margin = new Thickness(0, 0, 10, 0),
                VerticalAlignment = VerticalAlignment.Center
            };
            titleRow.Children.Add(_statusDot);

            _statusTitle = new TextBlock
            {
                Text = "正在启动服务...",
                FontSize = 20,
                FontWeight = FontWeights.Bold,
                Foreground = InkPrimary,
                VerticalAlignment = VerticalAlignment.Center
            };
            titleRow.Children.Add(_statusTitle);

            Border tag = new Border
            {
                Background = Freeze(22, 46, 78),
                BorderBrush = Cerulean,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(7, 2, 7, 2),
                Margin = new Thickness(10, 1, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            };
            tag.Child = new TextBlock
            {
                Text = "GEMINI MCP",
                FontSize = 10,
                FontWeight = FontWeights.Bold,
                Foreground = Cerulean
            };
            titleRow.Children.Add(tag);
            left.Children.Add(titleRow);

            _statusSub = new TextBlock
            {
                Text = "启动后将自动检测 Cloudflare 环境并生成连接地址",
                FontSize = 12.5,
                Foreground = InkMuted,
                Margin = new Thickness(22, 4, 0, 0)
            };
            left.Children.Add(_statusSub);

            Grid.SetColumn(left, 0);
            grid.Children.Add(left);

            StackPanel right = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };
            _restartBtn = MakeSmallButton("重启隧道");
            _restartBtn.Margin = new Thickness(0, 0, 8, 0);
            _restartBtn.Click += async delegate { await RestartTunnelAsync(false); };
            right.Children.Add(_restartBtn);

            _stopStartBtn = MakeSmallButton("停止");
            _stopStartBtn.Click += async delegate { await ToggleTunnelRunningAsync(); };
            right.Children.Add(_stopStartBtn);

            Grid.SetColumn(right, 1);
            grid.Children.Add(right);
            return grid;
        }

        private Border BuildProgressBanner()
        {
            Border box = new Border
            {
                Background = Freeze(16, 30, 50),
                BorderBrush = Cerulean,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 11, 14, 11),
                Margin = new Thickness(0, 0, 0, 14),
                Visibility = Visibility.Collapsed
            };
            StackPanel stack = new StackPanel();
            _progressLabel = new TextBlock
            {
                Text = "正在自动下载 Cloudflare 组件...",
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = Freeze(191, 224, 255),
                Margin = new Thickness(0, 0, 0, 7)
            };
            stack.Children.Add(_progressLabel);

            _progressBar = new ProgressBar
            {
                Height = 8,
                Minimum = 0,
                Maximum = 100,
                Value = 0,
                Foreground = Cerulean,
                Background = Freeze(28, 42, 64),
                BorderThickness = new Thickness(0)
            };
            stack.Children.Add(_progressBar);
            box.Child = stack;
            return box;
        }

        private Border BuildStep1Card()
        {
            Border card = new Border
            {
                Background = CeruleanCardBg,
                BorderBrush = Cerulean,
                BorderThickness = new Thickness(1.8),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(20, 16, 20, 16),
                Margin = new Thickness(0, 0, 0, 14)
            };

            StackPanel stack = new StackPanel();

            StackPanel head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 10) };
            Border badge = new Border
            {
                Background = CeruleanBtn,
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(8, 2, 8, 2),
                Margin = new Thickness(0, 0, 10, 0)
            };
            badge.Child = new TextBlock
            {
                Text = "第 1 步",
                FontSize = 11.5,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White
            };
            head.Children.Add(badge);

            head.Children.Add(new TextBlock
            {
                Text = "连接地址（填到 Gemini 自定义 MCP 的 URL）",
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                Foreground = Freeze(210, 232, 255),
                VerticalAlignment = VerticalAlignment.Center
            });
            stack.Children.Add(head);

            Grid row = new Grid();
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            Border valueWrap = new Border
            {
                Background = BgInset,
                BorderBrush = Freeze(48, 95, 150),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(12, 11, 12, 11),
                Margin = new Thickness(0, 0, 12, 0)
            };
            _urlTextBox = new TextBox
            {
                Text = "正在生成公网 HTTPS 地址...",
                IsReadOnly = true,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = Freeze(255, 255, 255),
                FontFamily = FontMono,
                FontSize = 12.5,
                FontWeight = FontWeights.Bold,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            valueWrap.Child = _urlTextBox;
            Grid.SetColumn(valueWrap, 0);
            row.Children.Add(valueWrap);

            _copyUrlBtn = MakeBigButton("复制地址", CeruleanBtn, CeruleanBtnHover, Brushes.White, 124);
            _copyUrlBtn.Click += delegate { CopyUrlToClipboard(); };
            Grid.SetColumn(_copyUrlBtn, 1);
            row.Children.Add(_copyUrlBtn);
            stack.Children.Add(row);

            _urlHint = new TextBlock
            {
                Text = "打开 Gemini 桌面版 → 自定义 MCP 连接器 → 粘贴上方地址 → 下一步",
                FontSize = 12,
                Foreground = Freeze(155, 190, 230),
                Margin = new Thickness(2, 9, 0, 0)
            };
            stack.Children.Add(_urlHint);

            card.Child = stack;
            return card;
        }

        private Border BuildStep2Card()
        {
            Border card = new Border
            {
                Background = AmberCardBg,
                BorderBrush = Amber,
                BorderThickness = new Thickness(1.8),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(20, 16, 20, 16),
                Margin = new Thickness(0, 0, 0, 14)
            };

            StackPanel stack = new StackPanel();

            Grid head = new Grid { Margin = new Thickness(0, 0, 0, 10) };
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel headLeft = new StackPanel { Orientation = Orientation.Horizontal };
            Border badge = new Border
            {
                Background = AmberBtn,
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(8, 2, 8, 2),
                Margin = new Thickness(0, 0, 10, 0)
            };
            badge.Child = new TextBlock
            {
                Text = "第 2 步",
                FontSize = 11.5,
                FontWeight = FontWeights.Bold,
                Foreground = Freeze(20, 15, 6)
            };
            headLeft.Children.Add(badge);

            headLeft.Children.Add(new TextBlock
            {
                Text = "授权口令（粘贴到 Gemini 弹出的授权页）",
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                Foreground = Freeze(254, 232, 185),
                VerticalAlignment = VerticalAlignment.Center
            });
            Grid.SetColumn(headLeft, 0);
            head.Children.Add(headLeft);

            _toggleTokenBtn = new Button
            {
                Content = "显示明文",
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = Amber,
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Cursor = Cursors.Hand,
                Padding = new Thickness(6, 2, 2, 2)
            };
            _toggleTokenBtn.Click += delegate
            {
                _tokenVisible = !_tokenVisible;
                _toggleTokenBtn.Content = _tokenVisible ? "隐藏" : "显示明文";
                RenderTokenText();
            };
            Grid.SetColumn(_toggleTokenBtn, 1);
            head.Children.Add(_toggleTokenBtn);
            stack.Children.Add(head);

            Grid row = new Grid();
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            Border valueWrap = new Border
            {
                Background = BgInset,
                BorderBrush = Freeze(126, 88, 22),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(12, 11, 12, 11),
                Margin = new Thickness(0, 0, 12, 0)
            };
            _tokenTextBox = new TextBox
            {
                Text = "加载中...",
                IsReadOnly = true,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = Freeze(255, 243, 205),
                FontFamily = FontMono,
                FontSize = 15,
                FontWeight = FontWeights.Bold,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            valueWrap.Child = _tokenTextBox;
            Grid.SetColumn(valueWrap, 0);
            row.Children.Add(valueWrap);

            _copyTokenBtn = MakeBigButton("复制口令", AmberBtn, AmberBtnHover, Freeze(20, 14, 4), 124);
            _copyTokenBtn.Click += delegate { CopyTokenToClipboard(); };
            Grid.SetColumn(_copyTokenBtn, 1);
            row.Children.Add(_copyTokenBtn);
            stack.Children.Add(row);

            stack.Children.Add(new TextBlock
            {
                Text = "注意：填的是这个口令（不是 Google 密码）。直接点「复制口令」即可粘贴。",
                FontSize = 12,
                Foreground = Freeze(220, 190, 130),
                Margin = new Thickness(2, 9, 0, 0)
            });

            card.Child = stack;
            return card;
        }

        private Border BuildQuickRow()
        {
            Border card = new Border
            {
                Background = BgCard,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(16, 13, 16, 13)
            };

            Grid grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            // Left: shared folder
            StackPanel folderPanel = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 16, 0) };
            folderPanel.Children.Add(new TextBlock
            {
                Text = "共享给 Gemini 的本地文件夹",
                FontSize = 11.5,
                Foreground = InkMuted,
                Margin = new Thickness(0, 0, 0, 3)
            });
            StackPanel fRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            _rootPathText = new TextBlock
            {
                Text = "加载中...",
                FontFamily = FontMono,
                FontSize = 12.5,
                Foreground = InkPrimary,
                TextTrimming = TextTrimming.CharacterEllipsis,
                MaxWidth = 340,
                VerticalAlignment = VerticalAlignment.Center
            };
            fRow.Children.Add(_rootPathText);

            Button pickBtn = MakeSmallButton("选择");
            pickBtn.Margin = new Thickness(10, 0, 6, 0);
            pickBtn.Click += async delegate { await PickSharedFolderAsync(); };
            fRow.Children.Add(pickBtn);

            Button openBtn = MakeSmallButton("打开");
            openBtn.Click += async delegate { await SafeActionAsync(delegate { return _backend.OpenFolderAsync("root"); }, null); };
            fRow.Children.Add(openBtn);

            folderPanel.Children.Add(fRow);
            Grid.SetColumn(folderPanel, 0);
            grid.Children.Add(folderPanel);

            // Right: write toggle
            StackPanel writePanel = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };
            StackPanel writeLabels = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 10, 0) };
            writeLabels.Children.Add(new TextBlock
            {
                Text = "允许写入文件",
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = InkPrimary,
                HorizontalAlignment = HorizontalAlignment.Right
            });
            _writeStateText = new TextBlock
            {
                Text = "可读写",
                FontSize = 11,
                Foreground = Emerald,
                HorizontalAlignment = HorizontalAlignment.Right
            };
            writeLabels.Children.Add(_writeStateText);
            writePanel.Children.Add(writeLabels);

            _writeSwitchTrack = new Border
            {
                Width = 48,
                Height = 26,
                CornerRadius = new CornerRadius(13),
                Background = Emerald,
                Cursor = Cursors.Hand,
                Padding = new Thickness(3)
            };
            _writeSwitchThumb = new Ellipse
            {
                Width = 20,
                Height = 20,
                Fill = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Right
            };
            _writeSwitchTrack.Child = _writeSwitchThumb;
            _writeSwitchTrack.MouseLeftButtonUp += async delegate { await ToggleAllowWriteAsync(); };
            writePanel.Children.Add(_writeSwitchTrack);

            Grid.SetColumn(writePanel, 1);
            grid.Children.Add(writePanel);

            card.Child = grid;
            return card;
        }

        private Border BuildAdvancedDrawer()
        {
            Border panel = new Border
            {
                Background = BgCard,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(16, 14, 16, 14),
                Margin = new Thickness(0, 8, 0, 0)
            };

            StackPanel stack = new StackPanel();

            // CF status row
            Grid cfRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            cfRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            cfRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel cfLeft = new StackPanel();
            cfLeft.Children.Add(new TextBlock
            {
                Text = "Cloudflare 环境",
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = InkPrimary
            });
            _cfInfoText = new TextBlock
            {
                Text = "检测中...",
                FontFamily = FontMono,
                FontSize = 11.5,
                Foreground = InkMuted,
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            cfLeft.Children.Add(_cfInfoText);
            Grid.SetColumn(cfLeft, 0);
            cfRow.Children.Add(cfLeft);

            _redownloadCfBtn = MakeSmallButton("重新下载 CF");
            _redownloadCfBtn.Click += async delegate { await RestartTunnelAsync(true); };
            Grid.SetColumn(_redownloadCfBtn, 1);
            cfRow.Children.Add(_redownloadCfBtn);
            stack.Children.Add(cfRow);

            // Tunnel mode + manual domain
            Grid modeRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            modeRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(175) });
            modeRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            modeRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _providerCombo = new ComboBox
            {
                Height = 30,
                Margin = new Thickness(0, 0, 8, 0),
                FontSize = 12
            };
            _providerCombo.Items.Add(new ComboBoxItem { Content = "自动（优先 Cloudflare）", Tag = "auto" });
            _providerCombo.Items.Add(new ComboBoxItem { Content = "仅 Cloudflare", Tag = "cloudflare" });
            _providerCombo.Items.Add(new ComboBoxItem { Content = "仅 localhost.run", Tag = "localhost.run" });
            _providerCombo.SelectedIndex = 0;
            _providerCombo.SelectionChanged += async delegate
            {
                if (_updatingControls) return;
                ComboBoxItem item = _providerCombo.SelectedItem as ComboBoxItem;
                if (item != null)
                {
                    _currentProvider = Convert.ToString(item.Tag);
                    Dictionary<string, object> patch = new Dictionary<string, object>();
                    patch["tunnelProvider"] = _currentProvider;
                    await SafeActionAsync(delegate { return _backend.UpdateConfigAsync(patch); }, null);
                }
            };
            Grid.SetColumn(_providerCombo, 0);
            modeRow.Children.Add(_providerCombo);

            _manualUrlBox = new TextBox
            {
                Height = 30,
                Background = BgInset,
                Foreground = InkPrimary,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                Padding = new Thickness(8, 5, 8, 5),
                FontFamily = FontMono,
                FontSize = 12,
                VerticalContentAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 8, 0),
                ToolTip = "可选：填入自定义固定 HTTPS 隧道地址"
            };
            Grid.SetColumn(_manualUrlBox, 1);
            modeRow.Children.Add(_manualUrlBox);

            Button applyManualBtn = MakeSmallButton("应用固定域名");
            applyManualBtn.Click += async delegate
            {
                string val = (_manualUrlBox.Text ?? string.Empty).Trim();
                await SafeActionAsync(delegate { return _backend.SetManualTunnelAsync(val); },
                    string.IsNullOrEmpty(val) ? "已清除固定域名" : "已应用固定域名");
                await RefreshStatusAndLogsAsync();
            };
            Grid.SetColumn(applyManualBtn, 2);
            modeRow.Children.Add(applyManualBtn);
            stack.Children.Add(modeRow);

            // Security / actions row
            StackPanel actRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                Margin = new Thickness(0, 0, 0, 10)
            };

            Button regenBtn = MakeSmallButton("重新生成口令");
            regenBtn.Margin = new Thickness(0, 0, 8, 0);
            regenBtn.Click += async delegate { await RegenerateTokenWithConfirmAsync(); };
            actRow.Children.Add(regenBtn);

            Button revokeBtn = MakeSmallButton("吊销全部授权");
            revokeBtn.Margin = new Thickness(0, 0, 8, 0);
            revokeBtn.Click += async delegate { await RevokeAllWithConfirmAsync(); };
            actRow.Children.Add(revokeBtn);

            Button agyBtn = MakeSmallButton("写入 Antigravity 配置");
            agyBtn.Margin = new Thickness(0, 0, 12, 0);
            agyBtn.Click += async delegate
            {
                await SafeActionAsync(delegate { return _backend.ApplyAntigravityAsync(); },
                    "已写入本机 Antigravity mcp_config.json（已自动备份）");
            };
            actRow.Children.Add(agyBtn);

            _oauthSummaryText = new TextBlock
            {
                Text = "已授权: 0",
                FontSize = 11.5,
                Foreground = InkMuted,
                VerticalAlignment = VerticalAlignment.Center
            };
            actRow.Children.Add(_oauthSummaryText);
            stack.Children.Add(actRow);

            // Logs header
            Grid logHead = new Grid { Margin = new Thickness(0, 2, 0, 6) };
            logHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            logHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            logHead.Children.Add(new TextBlock
            {
                Text = "运行日志",
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = InkMuted,
                VerticalAlignment = VerticalAlignment.Center
            });
            Button copyLogBtn = MakeSmallButton("复制日志");
            copyLogBtn.Click += delegate
            {
                try
                {
                    System.Windows.Clipboard.SetText(_logBox.Text ?? string.Empty);
                    copyLogBtn.Content = "已复制";
                    DispatcherTimer t = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1.5) };
                    t.Tick += delegate { t.Stop(); copyLogBtn.Content = "复制日志"; };
                    t.Start();
                }
                catch { }
            };
            Grid.SetColumn(copyLogBtn, 1);
            logHead.Children.Add(copyLogBtn);
            stack.Children.Add(logHead);

            _logBox = new TextBox
            {
                Height = 140,
                IsReadOnly = true,
                TextWrapping = TextWrapping.NoWrap,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                Background = BgInset,
                Foreground = Freeze(185, 200, 220),
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                FontFamily = FontMono,
                FontSize = 11,
                Padding = new Thickness(8)
            };
            stack.Children.Add(_logBox);

            panel.Child = stack;
            return panel;
        }

        private Button MakeBigButton(string text, Brush bg, Brush hoverBg, Brush fg, double width)
        {
            Button btn = new Button
            {
                Content = text,
                Width = width,
                Height = 46,
                Background = bg,
                Foreground = fg,
                FontSize = 14.5,
                FontWeight = FontWeights.Bold,
                BorderThickness = new Thickness(0),
                Cursor = Cursors.Hand
            };

            ControlTemplate tpl = new ControlTemplate(typeof(Button));
            FrameworkElementFactory border = new FrameworkElementFactory(typeof(Border));
            border.Name = "bd";
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(8));
            border.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });
            FrameworkElementFactory cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            border.AppendChild(cp);
            tpl.VisualTree = border;
            btn.Template = tpl;

            btn.MouseEnter += delegate
            {
                if (btn.Background == bg) btn.Background = hoverBg;
            };
            btn.MouseLeave += delegate
            {
                if (btn.Background == hoverBg) btn.Background = bg;
            };
            return btn;
        }

        private Button MakeSmallButton(string text)
        {
            Button btn = new Button
            {
                Content = text,
                Height = 28,
                Padding = new Thickness(10, 0, 10, 0),
                Background = Freeze(32, 42, 56),
                Foreground = InkPrimary,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                FontSize = 12,
                Cursor = Cursors.Hand
            };

            ControlTemplate tpl = new ControlTemplate(typeof(Button));
            FrameworkElementFactory border = new FrameworkElementFactory(typeof(Border));
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(6));
            border.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            border.SetValue(Border.PaddingProperty, new Thickness(10, 0, 10, 0));
            border.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });
            border.SetBinding(Border.BorderBrushProperty, new System.Windows.Data.Binding("BorderBrush")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });
            FrameworkElementFactory cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            border.AppendChild(cp);
            tpl.VisualTree = border;
            btn.Template = tpl;
            return btn;
        }

        private void ToggleDrawer()
        {
            _drawerOpen = !_drawerOpen;
            _drawerPanel.Visibility = _drawerOpen ? Visibility.Visible : Visibility.Collapsed;
            _drawerToggleBtn.Content = _drawerOpen
                ? "▾  收起更多设置 / 日志"
                : "▸  更多设置 / 日志（CF 环境 · 备用通道 · 重置口令）";
        }

        // ==================== STARTUP & AUTO CF SETUP ====================

        private async Task InitializeAndAutoStartAsync(bool forceRedownloadCf)
        {
            if (_isBusyStarting) return;
            _isBusyStarting = true;
            _restartBtn.IsEnabled = false;
            _redownloadCfBtn.IsEnabled = false;

            try
            {
                SetBanner(Amber, "正在初始化本地服务...", "准备 MCP 沙箱与 OAuth 2.1 接口");

                // 1) Auto-check and auto-download official cloudflared.exe if missing
                string existingCf = CfInstaller.LocateExisting(_dataDir);
                if (string.IsNullOrEmpty(existingCf) || forceRedownloadCf)
                {
                    _progressContainer.Visibility = Visibility.Visible;
                    _progressBar.Value = 0;
                    SetBanner(Cerulean, "正在自动配置 Cloudflare 环境...", "首次运行需下载一次官方 cloudflared 组件");

                    Progress<CfDownloadProgress> prog = new Progress<CfDownloadProgress>(delegate(CfDownloadProgress p)
                    {
                        _progressBar.Value = p.Percent;
                        string detail = p.Message;
                        if (p.TotalBytes > 0)
                        {
                            double gotMb = p.DownloadedBytes / 1048576.0;
                            double totMb = p.TotalBytes / 1048576.0;
                            double spdMb = p.BytesPerSecond / 1048576.0;
                            detail = string.Format("{0} {1}%  ({2:F1} / {3:F1} MB{4})",
                                p.Message,
                                p.Percent,
                                gotMb,
                                totMb,
                                spdMb > 0.05 ? string.Format(" · {0:F1} MB/s", spdMb) : string.Empty);
                        }
                        _progressLabel.Text = detail;
                    });

                    try
                    {
                        existingCf = await CfInstaller.EnsureInstalledAsync(_dataDir, forceRedownloadCf, prog, _lifetimeCts.Token);
                        _currentCfPath = existingCf;
                    }
                    catch (Exception dlEx)
                    {
                        AppendLocalLog("[CF] 自动下载失败: " + dlEx.Message + "（将尝试使用备用通道 localhost.run）");
                        SetBanner(Amber, "Cloudflare 下载失败，切换备用通道...", dlEx.Message);
                    }
                    finally
                    {
                        _progressContainer.Visibility = Visibility.Collapsed;
                    }
                }
                else
                {
                    _currentCfPath = existingCf;
                }

                // 2) Start embedded backend core if not running
                _backend.CloudflaredPath = _currentCfPath;
                if (!_backend.IsRunning)
                {
                    SetBanner(Amber, "正在启动本地 MCP 服务...", "绑定 127.0.0.1（管理接口仅本机隔离）");
                    await _backend.StartAsync(_lifetimeCts.Token);
                }

                // 3) Load token + initial status
                _currentToken = await _backend.GetTokenAsync();
                RenderTokenText();
                await RefreshStatusAndLogsAsync();

                // 4) Auto-start tunnel if no manual URL configured
                if (string.IsNullOrWhiteSpace(_currentPublicUrl) || forceRedownloadCf)
                {
                    SetBanner(Cerulean, "正在建立公网 HTTPS 隧道...", "连接 Cloudflare 中，通常需要 3~8 秒");
                    await _backend.StartTunnelAsync(_currentProvider);
                }

                await RefreshStatusAndLogsAsync();
            }
            catch (Exception ex)
            {
                SetBanner(Coral, "启动出错", ex.Message);
                AppendLocalLog("[error] " + ex.Message);
            }
            finally
            {
                _isBusyStarting = false;
                _restartBtn.IsEnabled = true;
                _redownloadCfBtn.IsEnabled = true;
            }
        }

        private async Task RestartTunnelAsync(bool forceRedownloadCf)
        {
            if (forceRedownloadCf || string.IsNullOrEmpty(CfInstaller.LocateExisting(_dataDir)))
            {
                await InitializeAndAutoStartAsync(forceRedownloadCf);
                return;
            }
            _restartBtn.IsEnabled = false;
            try
            {
                SetBanner(Cerulean, "正在重启公网隧道...", "请稍候...");
                await _backend.StartTunnelAsync(_currentProvider);
                await RefreshStatusAndLogsAsync();
            }
            catch (Exception ex)
            {
                SetBanner(Coral, "隧道启动失败", ex.Message);
            }
            finally
            {
                _restartBtn.IsEnabled = true;
            }
        }

        private async Task ToggleTunnelRunningAsync()
        {
            try
            {
                if (_lastTunnelStatus == "connected" || _lastTunnelStatus == "starting")
                {
                    await _backend.StopTunnelAsync();
                }
                else
                {
                    await RestartTunnelAsync(false);
                }
                await RefreshStatusAndLogsAsync();
            }
            catch (Exception ex)
            {
                SetBanner(Coral, "操作失败", ex.Message);
            }
        }

        private async Task RefreshStatusAndLogsAsync()
        {
            if (!_backend.IsRunning) return;
            try
            {
                Dictionary<string, object> st = await _backend.GetStatusAsync();
                ApplyStatus(st);

                if (_drawerOpen)
                {
                    List<string> serverLines = await _backend.GetLogsAsync("server", 80);
                    List<string> tunnelLines = await _backend.GetLogsAsync("tunnel", 80);
                    StringBuilder sb = new StringBuilder();
                    foreach (string s in tunnelLines) sb.AppendLine(s);
                    foreach (string s in serverLines) sb.AppendLine(s);
                    string text = sb.ToString();
                    if (_logBox.Text != text)
                    {
                        _logBox.Text = text;
                        _logBox.ScrollToEnd();
                    }
                }
            }
            catch { }
        }

        private void ApplyStatus(Dictionary<string, object> st)
        {
            if (st == null) return;

            _currentRoot = st.ContainsKey("root") ? Convert.ToString(st["root"]) : string.Empty;
            _currentAllowWrite = st.ContainsKey("allowWrite") && Convert.ToBoolean(st["allowWrite"]);
            _currentProvider = st.ContainsKey("tunnelProvider") ? Convert.ToString(st["tunnelProvider"]) : "auto";
            string manualUrl = st.ContainsKey("manualTunnelUrl") ? Convert.ToString(st["manualTunnelUrl"]) : string.Empty;
            string cfPath = st.ContainsKey("cloudflaredPath") ? Convert.ToString(st["cloudflaredPath"]) : string.Empty;
            if (!string.IsNullOrEmpty(cfPath)) _currentCfPath = cfPath;

            _rootPathText.Text = _currentRoot;
            UpdateWriteToggleVisual();

            _updatingControls = true;
            for (int i = 0; i < _providerCombo.Items.Count; i++)
            {
                ComboBoxItem item = _providerCombo.Items[i] as ComboBoxItem;
                if (item != null && Convert.ToString(item.Tag) == _currentProvider)
                {
                    _providerCombo.SelectedIndex = i;
                    break;
                }
            }
            if (!_manualUrlBox.IsFocused && _manualUrlBox.Text != manualUrl)
            {
                _manualUrlBox.Text = manualUrl;
            }
            _updatingControls = false;

            if (!string.IsNullOrEmpty(_currentCfPath) && File.Exists(_currentCfPath))
            {
                double mb = new FileInfo(_currentCfPath).Length / 1048576.0;
                _cfInfoText.Text = string.Format("已就绪 ({0:F1} MB) · {1}", mb, _currentCfPath);
                _cfInfoText.Foreground = Emerald;
            }
            else
            {
                _cfInfoText.Text = "未检测到 cloudflared.exe（点击右侧自动下载）";
                _cfInfoText.Foreground = Amber;
            }

            if (st.ContainsKey("oauthCounts") && st["oauthCounts"] is Dictionary<string, object>)
            {
                Dictionary<string, object> oc = (Dictionary<string, object>)st["oauthCounts"];
                int clients = oc.ContainsKey("clients") ? Convert.ToInt32(oc["clients"]) : 0;
                int refresh = oc.ContainsKey("refreshTokens") ? Convert.ToInt32(oc["refreshTokens"]) : 0;
                _oauthSummaryText.Text = string.Format("已授权客户端: {0}  ·  有效令牌: {1}", clients, refresh);
            }

            if (st.ContainsKey("tunnel") && st["tunnel"] is Dictionary<string, object>)
            {
                Dictionary<string, object> tun = (Dictionary<string, object>)st["tunnel"];
                string status = tun.ContainsKey("status") ? Convert.ToString(tun["status"]) : "stopped";
                string provider = tun.ContainsKey("provider") ? Convert.ToString(tun["provider"]) : string.Empty;
                string mcpUrl = tun.ContainsKey("mcpUrl") ? Convert.ToString(tun["mcpUrl"]) : string.Empty;
                string err = tun.ContainsKey("error") ? Convert.ToString(tun["error"]) : string.Empty;

                _lastTunnelStatus = status;
                _currentPublicUrl = mcpUrl ?? string.Empty;

                if (status == "connected" && !string.IsNullOrEmpty(mcpUrl))
                {
                    _urlTextBox.Text = mcpUrl;
                    _urlCard.BorderBrush = provider == "localhost.run" ? Amber : Cerulean;
                    _stopStartBtn.Content = "停止";
                    if (provider == "cloudflare")
                    {
                        SetBanner(Emerald, "已就绪 · 可以连接到 Gemini", "Cloudflare HTTPS 隧道运行正常");
                        _urlHint.Text = "打开 Gemini → 自定义 MCP 连接器 → 粘贴上方地址 → 下一步";
                    }
                    else if (provider == "localhost.run")
                    {
                        SetBanner(Amber, "已就绪（备用通道）", "当前走 localhost.run，可能限速或轮换域名，建议用 Cloudflare");
                        _urlHint.Text = "已连接备用通道，建议展开下方检查 Cloudflare 环境";
                    }
                    else
                    {
                        SetBanner(Emerald, "已就绪 · 使用固定域名", "手动隧道地址已生效");
                    }
                }
                else if (status == "starting" || (_isBusyStarting && string.IsNullOrEmpty(mcpUrl)))
                {
                    _urlTextBox.Text = "正在建立公网 HTTPS 地址，请稍候...";
                    _stopStartBtn.Content = "停止";
                    if (!_isBusyStarting) SetBanner(Cerulean, "正在建立公网 HTTPS 隧道...", "连接 " + provider + " 中...");
                }
                else if (status == "error")
                {
                    _urlTextBox.Text = "隧道未连接（点击右上角「重启隧道」）";
                    _stopStartBtn.Content = "启动";
                    if (!_isBusyStarting) SetBanner(Coral, "隧道连接失败", string.IsNullOrEmpty(err) ? "请检查网络或代理" : err);
                }
                else
                {
                    _urlTextBox.Text = "已停止（点击右上角「启动」恢复）";
                    _stopStartBtn.Content = "启动";
                    if (!_isBusyStarting) SetBanner(InkMuted, "服务待机中", string.IsNullOrEmpty(err) ? "点击「启动」重新生成 Gemini 地址" : err);
                }
            }
        }

        private void SetBanner(Brush dotColor, string title, string subtitle)
        {
            _statusDot.Fill = dotColor;
            _statusTitle.Text = title;
            _statusSub.Text = subtitle ?? string.Empty;
        }

        private void RenderTokenText()
        {
            if (string.IsNullOrEmpty(_currentToken))
            {
                _tokenTextBox.Text = "未加载";
                return;
            }
            if (_tokenVisible)
            {
                _tokenTextBox.Text = _currentToken;
            }
            else if (_currentToken.Length > 12)
            {
                _tokenTextBox.Text = _currentToken.Substring(0, 6) + "  ••••••••••  " + _currentToken.Substring(_currentToken.Length - 6);
            }
            else
            {
                _tokenTextBox.Text = "••••••••••••";
            }
        }

        private void UpdateWriteToggleVisual()
        {
            if (_currentAllowWrite)
            {
                _writeSwitchTrack.Background = Emerald;
                _writeSwitchThumb.HorizontalAlignment = HorizontalAlignment.Right;
                _writeStateText.Text = "可读写";
                _writeStateText.Foreground = Emerald;
            }
            else
            {
                _writeSwitchTrack.Background = Freeze(72, 84, 102);
                _writeSwitchThumb.HorizontalAlignment = HorizontalAlignment.Left;
                _writeStateText.Text = "只读";
                _writeStateText.Foreground = Amber;
            }
        }

        private void CopyUrlToClipboard()
        {
            if (string.IsNullOrEmpty(_currentPublicUrl))
            {
                MessageBox.Show(this, "公网地址尚未就绪，请稍等几秒或点击「重启隧道」。", "Local Share MCP", MessageBoxButton.OK, MessageBoxImage.Information);
                return;
            }
            try
            {
                System.Windows.Clipboard.SetText(_currentPublicUrl);
                _copyUrlBtn.Content = "已复制 ✓";
                _copyUrlBtn.Background = Emerald;
                _copyResetTimerUrl.Stop();
                _copyResetTimerUrl.Start();
            }
            catch { }
        }

        private void CopyTokenToClipboard()
        {
            if (string.IsNullOrEmpty(_currentToken)) return;
            try
            {
                System.Windows.Clipboard.SetText(_currentToken);
                _copyTokenBtn.Content = "已复制 ✓";
                _copyTokenBtn.Background = Emerald;
                _copyResetTimerToken.Stop();
                _copyResetTimerToken.Start();
            }
            catch { }
        }

        private async Task PickSharedFolderAsync()
        {
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择要共享给 Gemini 的本地文件夹";
                if (!string.IsNullOrEmpty(_currentRoot) && Directory.Exists(_currentRoot))
                {
                    dlg.SelectedPath = _currentRoot;
                }
                if (dlg.ShowDialog() == System.Windows.Forms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                {
                    Dictionary<string, object> patch = new Dictionary<string, object>();
                    patch["root"] = dlg.SelectedPath;
                    await SafeActionAsync(delegate { return _backend.UpdateConfigAsync(patch); }, null);
                    await RefreshStatusAndLogsAsync();
                }
            }
        }

        private async Task ToggleAllowWriteAsync()
        {
            bool next = !_currentAllowWrite;
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["allowWrite"] = next;
            await SafeActionAsync(delegate { return _backend.UpdateConfigAsync(patch); }, null);
            await RefreshStatusAndLogsAsync();
        }

        private async Task RegenerateTokenWithConfirmAsync()
        {
            MessageBoxResult r = MessageBox.Show(
                this,
                "确定要重新生成访问口令吗？\n\n选择「是」会同时吊销已有的 Gemini OAuth 授权（更安全）；\n选择「否」取消操作。",
                "重新生成访问口令",
                MessageBoxButton.YesNo,
                MessageBoxImage.Warning);
            if (r != MessageBoxResult.Yes) return;

            try
            {
                Dictionary<string, object> res = await _backend.RegenerateTokenAsync(true);
                _currentToken = Convert.ToString(res["token"]);
                RenderTokenText();
                MessageBox.Show(this, "已生成新口令并吊销旧授权。\n请复制新口令在 Gemini 中重新授权。", "Local Share MCP", MessageBoxButton.OK, MessageBoxImage.Information);
                await RefreshStatusAndLogsAsync();
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "操作失败", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private async Task RevokeAllWithConfirmAsync()
        {
            MessageBoxResult r = MessageBox.Show(
                this,
                "确定要吊销全部已授权的 Gemini 客户端和令牌吗？\n下次连接需要重新输入访问口令。",
                "吊销全部授权",
                MessageBoxButton.YesNo,
                MessageBoxImage.Warning);
            if (r != MessageBoxResult.Yes) return;
            await SafeActionAsync(delegate { return _backend.RevokeAllOAuthAsync(); }, "已吊销全部授权");
            await RefreshStatusAndLogsAsync();
        }

        private async Task SafeActionAsync(Func<Task<Dictionary<string, object>>> action, string successMsg)
        {
            try
            {
                await action();
                if (!string.IsNullOrEmpty(successMsg))
                {
                    MessageBox.Show(this, successMsg, "Local Share MCP", MessageBoxButton.OK, MessageBoxImage.Information);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "操作失败", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private void OnBackendLog(string line)
        {
            AppendLocalLog(line);
        }

        private void AppendLocalLog(string line)
        {
            Dispatcher.BeginInvoke(new Action(delegate
            {
                if (_logBox == null) return;
                if (_logBox.Text.Length > 20000)
                {
                    _logBox.Text = _logBox.Text.Substring(_logBox.Text.Length - 12000);
                }
                _logBox.AppendText(line + Environment.NewLine);
                if (_drawerOpen) _logBox.ScrollToEnd();
            }));
        }
    }
}
