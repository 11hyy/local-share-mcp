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
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private readonly string _dataDir;
        private readonly bool _startInHarness;
        private readonly BackendHost _backend;
        private readonly CancellationTokenSource _lifetimeCts = new CancellationTokenSource();
        private readonly DispatcherTimer _pollTimer;
        private readonly NotifyIcon _trayIcon;
        private readonly Icon _appIcon;

        private bool _isExiting;
        private bool _balloonShown;
        private bool _inHarnessMode;
        private bool _hasAutoEnteredHarness;
        private bool _settingsModalOpen;
        private bool _tokenVisible;
        private bool _isBusyStarting;
        private bool _updatingControls;

        private int _baselineRequests = -1;
        private int _baselineAccessTokens = -1;
        private int _lastActivityId;
        private int _oauthClientsCount;
        private int _oauthRefreshCount;
        private int _totalRequests;
        private int _toolCalls;

        private string _currentPublicUrl = string.Empty;
        private string _currentEpochId = string.Empty;
        private bool _epochGuardActive;
        private int _blockedWrites;
        private string _currentToken = string.Empty;
        private string _currentRoot = string.Empty;
        private bool _currentAllowWrite;
        private string _currentProvider = "auto";
        private string _currentCfPath = string.Empty;
        private string _lastTunnelStatus = string.Empty;
        private string _lastTunnelProvider = string.Empty;
        private string _activeTaskId = string.Empty;
        private string _activeFilter = "all";
        private string _inspectorRelPath = ".";
        private string _inspectorParent = null;

        private readonly List<TaskWorkspace> _tasks = new List<TaskWorkspace>();
        private readonly List<ActivityItem> _activities = new List<ActivityItem>();
        private readonly List<string> _enabledTools = new List<string>();
        private readonly List<string> _allToolNames = new List<string>
        {
            "shared_info", "list_files", "read_text_file", "file_info", "find_files",
            "write_text_file", "make_directory", "move_file", "delete_file"
        };

        // Palette — Precision Obsidian Harness
        private static readonly Brush BgCanvas = Freeze(11, 15, 21);
        private static readonly Brush BgSidebar = Freeze(14, 19, 27);
        private static readonly Brush BgCard = Freeze(20, 26, 36);
        private static readonly Brush BgCardHover = Freeze(26, 34, 48);
        private static readonly Brush BgInset = Freeze(9, 13, 19);
        private static readonly Brush BorderSubtle = Freeze(38, 49, 65);
        private static readonly Brush BorderStrong = Freeze(58, 74, 98);
        private static readonly Brush InkPrimary = Freeze(244, 247, 251);
        private static readonly Brush InkSecondary = Freeze(188, 200, 218);
        private static readonly Brush InkMuted = Freeze(132, 147, 168);

        private static readonly Brush Emerald = Freeze(34, 197, 139);
        private static readonly Brush EmeraldBg = Freeze(14, 44, 34);
        private static readonly Brush Cerulean = Freeze(59, 158, 255);
        private static readonly Brush CeruleanCardBg = Freeze(15, 32, 56);
        private static readonly Brush CeruleanBtn = Freeze(37, 120, 235);
        private static readonly Brush CeruleanBtnHover = Freeze(56, 140, 250);
        private static readonly Brush Amber = Freeze(245, 166, 35);
        private static readonly Brush AmberCardBg = Freeze(40, 30, 12);
        private static readonly Brush AmberBtn = Freeze(217, 138, 16);
        private static readonly Brush AmberBtnHover = Freeze(242, 164, 38);
        private static readonly Brush Coral = Freeze(240, 86, 92);
        private static readonly Brush CoralBg = Freeze(48, 20, 24);
        private static readonly Brush Indigo = Freeze(129, 140, 248);

        private static readonly FontFamily FontUi = new FontFamily("Segoe UI Variable Text, Microsoft YaHei UI, Segoe UI");
        private static readonly FontFamily FontMono = new FontFamily("Cascadia Mono, Consolas, Courier New");

        // Root switcher
        private Grid _rootGrid;
        private UIElement _connectView;
        private UIElement _harnessView;
        private Border _settingsOverlay;
        private Border _toastBanner;
        private TextBlock _toastText;
        private DispatcherTimer _toastTimer;

        // Stage 1: Connect Screen controls
        private Ellipse _cStatusDot;
        private TextBlock _cStatusTitle;
        private TextBlock _cStatusSub;
        private Button _cRestartBtn;
        private Button _cStopStartBtn;
        private Border _cProgressContainer;
        private ProgressBar _cProgressBar;
        private TextBlock _cProgressLabel;
        private Border _cUrlCard;
        private TextBox _cUrlBox;
        private Button _cCopyUrlBtn;
        private TextBox _cTokenBox;
        private Button _cToggleTokenBtn;
        private Button _cCopyTokenBtn;
        private TextBlock _cRootText;
        private Border _cWriteTrack;
        private Ellipse _cWriteThumb;
        private TextBlock _cWriteLabel;

        // Stage 2: Harness Workspace controls
        private Ellipse _hConnDot;
        private TextBlock _hConnText;
        private StackPanel _hTaskList;
        private Button _hStandbyBtn;
        private TextBlock _hTaskTitle;
        private TextBlock _hTaskFolderText;
        private Button _hModeReadBtn;
        private Button _hModeWriteBtn;
        private TextBlock _hStripTunnel;
        private TextBlock _hStripTools;
        private TextBlock _hStripClients;
        private TextBlock _hStripCalls;
        private TextBlock _hStripEpoch;
        private StackPanel _hFilterRow;
        private ScrollViewer _hTimelineScroll;
        private StackPanel _hTimelinePanel;
        private TextBlock _hComposerHint;
        private TextBlock _hInspectorPermBadge;
        private Border _hInspectorPermWrap;
        private TextBlock _hBreadcrumb;
        private StackPanel _hFileList;
        private Border _hPreviewBox;
        private TextBlock _hPreviewTitle;
        private TextBox _hPreviewText;
        private WrapPanel _hToolMatrix;

        // Settings & Logs overlay controls
        private TextBlock _sCfInfo;
        private Button _sRedownloadCfBtn;
        private ComboBox _sProviderCombo;
        private TextBox _sManualUrlBox;
        private TextBlock _sOauthSummary;
        private TextBox _sLogBox;

        public MainWindow(string[] args)
        {
            _dataDir = ResolveDataDir(args);
            _startInHarness = HasArg(args, "--open-harness");
            _backend = new BackendHost(_dataDir);

            Title = "Local Share MCP — Gemini Harness";
            Width = 820;
            Height = 560;
            MinWidth = 740;
            MinHeight = 500;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = BgCanvas;
            Foreground = InkPrimary;
            FontFamily = FontUi;

            _appIcon = LoadAppIcon();
            if (_appIcon != null)
            {
                Icon = Imaging.CreateBitmapSourceFromHIcon(
                    _appIcon.Handle,
                    Int32Rect.Empty,
                    System.Windows.Media.Imaging.BitmapSizeOptions.FromEmptyOptions());
            }

            _trayIcon = CreateTrayIcon();
            Content = BuildRootShell();

            _toastTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3.2) };
            _toastTimer.Tick += delegate
            {
                _toastTimer.Stop();
                _toastBanner.Visibility = Visibility.Collapsed;
            };

            _pollTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(1400) };
            _pollTimer.Tick += async delegate { await PollTickAsync(); };

            Loaded += async delegate
            {
                ApplyDarkTitleBar();
                StartShowSignalListener();
                if (_startInHarness) SwitchView(true);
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
            ToolStripMenuItem copyUrlItem = new ToolStripMenuItem("复制 Gemini 地址");
            copyUrlItem.Click += delegate { CopyUrlWithFlash(); };
            ToolStripMenuItem copyTokItem = new ToolStripMenuItem("复制授权口令");
            copyTokItem.Click += delegate { CopyTokenWithFlash(); };
            ToolStripMenuItem restartItem = new ToolStripMenuItem("重启隧道");
            restartItem.Click += async delegate { await RestartTunnelAsync(false); };
            ToolStripMenuItem exitItem = new ToolStripMenuItem("彻底退出");
            exitItem.Click += delegate { _isExiting = true; Close(); };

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
                        "Local Share MCP 仍在后台运行",
                        "已最小化到系统托盘继续为 Gemini 提供服务，右键托盘图标可彻底退出。",
                        ToolTipIcon.Info);
                }
                catch { }
            }
        }

        private void ShowToast(string message, Brush accent)
        {
            _toastBanner.BorderBrush = accent;
            _toastText.Text = message;
            _toastBanner.Visibility = Visibility.Visible;
            _toastTimer.Stop();
            _toastTimer.Start();
        }

        // ==================== ROOT SHELL ====================

        private UIElement BuildRootShell()
        {
            _rootGrid = new Grid { Background = BgCanvas };

            _connectView = BuildConnectView();
            _harnessView = BuildHarnessView();
            _harnessView.Visibility = Visibility.Collapsed;
            _settingsOverlay = BuildSettingsOverlay();
            _settingsOverlay.Visibility = Visibility.Collapsed;

            _toastBanner = new Border
            {
                Background = Freeze(18, 28, 42),
                BorderBrush = Emerald,
                BorderThickness = new Thickness(1.5),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(14, 9, 14, 9),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Top,
                Margin = new Thickness(0, 14, 0, 0),
                Visibility = Visibility.Collapsed
            };
            _toastText = new TextBlock
            {
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = InkPrimary
            };
            _toastBanner.Child = _toastText;

            _rootGrid.Children.Add(_connectView);
            _rootGrid.Children.Add(_harnessView);
            _rootGrid.Children.Add(_settingsOverlay);
            _rootGrid.Children.Add(_toastBanner);
            return _rootGrid;
        }

        private void SwitchView(bool toHarness)
        {
            _inHarnessMode = toHarness;
            if (toHarness)
            {
                _connectView.Visibility = Visibility.Collapsed;
                _harnessView.Visibility = Visibility.Visible;
                ResizeMode = ResizeMode.CanResize;
                Width = 1140;
                Height = 720;
                CenterIfPossible();
                RefreshHarnessHeader();
                RenderTaskList();
                RenderTimeline();
                RenderToolMatrix();
                Task task = RefreshInspectorFilesAsync();
            }
            else
            {
                _harnessView.Visibility = Visibility.Collapsed;
                _connectView.Visibility = Visibility.Visible;
                ResizeMode = ResizeMode.CanMinimize;
                Width = 820;
                Height = 560;
                CenterIfPossible();
            }
        }

        private void CenterIfPossible()
        {
            try
            {
                double sw = SystemParameters.WorkArea.Width;
                double sh = SystemParameters.WorkArea.Height;
                if (Width > sw - 24) Width = sw - 24;
                if (Height > sh - 24) Height = sh - 24;
                Left = SystemParameters.WorkArea.Left + (sw - Width) / 2;
                Top = SystemParameters.WorkArea.Top + (sh - Height) / 2;
            }
            catch { }
        }

        // ==================== STAGE 1: CONNECT VIEW ====================

        private UIElement BuildConnectView()
        {
            ScrollViewer sv = new ScrollViewer
            {
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled
            };
            StackPanel stack = new StackPanel { Margin = new Thickness(26, 22, 26, 22) };

            // Header
            Grid head = new Grid { Margin = new Thickness(0, 0, 0, 14) };
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel hLeft = new StackPanel();
            StackPanel tRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            _cStatusDot = new Ellipse { Width = 12, Height = 12, Fill = Amber, Margin = new Thickness(0, 0, 10, 0) };
            _cStatusTitle = new TextBlock { Text = "正在启动服务...", FontSize = 20, FontWeight = FontWeights.Bold, Foreground = InkPrimary };
            Border badge = MakePill("GEMINI MCP", Freeze(22, 46, 78), Cerulean, Cerulean, 10);
            badge.Margin = new Thickness(10, 1, 0, 0);
            tRow.Children.Add(_cStatusDot);
            tRow.Children.Add(_cStatusTitle);
            tRow.Children.Add(badge);
            hLeft.Children.Add(tRow);

            _cStatusSub = new TextBlock
            {
                Text = "自动配置 Cloudflare 中；连入 Gemini 后将自动进入任务工作台",
                FontSize = 12.5,
                Foreground = InkMuted,
                Margin = new Thickness(22, 4, 0, 0)
            };
            hLeft.Children.Add(_cStatusSub);
            Grid.SetColumn(hLeft, 0);
            head.Children.Add(hLeft);

            StackPanel hRight = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            _cRestartBtn = MakeBtn("重启隧道", BgCard, BorderSubtle, InkPrimary, 28, 12, 10);
            _cRestartBtn.Margin = new Thickness(0, 0, 8, 0);
            _cRestartBtn.Click += async delegate { await RestartTunnelAsync(false); };
            _cStopStartBtn = MakeBtn("停止", BgCard, BorderSubtle, InkPrimary, 28, 12, 10);
            _cStopStartBtn.Click += async delegate { await ToggleTunnelRunningAsync(); };
            hRight.Children.Add(_cRestartBtn);
            hRight.Children.Add(_cStopStartBtn);
            Grid.SetColumn(hRight, 1);
            head.Children.Add(hRight);
            stack.Children.Add(head);

            // Progress banner (CF auto-download)
            _cProgressContainer = new Border
            {
                Background = Freeze(16, 30, 50),
                BorderBrush = Cerulean,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 11, 14, 11),
                Margin = new Thickness(0, 0, 0, 14),
                Visibility = Visibility.Collapsed
            };
            StackPanel pStack = new StackPanel();
            _cProgressLabel = new TextBlock { FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = Freeze(191, 224, 255), Margin = new Thickness(0, 0, 0, 7) };
            _cProgressBar = new ProgressBar { Height = 8, Minimum = 0, Maximum = 100, Foreground = Cerulean, Background = Freeze(28, 42, 64), BorderThickness = new Thickness(0) };
            pStack.Children.Add(_cProgressLabel);
            pStack.Children.Add(_cProgressBar);
            _cProgressContainer.Child = pStack;
            stack.Children.Add(_cProgressContainer);

            // Step 1 Card
            _cUrlCard = new Border
            {
                Background = CeruleanCardBg,
                BorderBrush = Cerulean,
                BorderThickness = new Thickness(1.8),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(20, 16, 20, 16),
                Margin = new Thickness(0, 0, 0, 14)
            };
            StackPanel s1 = new StackPanel();
            StackPanel s1Head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 10) };
            s1Head.Children.Add(MakePill("第 1 步", CeruleanBtn, CeruleanBtn, Brushes.White, 11.5));
            s1Head.Children.Add(new TextBlock
            {
                Text = "连接地址（填到 Gemini 自定义 MCP 的 URL）",
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                Foreground = Freeze(210, 232, 255),
                Margin = new Thickness(10, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            });
            s1.Children.Add(s1Head);

            Grid s1Row = new Grid();
            s1Row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            s1Row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            Border uWrap = new Border
            {
                Background = BgInset,
                BorderBrush = Freeze(48, 95, 150),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(12, 11, 12, 11),
                Margin = new Thickness(0, 0, 12, 0)
            };
            _cUrlBox = new TextBox
            {
                Text = "正在生成公网 HTTPS 地址...",
                IsReadOnly = true,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = Brushes.White,
                FontFamily = FontMono,
                FontSize = 12.5,
                FontWeight = FontWeights.Bold,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            uWrap.Child = _cUrlBox;
            Grid.SetColumn(uWrap, 0);
            s1Row.Children.Add(uWrap);
            _cCopyUrlBtn = MakeBigBtn("复制地址", CeruleanBtn, CeruleanBtnHover, Brushes.White, 126);
            _cCopyUrlBtn.Click += delegate { CopyUrlWithFlash(); };
            Grid.SetColumn(_cCopyUrlBtn, 1);
            s1Row.Children.Add(_cCopyUrlBtn);
            s1.Children.Add(s1Row);
            s1.Children.Add(new TextBlock
            {
                Text = "打开 Gemini 桌面版 → 自定义 MCP 连接器 → 粘贴上方地址 → 下一步",
                FontSize = 12,
                Foreground = Freeze(155, 190, 230),
                Margin = new Thickness(2, 9, 0, 0)
            });
            _cUrlCard.Child = s1;
            stack.Children.Add(_cUrlCard);

            // Step 2 Card
            Border s2Card = new Border
            {
                Background = AmberCardBg,
                BorderBrush = Amber,
                BorderThickness = new Thickness(1.8),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(20, 16, 20, 16),
                Margin = new Thickness(0, 0, 0, 14)
            };
            StackPanel s2 = new StackPanel();
            Grid s2Head = new Grid { Margin = new Thickness(0, 0, 0, 10) };
            s2Head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            s2Head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            StackPanel s2HL = new StackPanel { Orientation = Orientation.Horizontal };
            s2HL.Children.Add(MakePill("第 2 步", AmberBtn, AmberBtn, Freeze(20, 15, 6), 11.5));
            s2HL.Children.Add(new TextBlock
            {
                Text = "授权口令（粘贴到 Gemini 弹出的授权页）",
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                Foreground = Freeze(254, 232, 185),
                Margin = new Thickness(10, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            });
            Grid.SetColumn(s2HL, 0);
            s2Head.Children.Add(s2HL);
            _cToggleTokenBtn = new Button
            {
                Content = "显示明文",
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = Amber,
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Cursor = Cursors.Hand
            };
            _cToggleTokenBtn.Click += delegate
            {
                _tokenVisible = !_tokenVisible;
                _cToggleTokenBtn.Content = _tokenVisible ? "隐藏" : "显示明文";
                RenderTokenText();
            };
            Grid.SetColumn(_cToggleTokenBtn, 1);
            s2Head.Children.Add(_cToggleTokenBtn);
            s2.Children.Add(s2Head);

            Grid s2Row = new Grid();
            s2Row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            s2Row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            Border tWrap = new Border
            {
                Background = BgInset,
                BorderBrush = Freeze(126, 88, 22),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(12, 11, 12, 11),
                Margin = new Thickness(0, 0, 12, 0)
            };
            _cTokenBox = new TextBox
            {
                Text = "加载中...",
                IsReadOnly = true,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = Freeze(255, 243, 205),
                FontFamily = FontMono,
                FontSize = 14.5,
                FontWeight = FontWeights.Bold,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            tWrap.Child = _cTokenBox;
            Grid.SetColumn(tWrap, 0);
            s2Row.Children.Add(tWrap);
            _cCopyTokenBtn = MakeBigBtn("复制口令", AmberBtn, AmberBtnHover, Freeze(20, 14, 4), 126);
            _cCopyTokenBtn.Click += delegate { CopyTokenWithFlash(); };
            Grid.SetColumn(_cCopyTokenBtn, 1);
            s2Row.Children.Add(_cCopyTokenBtn);
            s2.Children.Add(s2Row);
            s2.Children.Add(new TextBlock
            {
                Text = "注意：填的是这个口令（不是 Google 密码）。直接点「复制口令」即可粘贴。",
                FontSize = 12,
                Foreground = Freeze(220, 190, 130),
                Margin = new Thickness(2, 9, 0, 0)
            });
            s2Card.Child = s2;
            stack.Children.Add(s2Card);

            // Bottom quick row + Enter Harness button
            Border quick = new Border
            {
                Background = BgCard,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(16, 12, 16, 12)
            };
            Grid qGrid = new Grid();
            qGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            qGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            qGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel qFolder = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            qFolder.Children.Add(new TextBlock { Text = "当前共享文件夹", FontSize = 11, Foreground = InkMuted });
            StackPanel qFR = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 2, 0, 0) };
            _cRootText = new TextBlock { FontFamily = FontMono, FontSize = 12, Foreground = InkPrimary, MaxWidth = 280, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center };
            Button qPick = MakeBtn("选择", Freeze(32, 42, 56), BorderSubtle, InkPrimary, 26, 11.5, 9);
            qPick.Margin = new Thickness(8, 0, 0, 0);
            qPick.Click += async delegate { await PickQuickFolderAsync(); };
            qFR.Children.Add(_cRootText);
            qFR.Children.Add(qPick);
            qFolder.Children.Add(qFR);
            Grid.SetColumn(qFolder, 0);
            qGrid.Children.Add(qFolder);

            // Write toggle
            StackPanel qWrite = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(14, 0, 16, 0) };
            _cWriteLabel = new TextBlock { Text = "可读写", FontSize = 11.5, Foreground = Emerald, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 8, 0) };
            _cWriteTrack = new Border { Width = 44, Height = 24, CornerRadius = new CornerRadius(12), Background = Emerald, Cursor = Cursors.Hand, Padding = new Thickness(3) };
            _cWriteThumb = new Ellipse { Width = 18, Height = 18, Fill = Brushes.White, HorizontalAlignment = HorizontalAlignment.Right };
            _cWriteTrack.Child = _cWriteThumb;
            _cWriteTrack.MouseLeftButtonUp += async delegate { await SetPermissionModeAsync(!_currentAllowWrite, true); };
            qWrite.Children.Add(_cWriteLabel);
            qWrite.Children.Add(_cWriteTrack);
            Grid.SetColumn(qWrite, 1);
            qGrid.Children.Add(qWrite);

            Button enterBtn = MakeBtn("进入任务工作台  →", Freeze(22, 48, 82), Cerulean, Freeze(210, 232, 255), 34, 12.5, 14);
            enterBtn.FontWeight = FontWeights.SemiBold;
            enterBtn.Click += delegate { SwitchView(true); };
            Grid.SetColumn(enterBtn, 2);
            qGrid.Children.Add(enterBtn);
            quick.Child = qGrid;
            stack.Children.Add(quick);

            sv.Content = stack;
            return sv;
        }

        // ==================== STAGE 2: HARNESS WORKSPACE ====================

        private UIElement BuildHarnessView()
        {
            Grid layout = new Grid { Background = BgCanvas };
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(248) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(290) });

            // LEFT SIDEBAR: Tasks & Sessions
            Border leftPane = new Border { Background = BgSidebar, BorderBrush = BorderSubtle, BorderThickness = new Thickness(0, 0, 1, 0) };
            Grid leftGrid = new Grid { Margin = new Thickness(14, 16, 14, 14) };
            leftGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Brand
            leftGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // New Task + Standby
            leftGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Label
            leftGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Tasks list
            leftGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Footer actions

            StackPanel brand = new StackPanel { Margin = new Thickness(2, 0, 0, 14) };
            brand.Children.Add(new TextBlock { Text = "Local Share Harness", FontSize = 15.5, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
            StackPanel connRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 5, 0, 0) };
            _hConnDot = new Ellipse { Width = 8, Height = 8, Fill = Amber, Margin = new Thickness(0, 0, 6, 0), VerticalAlignment = VerticalAlignment.Center };
            _hConnText = new TextBlock { Text = "等待 Gemini 接入", FontSize = 11.5, Foreground = InkMuted, VerticalAlignment = VerticalAlignment.Center };
            connRow.Children.Add(_hConnDot);
            connRow.Children.Add(_hConnText);
            brand.Children.Add(connRow);
            Grid.SetRow(brand, 0);
            leftGrid.Children.Add(brand);

            StackPanel taskActions = new StackPanel { Margin = new Thickness(0, 0, 0, 14) };
            Button newTaskBtn = MakeBigBtn("+  新建任务（选文件夹）", CeruleanBtn, CeruleanBtnHover, Brushes.White, double.NaN);
            newTaskBtn.Height = 36;
            newTaskBtn.FontSize = 12.5;
            newTaskBtn.Click += async delegate { await CreateNewTaskAsync(); };
            taskActions.Children.Add(newTaskBtn);

            _hStandbyBtn = MakeBtn("🔒  待机只读浏览模式", BgCard, BorderSubtle, InkSecondary, 31, 11.5, 10);
            _hStandbyBtn.Margin = new Thickness(0, 8, 0, 0);
            _hStandbyBtn.HorizontalAlignment = HorizontalAlignment.Stretch;
            _hStandbyBtn.Click += async delegate { await EnterStandbyReadOnlyAsync(); };
            taskActions.Children.Add(_hStandbyBtn);
            Grid.SetRow(taskActions, 1);
            leftGrid.Children.Add(taskActions);

            TextBlock tasksHdr = new TextBlock
            {
                Text = "任务工作区（切换即自动授权读写）",
                FontSize = 10.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = InkMuted,
                Margin = new Thickness(4, 0, 0, 8)
            };
            Grid.SetRow(tasksHdr, 2);
            leftGrid.Children.Add(tasksHdr);

            ScrollViewer taskScroll = new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
            _hTaskList = new StackPanel();
            taskScroll.Content = _hTaskList;
            Grid.SetRow(taskScroll, 3);
            leftGrid.Children.Add(taskScroll);

            StackPanel leftFoot = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
            leftFoot.Children.Add(new Border { Height = 1, Background = BorderSubtle, Margin = new Thickness(0, 0, 0, 10) });
            Button credBtn = MakeBtn("连接凭证（URL / 口令）", BgCard, BorderSubtle, InkPrimary, 30, 11.5, 10);
            credBtn.HorizontalAlignment = HorizontalAlignment.Stretch;
            credBtn.Margin = new Thickness(0, 0, 0, 7);
            credBtn.Click += delegate { SwitchView(false); };
            leftFoot.Children.Add(credBtn);
            Button setBtn = MakeBtn("⚙  设置与日志 / CF 环境", BgCard, BorderSubtle, InkSecondary, 30, 11.5, 10);
            setBtn.HorizontalAlignment = HorizontalAlignment.Stretch;
            setBtn.Click += delegate { OpenSettingsOverlay(); };
            leftFoot.Children.Add(setBtn);
            Grid.SetRow(leftFoot, 4);
            leftGrid.Children.Add(leftFoot);

            leftPane.Child = leftGrid;
            Grid.SetColumn(leftPane, 0);
            layout.Children.Add(leftPane);

            // CENTER STAGE: Workspace Header + Live Activity Timeline + Dock
            Grid centerGrid = new Grid { Margin = new Thickness(20, 16, 18, 16) };
            centerGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Header
            centerGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Strip
            centerGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Filter
            centerGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Timeline
            centerGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Composer dock

            // Center Header
            Grid cHead = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            cHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            cHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            StackPanel chL = new StackPanel();
            _hTaskTitle = new TextBlock { Text = "默认共享任务", FontSize = 20, FontWeight = FontWeights.Bold, Foreground = InkPrimary };
            chL.Children.Add(_hTaskTitle);
            Button folderChip = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Left,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Padding = new Thickness(0, 3, 0, 0),
                Cursor = Cursors.Hand
            };
            _hTaskFolderText = new TextBlock { FontFamily = FontMono, FontSize = 11.5, Foreground = Cerulean, TextTrimming = TextTrimming.CharacterEllipsis, MaxWidth = 370 };
            folderChip.Content = _hTaskFolderText;
            folderChip.Click += async delegate { await SafeCallAsync(delegate { return _backend.OpenFolderAsync("root"); }, null); };
            chL.Children.Add(folderChip);
            Grid.SetColumn(chL, 0);
            cHead.Children.Add(chL);

            // Codex/DSH style segmented permission toggle
            Border segWrap = new Border
            {
                Background = BgInset,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(3),
                VerticalAlignment = VerticalAlignment.Center
            };
            StackPanel segRow = new StackPanel { Orientation = Orientation.Horizontal };
            _hModeReadBtn = MakeBtn("只读浏览", Brushes.Transparent, Brushes.Transparent, InkMuted, 28, 11.5, 11);
            _hModeReadBtn.Click += async delegate { await SetPermissionModeAsync(false, true); };
            _hModeWriteBtn = MakeBtn("任务读写", EmeraldBg, Emerald, Emerald, 28, 11.5, 11);
            _hModeWriteBtn.FontWeight = FontWeights.SemiBold;
            _hModeWriteBtn.Click += async delegate { await SetPermissionModeAsync(true, true); };
            segRow.Children.Add(_hModeReadBtn);
            segRow.Children.Add(_hModeWriteBtn);
            segWrap.Child = segRow;
            Grid.SetColumn(segWrap, 1);
            cHead.Children.Add(segWrap);
            Grid.SetRow(cHead, 0);
            centerGrid.Children.Add(cHead);

            // Live status strip
            Border strip = new Border
            {
                Background = BgCard,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(13, 9, 13, 9),
                Margin = new Thickness(0, 0, 0, 12)
            };
            Grid sGrid = new Grid();
            sGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            sGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            sGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            sGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            sGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            _hStripTunnel = new TextBlock { Text = "隧道检测中...", FontSize = 11.5, Foreground = InkSecondary, VerticalAlignment = VerticalAlignment.Center, Cursor = Cursors.Hand };
            _hStripTunnel.ToolTip = "点击复制 Gemini HTTPS 地址";
            _hStripTunnel.MouseLeftButtonUp += delegate { CopyUrlWithFlash(); };
            _hStripTools = new TextBlock { Text = "工具 9/9", FontSize = 11.5, Foreground = Emerald, FontWeight = FontWeights.SemiBold, Margin = new Thickness(12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            _hStripEpoch = new TextBlock { Text = "防呆锁 就绪", FontSize = 11, Foreground = Indigo, Margin = new Thickness(12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, ToolTip = "切换目录后自动拦截未重新确认目录的过期写入" };
            _hStripClients = new TextBlock { Text = "授权 0", FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            _hStripCalls = new TextBlock { Text = "调用 0", FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            Grid.SetColumn(_hStripTunnel, 0);
            Grid.SetColumn(_hStripTools, 1);
            Grid.SetColumn(_hStripEpoch, 2);
            Grid.SetColumn(_hStripClients, 3);
            Grid.SetColumn(_hStripCalls, 4);
            sGrid.Children.Add(_hStripTunnel);
            sGrid.Children.Add(_hStripTools);
            sGrid.Children.Add(_hStripEpoch);
            sGrid.Children.Add(_hStripClients);
            sGrid.Children.Add(_hStripCalls);
            strip.Child = sGrid;
            Grid.SetRow(strip, 1);
            centerGrid.Children.Add(strip);

            // Filter row
            Grid fBar = new Grid { Margin = new Thickness(0, 0, 0, 10) };
            fBar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            fBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            _hFilterRow = new StackPanel { Orientation = Orientation.Horizontal };
            AddFilterButton("全部", "all");
            AddFilterButton("文件写入", "write");
            AddFilterButton("读取搜索", "read");
            AddFilterButton("授权与任务", "system_auth");
            Grid.SetColumn(_hFilterRow, 0);
            fBar.Children.Add(_hFilterRow);
            StackPanel fRight = new StackPanel { Orientation = Orientation.Horizontal };
            Button isoUrlBtn = MakeBtn("复制专属 URL", Freeze(22, 46, 78), Cerulean, Cerulean, 24, 11, 9);
            isoUrlBtn.Margin = new Thickness(0, 0, 6, 0);
            isoUrlBtn.ToolTip = "复制仅绑定当前任务的硬隔离地址 /t/<taskId>/mcp（多对话绝不窜目录）";
            isoUrlBtn.Click += delegate { CopyDedicatedTaskUrl(); };
            Button restartSmall = MakeBtn("重启隧道", BgCard, BorderSubtle, InkMuted, 24, 11, 9);
            restartSmall.Click += async delegate { await RestartTunnelAsync(false); };
            fRight.Children.Add(isoUrlBtn);
            fRight.Children.Add(restartSmall);
            Grid.SetColumn(fRight, 1);
            fBar.Children.Add(fRight);
            Grid.SetRow(fBar, 2);
            centerGrid.Children.Add(fBar);

            // Timeline scroll
            _hTimelineScroll = new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
            _hTimelinePanel = new StackPanel { Margin = new Thickness(0, 0, 4, 8) };
            _hTimelineScroll.Content = _hTimelinePanel;
            Grid.SetRow(_hTimelineScroll, 3);
            centerGrid.Children.Add(_hTimelineScroll);

            // Bottom composer / prompt dock
            Border dock = new Border
            {
                Background = BgCard,
                BorderBrush = BorderStrong,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 10, 12, 10),
                Margin = new Thickness(0, 10, 0, 0)
            };
            Grid dGrid = new Grid();
            dGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            dGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            _hComposerHint = new TextBlock
            {
                Text = "提示：直接复制当前任务指令发给 Gemini，它会自动发现目录并按当前权限操作。",
                FontSize = 12,
                Foreground = InkSecondary,
                TextTrimming = TextTrimming.CharacterEllipsis,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 12, 0)
            };
            Grid.SetColumn(_hComposerHint, 0);
            dGrid.Children.Add(_hComposerHint);
            Button copyPromptBtn = MakeBtn("复制任务指令给 Gemini", CeruleanBtn, CeruleanBtn, Brushes.White, 30, 12, 12);
            copyPromptBtn.FontWeight = FontWeights.SemiBold;
            copyPromptBtn.Click += delegate { CopyTaskPrompt(); };
            Grid.SetColumn(copyPromptBtn, 1);
            dGrid.Children.Add(copyPromptBtn);
            dock.Child = dGrid;
            Grid.SetRow(dock, 4);
            centerGrid.Children.Add(dock);

            Grid.SetColumn(centerGrid, 1);
            layout.Children.Add(centerGrid);

            // RIGHT INSPECTOR: Live Files & Tool Permissions
            Border rightPane = new Border { Background = BgSidebar, BorderBrush = BorderSubtle, BorderThickness = new Thickness(1, 0, 0, 0) };
            Grid rGrid = new Grid { Margin = new Thickness(14, 16, 14, 14) };
            rGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Header
            rGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Breadcrumb + nav
            rGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // File list
            rGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Preview
            rGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Tool matrix

            Grid rHead = new Grid { Margin = new Thickness(0, 0, 0, 10) };
            rHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            rHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            rHead.Children.Add(new TextBlock { Text = "任务文件", FontSize = 13.5, FontWeight = FontWeights.Bold, Foreground = InkPrimary, VerticalAlignment = VerticalAlignment.Center });
            _hInspectorPermWrap = new Border { Background = EmeraldBg, BorderBrush = Emerald, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(5), Padding = new Thickness(7, 2, 7, 2) };
            _hInspectorPermBadge = new TextBlock { Text = "读写", FontSize = 10.5, FontWeight = FontWeights.Bold, Foreground = Emerald };
            _hInspectorPermWrap.Child = _hInspectorPermBadge;
            Grid.SetColumn(_hInspectorPermWrap, 1);
            rHead.Children.Add(_hInspectorPermWrap);
            Grid.SetRow(rHead, 0);
            rGrid.Children.Add(rHead);

            Grid rNav = new Grid { Margin = new Thickness(0, 0, 0, 8) };
            rNav.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            rNav.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            _hBreadcrumb = new TextBlock { Text = "/", FontFamily = FontMono, FontSize = 11, Foreground = InkMuted, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center };
            StackPanel rNavBtns = new StackPanel { Orientation = Orientation.Horizontal };
            Button upBtn = MakeBtn("上级", BgCard, BorderSubtle, InkSecondary, 23, 10.5, 7);
            upBtn.Margin = new Thickness(4, 0, 4, 0);
            upBtn.Click += async delegate
            {
                if (_inspectorParent != null)
                {
                    _inspectorRelPath = _inspectorParent;
                    await RefreshInspectorFilesAsync();
                }
            };
            Button refBtn = MakeBtn("刷新", BgCard, BorderSubtle, InkSecondary, 23, 10.5, 7);
            refBtn.Click += async delegate { await RefreshInspectorFilesAsync(); };
            rNavBtns.Children.Add(upBtn);
            rNavBtns.Children.Add(refBtn);
            Grid.SetColumn(_hBreadcrumb, 0);
            Grid.SetColumn(rNavBtns, 1);
            rNav.Children.Add(_hBreadcrumb);
            rNav.Children.Add(rNavBtns);
            Grid.SetRow(rNav, 1);
            rGrid.Children.Add(rNav);

            ScrollViewer fScroll = new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
            _hFileList = new StackPanel();
            fScroll.Content = _hFileList;
            Grid.SetRow(fScroll, 2);
            rGrid.Children.Add(fScroll);

            // Compact inline preview
            _hPreviewBox = new Border
            {
                Background = BgInset,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(8),
                Margin = new Thickness(0, 8, 0, 0),
                Visibility = Visibility.Collapsed
            };
            StackPanel pvStack = new StackPanel();
            Grid pvHead = new Grid { Margin = new Thickness(0, 0, 0, 4) };
            pvHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            pvHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            _hPreviewTitle = new TextBlock { FontFamily = FontMono, FontSize = 10.5, Foreground = Cerulean, TextTrimming = TextTrimming.CharacterEllipsis };
            Button closePv = new Button { Content = "×", Background = Brushes.Transparent, BorderThickness = new Thickness(0), Foreground = InkMuted, Cursor = Cursors.Hand, Padding = new Thickness(4, 0, 0, 0) };
            closePv.Click += delegate { _hPreviewBox.Visibility = Visibility.Collapsed; };
            Grid.SetColumn(_hPreviewTitle, 0);
            Grid.SetColumn(closePv, 1);
            pvHead.Children.Add(_hPreviewTitle);
            pvHead.Children.Add(closePv);
            pvStack.Children.Add(pvHead);
            _hPreviewText = new TextBox
            {
                Height = 110,
                IsReadOnly = true,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = InkSecondary,
                FontFamily = FontMono,
                FontSize = 10.5,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                TextWrapping = TextWrapping.NoWrap
            };
            pvStack.Children.Add(_hPreviewText);
            _hPreviewBox.Child = pvStack;
            Grid.SetRow(_hPreviewBox, 3);
            rGrid.Children.Add(_hPreviewBox);

            // Tool permission matrix
            StackPanel matrixBox = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
            matrixBox.Children.Add(new Border { Height = 1, Background = BorderSubtle, Margin = new Thickness(0, 0, 0, 10) });
            matrixBox.Children.Add(new TextBlock { Text = "MCP 工具权限快照", FontSize = 11, FontWeight = FontWeights.SemiBold, Foreground = InkMuted, Margin = new Thickness(0, 0, 0, 7) });
            _hToolMatrix = new WrapPanel();
            matrixBox.Children.Add(_hToolMatrix);
            Grid.SetRow(matrixBox, 4);
            rGrid.Children.Add(matrixBox);

            rightPane.Child = rGrid;
            Grid.SetColumn(rightPane, 2);
            layout.Children.Add(rightPane);

            return layout;
        }

        private void AddFilterButton(string label, string key)
        {
            Button b = MakeBtn(label, key == _activeFilter ? Freeze(26, 48, 78) : Brushes.Transparent, key == _activeFilter ? Cerulean : BorderSubtle, key == _activeFilter ? Cerulean : InkMuted, 24, 11, 10);
            b.Tag = key;
            b.Margin = new Thickness(0, 0, 6, 0);
            b.Click += delegate
            {
                _activeFilter = key;
                foreach (UIElement el in _hFilterRow.Children)
                {
                    Button fb = el as Button;
                    if (fb == null) continue;
                    bool on = Convert.ToString(fb.Tag) == _activeFilter;
                    fb.Background = on ? Freeze(26, 48, 78) : Brushes.Transparent;
                    fb.BorderBrush = on ? Cerulean : BorderSubtle;
                    fb.Foreground = on ? Cerulean : InkMuted;
                }
                RenderTimeline();
            };
            _hFilterRow.Children.Add(b);
        }

        // ==================== SETTINGS & LOGS OVERLAY ====================

        private Border BuildSettingsOverlay()
        {
            Border dim = new Border { Background = new SolidColorBrush(Color.FromArgb(185, 5, 8, 12)) };
            Border modal = new Border
            {
                Width = 640,
                MaxHeight = 560,
                Background = BgCard,
                BorderBrush = BorderStrong,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(22, 18, 22, 18),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };

            StackPanel stack = new StackPanel();
            Grid head = new Grid { Margin = new Thickness(0, 0, 0, 14) };
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            head.Children.Add(new TextBlock { Text = "设置与运行日志", FontSize = 16.5, FontWeight = FontWeights.Bold, Foreground = InkPrimary });
            Button closeBtn = MakeBtn("关闭", BgInset, BorderSubtle, InkPrimary, 26, 12, 10);
            closeBtn.Click += delegate { _settingsModalOpen = false; _settingsOverlay.Visibility = Visibility.Collapsed; };
            Grid.SetColumn(closeBtn, 1);
            head.Children.Add(closeBtn);
            stack.Children.Add(head);

            // CF status
            Grid cfRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            cfRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            cfRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            StackPanel cfL = new StackPanel();
            cfL.Children.Add(new TextBlock { Text = "Cloudflare 环境", FontSize = 12, FontWeight = FontWeights.SemiBold, Foreground = InkPrimary });
            _sCfInfo = new TextBlock { FontFamily = FontMono, FontSize = 11, Foreground = InkMuted, TextTrimming = TextTrimming.CharacterEllipsis };
            cfL.Children.Add(_sCfInfo);
            Grid.SetColumn(cfL, 0);
            cfRow.Children.Add(cfL);
            _sRedownloadCfBtn = MakeBtn("重新下载 CF", BgInset, BorderSubtle, InkPrimary, 28, 11.5, 10);
            _sRedownloadCfBtn.Click += async delegate
            {
                _settingsModalOpen = false;
                _settingsOverlay.Visibility = Visibility.Collapsed;
                SwitchView(false);
                await InitializeAndAutoStartAsync(true);
            };
            Grid.SetColumn(_sRedownloadCfBtn, 1);
            cfRow.Children.Add(_sRedownloadCfBtn);
            stack.Children.Add(cfRow);

            // Tunnel provider + manual URL
            Grid mRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            mRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(175) });
            mRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            mRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            _sProviderCombo = new ComboBox { Height = 28, Margin = new Thickness(0, 0, 8, 0), FontSize = 12 };
            _sProviderCombo.Items.Add(new ComboBoxItem { Content = "自动（优先 Cloudflare）", Tag = "auto" });
            _sProviderCombo.Items.Add(new ComboBoxItem { Content = "仅 Cloudflare", Tag = "cloudflare" });
            _sProviderCombo.Items.Add(new ComboBoxItem { Content = "仅 localhost.run", Tag = "localhost.run" });
            _sProviderCombo.SelectedIndex = 0;
            _sProviderCombo.SelectionChanged += async delegate
            {
                if (_updatingControls) return;
                ComboBoxItem item = _sProviderCombo.SelectedItem as ComboBoxItem;
                if (item != null)
                {
                    _currentProvider = Convert.ToString(item.Tag);
                    Dictionary<string, object> p = new Dictionary<string, object>();
                    p["tunnelProvider"] = _currentProvider;
                    await SafeCallAsync(delegate { return _backend.UpdateConfigAsync(p); }, null);
                }
            };
            Grid.SetColumn(_sProviderCombo, 0);
            mRow.Children.Add(_sProviderCombo);
            _sManualUrlBox = new TextBox { Height = 28, Background = BgInset, Foreground = InkPrimary, BorderBrush = BorderSubtle, BorderThickness = new Thickness(1), Padding = new Thickness(8, 4, 8, 4), FontFamily = FontMono, FontSize = 11.5, Margin = new Thickness(0, 0, 8, 0) };
            Grid.SetColumn(_sManualUrlBox, 1);
            mRow.Children.Add(_sManualUrlBox);
            Button applyBtn = MakeBtn("应用固定域名", BgInset, BorderSubtle, InkPrimary, 28, 11.5, 10);
            applyBtn.Click += async delegate
            {
                await SafeCallAsync(delegate { return _backend.SetManualTunnelAsync((_sManualUrlBox.Text ?? string.Empty).Trim()); }, "已更新隧道域名配置");
                await RefreshStatusAsync();
            };
            Grid.SetColumn(applyBtn, 2);
            mRow.Children.Add(applyBtn);
            stack.Children.Add(mRow);

            // Actions
            StackPanel act = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 12) };
            Button regenBtn = MakeBtn("重新生成口令", BgInset, BorderSubtle, Amber, 28, 11.5, 10);
            regenBtn.Margin = new Thickness(0, 0, 8, 0);
            regenBtn.Click += async delegate { await RegenerateTokenAsync(); };
            Button revBtn = MakeBtn("吊销全部授权", BgInset, BorderSubtle, Coral, 28, 11.5, 10);
            revBtn.Margin = new Thickness(0, 0, 8, 0);
            revBtn.Click += async delegate { await RevokeAllAsync(); };
            Button agyBtn = MakeBtn("写入 Antigravity 配置", BgInset, BorderSubtle, InkSecondary, 28, 11.5, 10);
            agyBtn.Margin = new Thickness(0, 0, 8, 0);
            agyBtn.Click += async delegate { await SafeCallAsync(delegate { return _backend.ApplyAntigravityAsync(); }, "已写入 Antigravity mcp_config.json（已自动备份）"); };
            Button diagBtn = MakeBtn("连接自检", Freeze(22, 46, 78), Cerulean, Cerulean, 28, 11.5, 10);
            diagBtn.Margin = new Thickness(0, 0, 10, 0);
            diagBtn.Click += async delegate { await RunDiagnosticsAsync(); };
            _sOauthSummary = new TextBlock { FontSize = 11, Foreground = InkMuted, VerticalAlignment = VerticalAlignment.Center };
            act.Children.Add(regenBtn);
            act.Children.Add(revBtn);
            act.Children.Add(agyBtn);
            act.Children.Add(diagBtn);
            act.Children.Add(_sOauthSummary);
            stack.Children.Add(act);

            // Log box
            Grid lHead = new Grid { Margin = new Thickness(0, 0, 0, 6) };
            lHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            lHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            lHead.Children.Add(new TextBlock { Text = "实时日志", FontSize = 12, Foreground = InkMuted, VerticalAlignment = VerticalAlignment.Center });
            Button copyLogBtn = MakeBtn("复制日志", BgInset, BorderSubtle, InkSecondary, 24, 11, 9);
            copyLogBtn.Click += delegate { try { System.Windows.Clipboard.SetText(_sLogBox.Text ?? string.Empty); } catch { } };
            Grid.SetColumn(copyLogBtn, 1);
            lHead.Children.Add(copyLogBtn);
            stack.Children.Add(lHead);

            _sLogBox = new TextBox
            {
                Height = 200,
                IsReadOnly = true,
                Background = BgInset,
                Foreground = InkSecondary,
                BorderBrush = BorderSubtle,
                BorderThickness = new Thickness(1),
                FontFamily = FontMono,
                FontSize = 10.5,
                Padding = new Thickness(8),
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto
            };
            stack.Children.Add(_sLogBox);

            modal.Child = stack;
            dim.Child = modal;
            return dim;
        }

        private void OpenSettingsOverlay()
        {
            _settingsModalOpen = true;
            _settingsOverlay.Visibility = Visibility.Visible;
            Task t = RefreshLogsAsync();
        }

        // ==================== UI FACTORIES ====================

        private Border MakePill(string text, Brush bg, Brush border, Brush fg, double fontSize)
        {
            Border b = new Border
            {
                Background = bg,
                BorderBrush = border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(7, 2, 7, 2),
                VerticalAlignment = VerticalAlignment.Center
            };
            b.Child = new TextBlock { Text = text, FontSize = fontSize, FontWeight = FontWeights.Bold, Foreground = fg };
            return b;
        }

        private Button MakeBigBtn(string text, Brush bg, Brush hoverBg, Brush fg, double width)
        {
            Button btn = new Button
            {
                Content = text,
                Height = 46,
                Background = bg,
                Foreground = fg,
                FontSize = 14.5,
                FontWeight = FontWeights.Bold,
                BorderThickness = new Thickness(0),
                Cursor = Cursors.Hand
            };
            if (!double.IsNaN(width)) btn.Width = width;
            ControlTemplate tpl = new ControlTemplate(typeof(Button));
            FrameworkElementFactory bd = new FrameworkElementFactory(typeof(Border));
            bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(8));
            bd.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background") { RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent) });
            FrameworkElementFactory cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            bd.AppendChild(cp);
            tpl.VisualTree = bd;
            btn.Template = tpl;
            btn.MouseEnter += delegate { if (btn.Background == bg) btn.Background = hoverBg; };
            btn.MouseLeave += delegate { if (btn.Background == hoverBg) btn.Background = bg; };
            return btn;
        }

        private Button MakeBtn(string text, Brush bg, Brush border, Brush fg, double height, double fontSize, double padX)
        {
            Button btn = new Button
            {
                Content = text,
                Height = height,
                Background = bg,
                BorderBrush = border,
                Foreground = fg,
                BorderThickness = new Thickness(1),
                FontSize = fontSize,
                Padding = new Thickness(padX, 0, padX, 0),
                Cursor = Cursors.Hand
            };
            ControlTemplate tpl = new ControlTemplate(typeof(Button));
            FrameworkElementFactory bd = new FrameworkElementFactory(typeof(Border));
            bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(6));
            bd.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            bd.SetBinding(Border.PaddingProperty, new System.Windows.Data.Binding("Padding") { RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent) });
            bd.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background") { RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent) });
            bd.SetBinding(Border.BorderBrushProperty, new System.Windows.Data.Binding("BorderBrush") { RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent) });
            FrameworkElementFactory cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            bd.AppendChild(cp);
            tpl.VisualTree = bd;
            btn.Template = tpl;
            return btn;
        }

        // ==================== INIT & POLLING ====================

        private async Task InitializeAndAutoStartAsync(bool forceRedownloadCf)
        {
            if (_isBusyStarting) return;
            _isBusyStarting = true;
            _cRestartBtn.IsEnabled = false;
            try
            {
                SetConnectBanner(Amber, "正在初始化本地服务...", "准备 MCP 沙箱与 OAuth 2.1 接口");

                string cf = CfInstaller.LocateExisting(_dataDir);
                if (string.IsNullOrEmpty(cf) || forceRedownloadCf)
                {
                    _cProgressContainer.Visibility = Visibility.Visible;
                    _cProgressBar.Value = 0;
                    SetConnectBanner(Cerulean, "正在自动配置 Cloudflare 环境...", "首次使用需下载一次官方 cloudflared 组件");
                    Progress<CfDownloadProgress> prog = new Progress<CfDownloadProgress>(delegate(CfDownloadProgress p)
                    {
                        _cProgressBar.Value = p.Percent;
                        string detail = p.Message;
                        if (p.TotalBytes > 0)
                        {
                            detail = string.Format("{0} {1}%  ({2:F1} / {3:F1} MB{4})",
                                p.Message, p.Percent,
                                p.DownloadedBytes / 1048576.0, p.TotalBytes / 1048576.0,
                                p.BytesPerSecond > 52428 ? string.Format(" · {0:F1} MB/s", p.BytesPerSecond / 1048576.0) : string.Empty);
                        }
                        _cProgressLabel.Text = detail;
                    });
                    try
                    {
                        cf = await CfInstaller.EnsureInstalledAsync(_dataDir, forceRedownloadCf, prog, _lifetimeCts.Token);
                        _currentCfPath = cf;
                    }
                    catch (Exception dlEx)
                    {
                        SetConnectBanner(Amber, "Cloudflare 下载失败，切换备用通道...", dlEx.Message);
                    }
                    finally
                    {
                        _cProgressContainer.Visibility = Visibility.Collapsed;
                    }
                }
                else
                {
                    _currentCfPath = cf;
                }

                _backend.CloudflaredPath = _currentCfPath;
                if (!_backend.IsRunning)
                {
                    SetConnectBanner(Amber, "正在启动本地 MCP 服务...", "绑定 127.0.0.1（管理接口仅本机隔离）");
                    await _backend.StartAsync(_lifetimeCts.Token);
                }

                _currentToken = await _backend.GetTokenAsync();
                RenderTokenText();
                await LoadTasksAsync();
                await RefreshStatusAsync();
                await RefreshActivityAsync();
                if (_inHarnessMode) await RefreshInspectorFilesAsync();

                if (string.IsNullOrWhiteSpace(_currentPublicUrl) || forceRedownloadCf)
                {
                    SetConnectBanner(Cerulean, "正在建立公网 HTTPS 隧道...", "连接 Cloudflare 中，通常需要 3~8 秒");
                    await _backend.StartTunnelAsync(_currentProvider);
                }

                await RefreshStatusAsync();
                await RefreshActivityAsync();
            }
            catch (Exception ex)
            {
                SetConnectBanner(Coral, "启动出错", ex.Message);
            }
            finally
            {
                _isBusyStarting = false;
                _cRestartBtn.IsEnabled = true;
            }
        }

        private async Task PollTickAsync()
        {
            if (!_backend.IsRunning) return;
            await RefreshStatusAsync();
            await RefreshActivityAsync();
            if (_settingsModalOpen) await RefreshLogsAsync();
        }

        private async Task RefreshStatusAsync()
        {
            if (!_backend.IsRunning) return;
            try
            {
                Dictionary<string, object> st = await _backend.GetStatusAsync();
                ApplyStatus(st);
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

            // Tools snapshot
            _enabledTools.Clear();
            if (st.ContainsKey("tools") && st["tools"] is System.Collections.IEnumerable && !(st["tools"] is string))
            {
                foreach (object item in (System.Collections.IEnumerable)st["tools"])
                {
                    Dictionary<string, object> td = item as Dictionary<string, object>;
                    if (td != null && td.ContainsKey("enabled") && Convert.ToBoolean(td["enabled"]))
                        _enabledTools.Add(Convert.ToString(td["name"]));
                }
            }

            if (st.ContainsKey("oauthCounts") && st["oauthCounts"] is Dictionary<string, object>)
            {
                Dictionary<string, object> oc = (Dictionary<string, object>)st["oauthCounts"];
                _oauthClientsCount = oc.ContainsKey("clients") ? Convert.ToInt32(oc["clients"]) : 0;
                _oauthRefreshCount = oc.ContainsKey("refreshTokens") ? Convert.ToInt32(oc["refreshTokens"]) : 0;
                int accessNow = oc.ContainsKey("accessTokens") ? Convert.ToInt32(oc["accessTokens"]) : 0;
                if (_baselineAccessTokens < 0) _baselineAccessTokens = accessNow;
                else if (accessNow > _baselineAccessTokens && !_hasAutoEnteredHarness && !_inHarnessMode)
                {
                    _hasAutoEnteredHarness = true;
                    SwitchView(true);
                    ShowToast("✓ 检测到 Gemini 已授权连接，已自动进入任务工作台", Emerald);
                }
            }

            if (st.ContainsKey("epoch") && st["epoch"] is Dictionary<string, object>)
            {
                Dictionary<string, object> ep = (Dictionary<string, object>)st["epoch"];
                _currentEpochId = ep.ContainsKey("id") ? Convert.ToString(ep["id"]) : string.Empty;
                _epochGuardActive = ep.ContainsKey("guardActive") && Convert.ToBoolean(ep["guardActive"]);
                _blockedWrites = ep.ContainsKey("blockedWrites") ? Convert.ToInt32(ep["blockedWrites"]) : 0;
            }

            if (st.ContainsKey("stats") && st["stats"] is Dictionary<string, object>)
            {
                Dictionary<string, object> sc = (Dictionary<string, object>)st["stats"];
                _totalRequests = sc.ContainsKey("totalRequests") ? Convert.ToInt32(sc["totalRequests"]) : 0;
                _toolCalls = sc.ContainsKey("toolCalls") ? Convert.ToInt32(sc["toolCalls"]) : 0;
                if (_baselineRequests < 0) _baselineRequests = _totalRequests;
                else if (_totalRequests > _baselineRequests && !_hasAutoEnteredHarness && !_inHarnessMode)
                {
                    _hasAutoEnteredHarness = true;
                    SwitchView(true);
                    ShowToast("✓ 检测到 Gemini 已连入 MCP，已自动进入任务工作台", Emerald);
                }
            }

            // Update Stage 1 quick controls
            _cRootText.Text = _currentRoot;
            _cWriteTrack.Background = _currentAllowWrite ? Emerald : Freeze(72, 84, 102);
            _cWriteThumb.HorizontalAlignment = _currentAllowWrite ? HorizontalAlignment.Right : HorizontalAlignment.Left;
            _cWriteLabel.Text = _currentAllowWrite ? "可读写" : "只读";
            _cWriteLabel.Foreground = _currentAllowWrite ? Emerald : Amber;

            // Update settings modal controls
            _updatingControls = true;
            for (int i = 0; i < _sProviderCombo.Items.Count; i++)
            {
                ComboBoxItem ci = _sProviderCombo.Items[i] as ComboBoxItem;
                if (ci != null && Convert.ToString(ci.Tag) == _currentProvider) { _sProviderCombo.SelectedIndex = i; break; }
            }
            if (!_sManualUrlBox.IsFocused && _sManualUrlBox.Text != manualUrl) _sManualUrlBox.Text = manualUrl;
            _updatingControls = false;

            if (!string.IsNullOrEmpty(_currentCfPath) && File.Exists(_currentCfPath))
            {
                _sCfInfo.Text = string.Format("已就绪 ({0:F1} MB) · {1}", new FileInfo(_currentCfPath).Length / 1048576.0, _currentCfPath);
                _sCfInfo.Foreground = Emerald;
            }
            else
            {
                _sCfInfo.Text = "未检测到 cloudflared.exe（点击右侧自动下载）";
                _sCfInfo.Foreground = Amber;
            }
            _sOauthSummary.Text = string.Format("授权客户端 {0} · 有效令牌 {1}", _oauthClientsCount, _oauthRefreshCount);

            // Tunnel state
            if (st.ContainsKey("tunnel") && st["tunnel"] is Dictionary<string, object>)
            {
                Dictionary<string, object> tun = (Dictionary<string, object>)st["tunnel"];
                string status = tun.ContainsKey("status") ? Convert.ToString(tun["status"]) : "stopped";
                string provider = tun.ContainsKey("provider") ? Convert.ToString(tun["provider"]) : string.Empty;
                string mcpUrl = tun.ContainsKey("mcpUrl") ? Convert.ToString(tun["mcpUrl"]) : string.Empty;
                string err = tun.ContainsKey("error") ? Convert.ToString(tun["error"]) : string.Empty;

                _lastTunnelStatus = status;
                _lastTunnelProvider = provider;
                _currentPublicUrl = mcpUrl ?? string.Empty;

                if (status == "connected" && !string.IsNullOrEmpty(mcpUrl))
                {
                    _cUrlBox.Text = mcpUrl;
                    _cUrlCard.BorderBrush = provider == "localhost.run" ? Amber : Cerulean;
                    _cStopStartBtn.Content = "停止";
                    if (provider == "cloudflare")
                        SetConnectBanner(Emerald, "已就绪 · 可以连接到 Gemini", "Cloudflare HTTPS 隧道运行正常；连入后自动进入任务工作台");
                    else if (provider == "localhost.run")
                        SetConnectBanner(Amber, "已就绪（备用通道）", "当前走 localhost.run，可能较慢，建议用 Cloudflare");
                    else
                        SetConnectBanner(Emerald, "已就绪 · 使用固定域名", "手动隧道地址已生效");
                }
                else if (status == "starting" || (_isBusyStarting && string.IsNullOrEmpty(mcpUrl)))
                {
                    _cUrlBox.Text = "正在建立公网 HTTPS 地址，请稍候...";
                    _cStopStartBtn.Content = "停止";
                    if (!_isBusyStarting) SetConnectBanner(Cerulean, "正在建立公网 HTTPS 隧道...", "连接 " + provider + " 中...");
                }
                else if (status == "error")
                {
                    _cUrlBox.Text = "隧道未连接（点击右上角「重启隧道」）";
                    _cStopStartBtn.Content = "启动";
                    if (!_isBusyStarting) SetConnectBanner(Coral, "隧道连接失败", string.IsNullOrEmpty(err) ? "请检查网络或代理" : err);
                }
                else
                {
                    _cUrlBox.Text = "已停止（点击右上角「启动」恢复）";
                    _cStopStartBtn.Content = "启动";
                    if (!_isBusyStarting) SetConnectBanner(InkMuted, "服务待机中", string.IsNullOrEmpty(err) ? "点击「启动」生成 Gemini 连接地址" : err);
                }
            }

            if (_inHarnessMode)
            {
                RefreshHarnessHeader();
                RenderToolMatrix();
            }
        }

        private void SetConnectBanner(Brush dot, string title, string sub)
        {
            _cStatusDot.Fill = dot;
            _cStatusTitle.Text = title;
            _cStatusSub.Text = sub ?? string.Empty;
        }

        // ==================== TASKS (AUTO-MOUNT & AUTO-GRANT) ====================

        private async Task LoadTasksAsync()
        {
            try
            {
                Dictionary<string, object> res = await _backend.GetTasksAsync();
                _tasks.Clear();
                if (res.ContainsKey("tasks") && res["tasks"] is System.Collections.IEnumerable && !(res["tasks"] is string))
                {
                    foreach (object item in (System.Collections.IEnumerable)res["tasks"])
                    {
                        TaskWorkspace tw = TaskWorkspace.FromDict(item as Dictionary<string, object>);
                        if (tw != null && !string.IsNullOrEmpty(tw.Folder)) _tasks.Add(tw);
                    }
                }
                if (_tasks.Count == 0 && !string.IsNullOrEmpty(_currentRoot))
                {
                    TaskWorkspace def = new TaskWorkspace
                    {
                        Id = "default",
                        Name = GetFolderLabel(_currentRoot),
                        Folder = _currentRoot,
                        AllowWrite = true,
                        CreatedAt = DateTime.UtcNow.ToString("o"),
                        LastActiveAt = DateTime.UtcNow.ToString("o")
                    };
                    _tasks.Add(def);
                    await PersistTasksAsync();
                }
                foreach (TaskWorkspace t in _tasks)
                {
                    if (string.Equals(t.Folder, _currentRoot, StringComparison.OrdinalIgnoreCase))
                    {
                        _activeTaskId = t.Id;
                        break;
                    }
                }
                if (string.IsNullOrEmpty(_activeTaskId) && _tasks.Count > 0) _activeTaskId = _tasks[0].Id;
                RenderTaskList();
                if (_inHarnessMode) RefreshHarnessHeader();
            }
            catch { }
        }

        private async Task PersistTasksAsync()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            foreach (TaskWorkspace t in _tasks) list.Add(t.ToDict());
            try { await _backend.SaveTasksAsync(list); } catch { }
        }

        private static string GetFolderLabel(string folder)
        {
            if (string.IsNullOrWhiteSpace(folder)) return "默认任务";
            string trimmed = folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            string name = Path.GetFileName(trimmed);
            return string.IsNullOrEmpty(name) ? trimmed : name;
        }

        private TaskWorkspace GetActiveTask()
        {
            foreach (TaskWorkspace t in _tasks) if (t.Id == _activeTaskId) return t;
            return null;
        }

        private async Task CreateNewTaskAsync()
        {
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择新任务对应的本地文件夹（切换后将自动赋予文件读写权限）";
                if (!string.IsNullOrEmpty(_currentRoot) && Directory.Exists(_currentRoot))
                    dlg.SelectedPath = _currentRoot;
                if (dlg.ShowDialog() != System.Windows.Forms.DialogResult.OK || string.IsNullOrWhiteSpace(dlg.SelectedPath))
                    return;

                TaskWorkspace tw = new TaskWorkspace
                {
                    Id = Guid.NewGuid().ToString("N").Substring(0, 12),
                    Name = GetFolderLabel(dlg.SelectedPath),
                    Folder = dlg.SelectedPath,
                    AllowWrite = true, // Harness task default: auto-grant file read/write permission!
                    CreatedAt = DateTime.UtcNow.ToString("o"),
                    LastActiveAt = DateTime.UtcNow.ToString("o")
                };
                _tasks.Insert(0, tw);
                await PersistTasksAsync();
                await SwitchToTaskAsync(tw);
            }
        }

        private async Task SwitchToTaskAsync(TaskWorkspace tw)
        {
            if (tw == null) return;
            _activeTaskId = tw.Id;
            tw.LastActiveAt = DateTime.UtcNow.ToString("o");
            _inspectorRelPath = ".";
            _hPreviewBox.Visibility = Visibility.Collapsed;

            // Automatically mount task directory AND grant its configured file permissions (default: READ+WRITE)!
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["root"] = tw.Folder;
            patch["allowWrite"] = tw.AllowWrite;
            try
            {
                await _backend.UpdateConfigAsync(patch);
                await _backend.PushActivityNoteAsync(
                    "system",
                    string.Format("已切换任务「{0}」", tw.Name),
                    string.Format("自动挂载 {0} · {1}", tw.Folder, tw.AllowWrite ? "已自动赋予读写权限（9 工具）" : "只读权限（5 工具）"));
                await PersistTasksAsync();
                await RefreshStatusAsync();
                await RefreshActivityAsync();
                await RefreshInspectorFilesAsync();
                RenderTaskList();
                ShowToast(
                    tw.AllowWrite
                        ? string.Format("⚡ 任务「{0}」已挂载 · 自动开启文件读写权限", tw.Name)
                        : string.Format("🔒 任务「{0}」已挂载 · 只读模式", tw.Name),
                    tw.AllowWrite ? Emerald : Amber);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "切换任务失败：" + ex.Message, "Local Share MCP", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private async Task EnterStandbyReadOnlyAsync()
        {
            _activeTaskId = string.Empty;
            await SetPermissionModeAsync(false, false);
            await _backend.PushActivityNoteAsync("system", "已进入待机只读浏览模式", "已收紧写权限（仅保留 5 个只读工具）");
            await RefreshActivityAsync();
            RenderTaskList();
            ShowToast("🔒 已进入只读待机模式（写权限已关闭）", Amber);
        }

        private async Task SetPermissionModeAsync(bool allowWrite, bool updateActiveTask)
        {
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["allowWrite"] = allowWrite;
            await SafeCallAsync(delegate { return _backend.UpdateConfigAsync(patch); }, null);
            if (updateActiveTask)
            {
                TaskWorkspace active = GetActiveTask();
                if (active != null)
                {
                    active.AllowWrite = allowWrite;
                    await PersistTasksAsync();
                }
            }
            await RefreshStatusAsync();
            await RefreshActivityAsync();
            RenderTaskList();
        }

        private async Task PickQuickFolderAsync()
        {
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择要共享给 Gemini 的本地文件夹";
                if (!string.IsNullOrEmpty(_currentRoot) && Directory.Exists(_currentRoot)) dlg.SelectedPath = _currentRoot;
                if (dlg.ShowDialog() != System.Windows.Forms.DialogResult.OK || string.IsNullOrWhiteSpace(dlg.SelectedPath)) return;
                Dictionary<string, object> patch = new Dictionary<string, object>();
                patch["root"] = dlg.SelectedPath;
                await SafeCallAsync(delegate { return _backend.UpdateConfigAsync(patch); }, null);
                await RefreshStatusAsync();
                await LoadTasksAsync();
            }
        }

        private void RenderTaskList()
        {
            _hTaskList.Children.Clear();
            foreach (TaskWorkspace tw in _tasks)
            {
                TaskWorkspace localTw = tw;
                bool active = localTw.Id == _activeTaskId;

                Border card = new Border
                {
                    Background = active ? Freeze(22, 38, 60) : Brushes.Transparent,
                    BorderBrush = active ? Cerulean : BorderSubtle,
                    BorderThickness = new Thickness(active ? 1.5 : 1),
                    CornerRadius = new CornerRadius(8),
                    Padding = new Thickness(10, 8, 8, 8),
                    Margin = new Thickness(0, 0, 0, 7),
                    Cursor = Cursors.Hand
                };
                Grid g = new Grid();
                g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

                StackPanel info = new StackPanel();
                StackPanel top = new StackPanel { Orientation = Orientation.Horizontal };
                top.Children.Add(new TextBlock
                {
                    Text = localTw.Name,
                    FontSize = 12.5,
                    FontWeight = active ? FontWeights.Bold : FontWeights.SemiBold,
                    Foreground = active ? Brushes.White : InkPrimary,
                    TextTrimming = TextTrimming.CharacterEllipsis,
                    MaxWidth = 132
                });
                Border pBadge = MakePill(
                    localTw.AllowWrite ? "读写" : "只读",
                    localTw.AllowWrite ? EmeraldBg : AmberCardBg,
                    localTw.AllowWrite ? Emerald : Amber,
                    localTw.AllowWrite ? Emerald : Amber,
                    9.5);
                pBadge.Margin = new Thickness(6, 0, 0, 0);
                top.Children.Add(pBadge);
                info.Children.Add(top);

                info.Children.Add(new TextBlock
                {
                    Text = localTw.Folder,
                    FontFamily = FontMono,
                    FontSize = 10,
                    Foreground = InkMuted,
                    TextTrimming = TextTrimming.CharacterEllipsis,
                    Margin = new Thickness(0, 3, 0, 0)
                });
                Grid.SetColumn(info, 0);
                g.Children.Add(info);

                Button delBtn = new Button
                {
                    Content = "×",
                    Background = Brushes.Transparent,
                    BorderThickness = new Thickness(0),
                    Foreground = InkMuted,
                    FontSize = 13,
                    Cursor = Cursors.Hand,
                    Padding = new Thickness(4, 0, 2, 0),
                    VerticalAlignment = VerticalAlignment.Top,
                    ToolTip = "仅移除任务记录（不删除磁盘文件）"
                };
                delBtn.Click += async delegate(object s, RoutedEventArgs e)
                {
                    e.Handled = true;
                    _tasks.Remove(localTw);
                    if (_activeTaskId == localTw.Id) _activeTaskId = string.Empty;
                    await PersistTasksAsync();
                    RenderTaskList();
                };
                Grid.SetColumn(delBtn, 1);
                g.Children.Add(delBtn);

                card.Child = g;
                card.MouseLeftButtonUp += async delegate { await SwitchToTaskAsync(localTw); };
                _hTaskList.Children.Add(card);
            }
        }

        private void RefreshHarnessHeader()
        {
            TaskWorkspace active = GetActiveTask();
            _hTaskTitle.Text = active != null ? active.Name : "待机浏览（只读）";
            _hTaskFolderText.Text = string.IsNullOrEmpty(_currentRoot) ? "未挂载目录" : _currentRoot;

            if (_totalRequests > 0 || _oauthClientsCount > 0)
            {
                _hConnDot.Fill = Emerald;
                _hConnText.Text = _lastTunnelStatus == "connected" ? "Gemini 就绪 · 实时在线" : "本地在线（隧道未开）";
                _hConnText.Foreground = _lastTunnelStatus == "connected" ? Emerald : Amber;
            }
            else
            {
                _hConnDot.Fill = _lastTunnelStatus == "connected" ? Cerulean : Amber;
                _hConnText.Text = _lastTunnelStatus == "connected" ? "隧道就绪 · 等待接入" : "正在连接隧道...";
                _hConnText.Foreground = InkMuted;
            }

            // Permission segmented buttons
            if (_currentAllowWrite)
            {
                _hModeWriteBtn.Background = EmeraldBg;
                _hModeWriteBtn.BorderBrush = Emerald;
                _hModeWriteBtn.Foreground = Emerald;
                _hModeReadBtn.Background = Brushes.Transparent;
                _hModeReadBtn.BorderBrush = Brushes.Transparent;
                _hModeReadBtn.Foreground = InkMuted;
                _hInspectorPermWrap.Background = EmeraldBg;
                _hInspectorPermWrap.BorderBrush = Emerald;
                _hInspectorPermBadge.Text = "读写";
                _hInspectorPermBadge.Foreground = Emerald;
            }
            else
            {
                _hModeReadBtn.Background = AmberCardBg;
                _hModeReadBtn.BorderBrush = Amber;
                _hModeReadBtn.Foreground = Amber;
                _hModeWriteBtn.Background = Brushes.Transparent;
                _hModeWriteBtn.BorderBrush = Brushes.Transparent;
                _hModeWriteBtn.Foreground = InkMuted;
                _hInspectorPermWrap.Background = AmberCardBg;
                _hInspectorPermWrap.BorderBrush = Amber;
                _hInspectorPermBadge.Text = "只读";
                _hInspectorPermBadge.Foreground = Amber;
            }

            _hStripTunnel.Text = _lastTunnelStatus == "connected"
                ? ("● " + (_lastTunnelProvider == "localhost.run" ? "localhost.run" : "Cloudflare HTTPS") + " · 点击复制")
                : "○ 隧道未连接（点击重启）";
            _hStripTunnel.Foreground = _lastTunnelStatus == "connected" ? (_lastTunnelProvider == "localhost.run" ? Amber : Cerulean) : Coral;
            _hStripTools.Text = string.Format("工具 {0}/9 ({1})", _enabledTools.Count, _currentAllowWrite ? "读写" : "只读");
            _hStripTools.Foreground = _currentAllowWrite ? Emerald : Amber;
            if (_blockedWrites > 0)
            {
                _hStripEpoch.Text = string.Format("防呆锁 已拦截 {0}", _blockedWrites);
                _hStripEpoch.Foreground = Amber;
            }
            else if (_epochGuardActive)
            {
                _hStripEpoch.Text = "防呆锁 激活中";
                _hStripEpoch.Foreground = Emerald;
            }
            else
            {
                _hStripEpoch.Text = "防呆锁 就绪";
                _hStripEpoch.Foreground = Indigo;
            }
            _hStripClients.Text = "授权 " + _oauthClientsCount;
            _hStripCalls.Text = "调用 " + _toolCalls;

            _hComposerHint.Text = active != null
                ? string.Format("当前任务「{0}」· {1} · 点右侧复制指令可直接粘贴到 Gemini", active.Name, _currentAllowWrite ? "已自动开启文件读写权限" : "当前仅只读")
                : "提示：在左侧点击任意任务，即可自动挂载对应目录并赋予读写权限。";
        }

        // ==================== ACTIVITY TIMELINE ====================

        private async Task RefreshActivityAsync()
        {
            try
            {
                Dictionary<string, object> res = await _backend.GetActivityAsync(_lastActivityId, 100);
                int latest = res.ContainsKey("latestId") ? Convert.ToInt32(res["latestId"]) : _lastActivityId;
                bool added = false;
                if (res.ContainsKey("entries") && res["entries"] is System.Collections.IEnumerable && !(res["entries"] is string))
                {
                    foreach (object obj in (System.Collections.IEnumerable)res["entries"])
                    {
                        ActivityItem it = ActivityItem.FromDict(obj as Dictionary<string, object>);
                        if (it != null)
                        {
                            _activities.Add(it);
                            added = true;
                        }
                    }
                    while (_activities.Count > 200) _activities.RemoveAt(0);
                }
                _lastActivityId = Math.Max(_lastActivityId, latest);
                if (added && _inHarnessMode) RenderTimeline();
            }
            catch { }
        }

        private void RenderTimeline()
        {
            _hTimelinePanel.Children.Clear();
            int shown = 0;
            for (int i = _activities.Count - 1; i >= 0; i--)
            {
                ActivityItem it = _activities[i];
                if (_activeFilter == "write" && it.Kind != "write") continue;
                if (_activeFilter == "read" && it.Kind != "read") continue;
                if (_activeFilter == "system_auth" && it.Kind != "system" && it.Kind != "auth") continue;

                Brush accent = Cerulean;
                Brush badgeBg = Freeze(18, 38, 66);
                string tag = "读取";
                if (it.Kind == "write") { accent = Emerald; badgeBg = EmeraldBg; tag = "写入"; }
                else if (it.Kind == "auth") { accent = Amber; badgeBg = AmberCardBg; tag = "授权"; }
                else if (it.Kind == "system") { accent = Indigo; badgeBg = Freeze(28, 30, 58); tag = "任务"; }
                if (it.IsError) { accent = Coral; badgeBg = CoralBg; tag = "错误"; }

                Border card = new Border
                {
                    Background = BgCard,
                    BorderBrush = BorderSubtle,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(9),
                    Margin = new Thickness(0, 0, 0, 8),
                    Padding = new Thickness(0)
                };
                Grid cg = new Grid();
                cg.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(4) });
                cg.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

                Border bar = new Border { Background = accent, CornerRadius = new CornerRadius(9, 0, 0, 9) };
                Grid.SetColumn(bar, 0);
                cg.Children.Add(bar);

                StackPanel body = new StackPanel { Margin = new Thickness(12, 9, 12, 9) };
                Grid row1 = new Grid();
                row1.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                row1.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                row1.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

                Border pill = MakePill(tag, badgeBg, accent, accent, 10);
                pill.Margin = new Thickness(0, 0, 8, 0);
                Grid.SetColumn(pill, 0);
                row1.Children.Add(pill);

                TextBlock title = new TextBlock { Text = it.Title, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = InkPrimary, VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis };
                Grid.SetColumn(title, 1);
                row1.Children.Add(title);

                string timeMeta = FormatShortTime(it.Ts);
                if (it.DurationMs > 0) timeMeta += " · " + it.DurationMs + "ms";
                TextBlock meta = new TextBlock { Text = timeMeta, FontFamily = FontMono, FontSize = 10.5, Foreground = InkMuted, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(8, 0, 0, 0) };
                Grid.SetColumn(meta, 2);
                row1.Children.Add(meta);
                body.Children.Add(row1);

                if (!string.IsNullOrEmpty(it.Detail))
                {
                    body.Children.Add(new TextBlock
                    {
                        Text = it.Detail,
                        FontFamily = FontMono,
                        FontSize = 11,
                        Foreground = InkSecondary,
                        Margin = new Thickness(0, 5, 0, 0),
                        TextWrapping = TextWrapping.Wrap
                    });
                }
                Grid.SetColumn(body, 1);
                cg.Children.Add(body);
                card.Child = cg;
                _hTimelinePanel.Children.Add(card);
                shown++;
            }

            if (shown == 0)
            {
                Border empty = new Border
                {
                    Background = BgCard,
                    BorderBrush = BorderSubtle,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(20, 26, 20, 26),
                    Margin = new Thickness(0, 8, 0, 0)
                };
                StackPanel es = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center };
                es.Children.Add(new TextBlock { Text = "任务工作区已就绪", FontSize = 14, FontWeight = FontWeights.SemiBold, Foreground = InkPrimary, HorizontalAlignment = HorizontalAlignment.Center });
                es.Children.Add(new TextBlock { Text = "Gemini 的每一次读取、写入、建目录与授权事件都会实时呈现在这里。", FontSize = 12, Foreground = InkMuted, Margin = new Thickness(0, 6, 0, 0), HorizontalAlignment = HorizontalAlignment.Center });
                empty.Child = es;
                _hTimelinePanel.Children.Add(empty);
            }
        }

        private static string FormatShortTime(string iso)
        {
            DateTime dt;
            if (DateTime.TryParse(iso, out dt)) return dt.ToLocalTime().ToString("HH:mm:ss");
            return string.Empty;
        }

        // ==================== RIGHT FILE INSPECTOR & TOOL MATRIX ====================

        private async Task RefreshInspectorFilesAsync()
        {
            if (!_backend.IsRunning) return;
            try
            {
                Dictionary<string, object> res = await _backend.ListFilesAsync(_inspectorRelPath);
                string cur = res.ContainsKey("path") ? Convert.ToString(res["path"]) : ".";
                _inspectorParent = (res.ContainsKey("parent") && res["parent"] != null) ? Convert.ToString(res["parent"]) : null;
                _hBreadcrumb.Text = cur == "." ? "/" : "/" + cur;

                _hFileList.Children.Clear();
                if (res.ContainsKey("entries") && res["entries"] is System.Collections.IEnumerable && !(res["entries"] is string))
                {
                    List<object> arr = new List<object>();
                    foreach (object rawObj in (System.Collections.IEnumerable)res["entries"]) arr.Add(rawObj);
                    if (arr.Count == 0)
                    {
                        _hFileList.Children.Add(new TextBlock { Text = "（此目录为空）", FontSize = 11.5, Foreground = InkMuted, Margin = new Thickness(4, 12, 0, 0) });
                        return;
                    }
                    foreach (object item in arr)
                    {
                        Dictionary<string, object> e = item as Dictionary<string, object>;
                        if (e == null) continue;
                        string name = Convert.ToString(e["name"]);
                        string rel = Convert.ToString(e["relPath"]);
                        string type = Convert.ToString(e["type"]);
                        long size = (e.ContainsKey("size") && e["size"] != null) ? Convert.ToInt64(e["size"]) : 0;

                        Border row = new Border
                        {
                            Background = Brushes.Transparent,
                            CornerRadius = new CornerRadius(6),
                            Padding = new Thickness(7, 5, 7, 5),
                            Margin = new Thickness(0, 0, 0, 2),
                            Cursor = Cursors.Hand
                        };
                        Grid rg = new Grid();
                        rg.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                        rg.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                        rg.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

                        TextBlock ico = new TextBlock { Text = type == "dir" ? "▸" : "·", FontSize = 12, FontWeight = FontWeights.Bold, Foreground = type == "dir" ? Cerulean : InkMuted, Margin = new Thickness(0, 0, 6, 0), VerticalAlignment = VerticalAlignment.Center };
                        TextBlock nm = new TextBlock { Text = name, FontSize = 11.5, Foreground = type == "dir" ? Freeze(210, 232, 255) : InkSecondary, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center };
                        TextBlock sz = new TextBlock { Text = type == "dir" ? string.Empty : FormatBytes(size), FontFamily = FontMono, FontSize = 10, Foreground = InkMuted, Margin = new Thickness(6, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
                        Grid.SetColumn(ico, 0);
                        Grid.SetColumn(nm, 1);
                        Grid.SetColumn(sz, 2);
                        rg.Children.Add(ico);
                        rg.Children.Add(nm);
                        rg.Children.Add(sz);
                        row.Child = rg;
                        row.MouseEnter += delegate { row.Background = BgCardHover; };
                        row.MouseLeave += delegate { row.Background = Brushes.Transparent; };
                        row.MouseLeftButtonUp += async delegate
                        {
                            if (type == "dir")
                            {
                                _inspectorRelPath = rel;
                                await RefreshInspectorFilesAsync();
                            }
                            else
                            {
                                await PreviewFileAsync(rel, name);
                            }
                        };
                        _hFileList.Children.Add(row);
                    }
                }
            }
            catch { }
        }

        private async Task PreviewFileAsync(string relPath, string name)
        {
            try
            {
                Dictionary<string, object> res = await _backend.ReadFilePreviewAsync(relPath);
                _hPreviewTitle.Text = name;
                bool bin = res.ContainsKey("isBinary") && Convert.ToBoolean(res["isBinary"]);
                _hPreviewText.Text = bin ? "[二进制文件，暂不预览文本]" : Convert.ToString(res["content"]);
                _hPreviewBox.Visibility = Visibility.Visible;
            }
            catch (Exception ex)
            {
                _hPreviewTitle.Text = name;
                _hPreviewText.Text = "读取失败: " + ex.Message;
                _hPreviewBox.Visibility = Visibility.Visible;
            }
        }

        private void RenderToolMatrix()
        {
            _hToolMatrix.Children.Clear();
            foreach (string name in _allToolNames)
            {
                bool on = _enabledTools.Contains(name);
                bool isWrite = name == "write_text_file" || name == "make_directory" || name == "move_file" || name == "delete_file";
                Brush col = on ? (isWrite ? Emerald : Cerulean) : InkMuted;
                Brush bg = on ? (isWrite ? EmeraldBg : Freeze(18, 38, 66)) : BgCard;
                Border chip = new Border
                {
                    Background = bg,
                    BorderBrush = on ? col : BorderSubtle,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(4),
                    Padding = new Thickness(5, 2, 5, 2),
                    Margin = new Thickness(0, 0, 4, 4),
                    Opacity = on ? 1.0 : 0.45
                };
                chip.Child = new TextBlock { Text = name, FontFamily = FontMono, FontSize = 9.5, Foreground = col };
                _hToolMatrix.Children.Add(chip);
            }
        }

        private static string FormatBytes(long b)
        {
            if (b < 1024) return b + "B";
            if (b < 1048576) return (b / 1024.0).ToString("F1") + "K";
            return (b / 1048576.0).ToString("F1") + "M";
        }

        // ==================== ACTIONS & HELPERS ====================

        private void RenderTokenText()
        {
            if (string.IsNullOrEmpty(_currentToken)) { _cTokenBox.Text = "未加载"; return; }
            if (_tokenVisible) _cTokenBox.Text = _currentToken;
            else if (_currentToken.Length > 12) _cTokenBox.Text = _currentToken.Substring(0, 6) + "  ••••••••••  " + _currentToken.Substring(_currentToken.Length - 6);
            else _cTokenBox.Text = "••••••••••••";
        }

        private void CopyUrlWithFlash()
        {
            if (string.IsNullOrEmpty(_currentPublicUrl))
            {
                ShowToast("公网地址尚未就绪，请稍等几秒", Amber);
                return;
            }
            try
            {
                System.Windows.Clipboard.SetText(_currentPublicUrl);
                _cCopyUrlBtn.Content = "已复制 ✓";
                _cCopyUrlBtn.Background = Emerald;
                ShowToast("✓ 已复制 Gemini 连接地址", Emerald);
                DispatcherTimer t = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
                t.Tick += delegate { t.Stop(); _cCopyUrlBtn.Content = "复制地址"; _cCopyUrlBtn.Background = CeruleanBtn; };
                t.Start();
            }
            catch { }
        }

        private void CopyTokenWithFlash()
        {
            if (string.IsNullOrEmpty(_currentToken)) return;
            try
            {
                System.Windows.Clipboard.SetText(_currentToken);
                _cCopyTokenBtn.Content = "已复制 ✓";
                _cCopyTokenBtn.Background = Emerald;
                ShowToast("✓ 已复制授权口令", Emerald);
                DispatcherTimer t = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
                t.Tick += delegate { t.Stop(); _cCopyTokenBtn.Content = "复制口令"; _cCopyTokenBtn.Background = AmberBtn; };
                t.Start();
            }
            catch { }
        }

        private void CopyDedicatedTaskUrl()
        {
            TaskWorkspace active = GetActiveTask();
            if (active == null)
            {
                ShowToast("请先在左侧选择或新建一个任务", Amber);
                return;
            }
            if (string.IsNullOrEmpty(_currentPublicUrl))
            {
                ShowToast("公网地址尚未就绪，请稍等几秒", Amber);
                return;
            }
            string basePub = _currentPublicUrl.EndsWith("/mcp")
                ? _currentPublicUrl.Substring(0, _currentPublicUrl.Length - 4)
                : _currentPublicUrl.TrimEnd('/');
            string dedicated = basePub + "/t/" + Uri.EscapeDataString(active.Id) + "/mcp";
            try
            {
                System.Windows.Clipboard.SetText(dedicated);
                ShowToast(string.Format("✓ 已复制「{0}」专属防窜目录 URL", active.Name), Emerald);
            }
            catch { }
        }

        private async Task RunDiagnosticsAsync()
        {
            try
            {
                _sLogBox.Text = "正在执行本地与公网 OAuth 2.1 / RFC 9728 / 防窜目录自检...\r\n";
                Dictionary<string, object> res = await _backend.RunDiagnosticsAsync();
                StringBuilder sb = new StringBuilder();
                sb.AppendLine("=== 连接自检报告 (Gemini / Claude OAuth 2.1) ===");
                if (res.ContainsKey("checks") && res["checks"] is System.Collections.IEnumerable && !(res["checks"] is string))
                {
                    foreach (object item in (System.Collections.IEnumerable)res["checks"])
                    {
                        Dictionary<string, object> c = item as Dictionary<string, object>;
                        if (c == null) continue;
                        bool ok = c.ContainsKey("ok") && Convert.ToBoolean(c["ok"]);
                        sb.AppendLine(string.Format("[{0}] {1} — {2}", ok ? "PASS" : "FAIL", c["name"], c["detail"]));
                    }
                }
                _sLogBox.Text = sb.ToString();
                bool allOk = res.ContainsKey("allOk") && Convert.ToBoolean(res["allOk"]);
                ShowToast(allOk ? "✓ 全部自检项通过" : "⚠ 部分自检项未通过，请查看报告", allOk ? Emerald : Amber);
            }
            catch (Exception ex)
            {
                _sLogBox.Text = "自检失败: " + ex.Message;
            }
        }

        private void CopyTaskPrompt()
        {
            TaskWorkspace active = GetActiveTask();
            string name = active != null ? active.Name : "当前共享目录";
            string perm = _currentAllowWrite ? "已开启读写权限（可创建/编辑/移动/删除文件）" : "当前为只读模式";
            string epNote = string.IsNullOrEmpty(_currentEpochId) ? string.Empty : string.Format("，当前 epoch={0}", _currentEpochId);
            string prompt = string.Format("我已通过本地 MCP 挂载任务「{0}」（{1}{2}）。请先调用 shared_info 和 list_files 确认当前目录内容，再开始处理我的任务。", name, perm, epNote);
            try
            {
                System.Windows.Clipboard.SetText(prompt);
                ShowToast("✓ 已复制任务指令，直接粘贴发给 Gemini 即可", Emerald);
            }
            catch { }
        }

        private async Task RestartTunnelAsync(bool forceRedownload)
        {
            if (forceRedownload || string.IsNullOrEmpty(CfInstaller.LocateExisting(_dataDir)))
            {
                await InitializeAndAutoStartAsync(forceRedownload);
                return;
            }
            _cRestartBtn.IsEnabled = false;
            try
            {
                SetConnectBanner(Cerulean, "正在重启公网隧道...", "请稍候...");
                await _backend.StartTunnelAsync(_currentProvider);
                await RefreshStatusAsync();
                await RefreshActivityAsync();
            }
            catch (Exception ex) { ShowToast("隧道启动失败: " + ex.Message, Coral); }
            finally { _cRestartBtn.IsEnabled = true; }
        }

        private async Task ToggleTunnelRunningAsync()
        {
            if (_lastTunnelStatus == "connected" || _lastTunnelStatus == "starting")
                await SafeCallAsync(delegate { return _backend.StopTunnelAsync(); }, null);
            else
                await RestartTunnelAsync(false);
            await RefreshStatusAsync();
        }

        private async Task RegenerateTokenAsync()
        {
            if (MessageBox.Show(this, "确定要重新生成访问口令吗？这会同时吊销旧的 Gemini OAuth 授权。", "重新生成口令", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            try
            {
                Dictionary<string, object> res = await _backend.RegenerateTokenAsync(true);
                _currentToken = Convert.ToString(res["token"]);
                RenderTokenText();
                ShowToast("✓ 已生成新口令并吊销旧授权", Amber);
                await RefreshStatusAsync();
            }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, "操作失败", MessageBoxButton.OK, MessageBoxImage.Error); }
        }

        private async Task RevokeAllAsync()
        {
            if (MessageBox.Show(this, "确定吊销全部已授权客户端与令牌？", "吊销全部授权", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            await SafeCallAsync(delegate { return _backend.RevokeAllOAuthAsync(); }, "已吊销全部授权");
            await RefreshStatusAsync();
        }

        private async Task RefreshLogsAsync()
        {
            try
            {
                List<string> tl = await _backend.GetLogsAsync("tunnel", 60);
                List<string> sl = await _backend.GetLogsAsync("server", 60);
                StringBuilder sb = new StringBuilder();
                foreach (string s in tl) sb.AppendLine(s);
                foreach (string s in sl) sb.AppendLine(s);
                string txt = sb.ToString();
                if (_sLogBox.Text != txt) { _sLogBox.Text = txt; _sLogBox.ScrollToEnd(); }
            }
            catch { }
        }

        private async Task SafeCallAsync(Func<Task<Dictionary<string, object>>> fn, string okToast)
        {
            try
            {
                await fn();
                if (!string.IsNullOrEmpty(okToast)) ShowToast(okToast, Emerald);
            }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, "操作失败", MessageBoxButton.OK, MessageBoxImage.Error); }
        }
    }
}
