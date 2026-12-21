using System;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace LocalShareMCP
{
    internal sealed class CfDownloadProgress
    {
        public int Percent;
        public long DownloadedBytes;
        public long TotalBytes;
        public double BytesPerSecond;
        public string Message;
    }

    internal static class CfInstaller
    {
        public const string OfficialDownloadUrl =
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

        private const long MinValidBytes = 10L * 1024L * 1024L;

        public static string GetManagedPath(string dataDir)
        {
            return Path.Combine(dataDir, "bin", "cloudflared.exe");
        }

        public static bool IsValidExecutable(string filePath)
        {
            try
            {
                if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath)) return false;
                FileInfo fi = new FileInfo(filePath);
                if (fi.Length < MinValidBytes) return false;
                using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    int b0 = fs.ReadByte();
                    int b1 = fs.ReadByte();
                    return b0 == 0x4D && b1 == 0x5A; // "MZ" PE header
                }
            }
            catch
            {
                return false;
            }
        }

        public static string LocateExisting(string dataDir)
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                GetManagedPath(dataDir),
                Path.Combine(exeDir, "bin", "cloudflared.exe"),
                Path.Combine(exeDir, "cloudflared.exe"),
                Path.Combine(exeDir, "..", "bin", "cloudflared.exe"),
                Path.Combine(Environment.CurrentDirectory, "bin", "cloudflared.exe"),
                Path.Combine(Environment.CurrentDirectory, "cloudflared.exe")
            };

            foreach (string c in candidates)
            {
                try
                {
                    string full = Path.GetFullPath(c);
                    if (IsValidExecutable(full)) return full;
                }
                catch { }
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            string[] dirs = pathEnv.Split(new char[] { Path.PathSeparator }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string d in dirs)
            {
                try
                {
                    string full = Path.Combine(d.Trim(), "cloudflared.exe");
                    if (IsValidExecutable(full)) return full;
                }
                catch { }
            }

            return null;
        }

        public static async Task<string> EnsureInstalledAsync(
            string dataDir,
            bool forceRedownload,
            IProgress<CfDownloadProgress> progress,
            CancellationToken cancel)
        {
            if (!forceRedownload)
            {
                string existing = LocateExisting(dataDir);
                if (!string.IsNullOrEmpty(existing))
                {
                    return existing;
                }
            }

            string target = GetManagedPath(dataDir);
            string binDir = Path.GetDirectoryName(target);
            if (!Directory.Exists(binDir)) Directory.CreateDirectory(binDir);
            string partPath = target + ".part";

            try { if (File.Exists(partPath)) File.Delete(partPath); } catch { }

            if (progress != null)
            {
                progress.Report(new CfDownloadProgress
                {
                    Percent = 0,
                    DownloadedBytes = 0,
                    TotalBytes = 0,
                    BytesPerSecond = 0,
                    Message = "正在连接 Cloudflare 官方源..."
                });
            }

            HttpClientHandler handler = new HttpClientHandler();
            handler.AllowAutoRedirect = true;
            handler.UseProxy = true;

            using (HttpClient client = new HttpClient(handler))
            {
                client.Timeout = TimeSpan.FromMinutes(10);
                client.DefaultRequestHeaders.Add("User-Agent", "LocalShareMCP/3.0");

                using (HttpResponseMessage resp = await client.GetAsync(
                    OfficialDownloadUrl,
                    HttpCompletionOption.ResponseHeadersRead,
                    cancel).ConfigureAwait(false))
                {
                    resp.EnsureSuccessStatusCode();
                    long total = resp.Content.Headers.ContentLength.HasValue
                        ? resp.Content.Headers.ContentLength.Value
                        : 0;

                    using (Stream input = await resp.Content.ReadAsStreamAsync().ConfigureAwait(false))
                    using (FileStream output = new FileStream(partPath, FileMode.Create, FileAccess.Write, FileShare.None, 81920, true))
                    {
                        byte[] buffer = new byte[65536];
                        long received = 0;
                        DateTime started = DateTime.UtcNow;
                        DateTime lastReport = DateTime.MinValue;

                        while (true)
                        {
                            int n = await input.ReadAsync(buffer, 0, buffer.Length, cancel).ConfigureAwait(false);
                            if (n <= 0) break;
                            await output.WriteAsync(buffer, 0, n, cancel).ConfigureAwait(false);
                            received += n;

                            DateTime now = DateTime.UtcNow;
                            if (progress != null && (now - lastReport).TotalMilliseconds >= 150)
                            {
                                lastReport = now;
                                double secs = Math.Max(0.1, (now - started).TotalSeconds);
                                double speed = received / secs;
                                int pct = total > 0 ? (int)Math.Min(99, (received * 100L) / total) : 0;
                                progress.Report(new CfDownloadProgress
                                {
                                    Percent = pct,
                                    DownloadedBytes = received,
                                    TotalBytes = total,
                                    BytesPerSecond = speed,
                                    Message = "正在自动下载 Cloudflare 组件..."
                                });
                            }
                        }
                    }
                }
            }

            if (!IsValidExecutable(partPath))
            {
                try { File.Delete(partPath); } catch { }
                throw new InvalidDataException("下载的 cloudflared.exe 校验失败（文件不完整或被拦截）。");
            }

            if (File.Exists(target))
            {
                try { File.Delete(target); } catch { }
            }
            File.Move(partPath, target);

            if (progress != null)
            {
                FileInfo fi = new FileInfo(target);
                progress.Report(new CfDownloadProgress
                {
                    Percent = 100,
                    DownloadedBytes = fi.Length,
                    TotalBytes = fi.Length,
                    BytesPerSecond = 0,
                    Message = "Cloudflare 环境配置完成"
                });
            }

            return target;
        }
    }
}
