using System;
using System.Diagnostics;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;

namespace LocalShareMCP
{
    internal static class Program
    {
        private const string MutexName = "Local\\LocalShareMCP_Desktop_v3";
        private const string ShowEventName = "Local\\LocalShareMCP_Desktop_Show_v3";

        public static EventWaitHandle ShowSignal;

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetCurrentProcess();

        [STAThread]
        public static void Main(string[] args)
        {
            // Ensure TLS 1.2 / 1.3 for downloading cloudflared.exe on Windows 10/11.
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
                        using (EventWaitHandle ev = EventWaitHandle.OpenExisting(ShowEventName))
                        {
                            ev.Set();
                        }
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

                MainWindow window = new MainWindow(args);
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
