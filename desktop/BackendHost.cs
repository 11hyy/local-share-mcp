using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace LocalShareMCP
{
    internal sealed class BackendHost : IDisposable
    {
        public const string CoreVersion = "3.2.0";
        private const string EmbeddedResourceName = "LocalShareMCP.core.exe";

        private readonly JobObject _job;
        private readonly JavaScriptSerializer _json;
        private readonly HttpClient _http;
        private Process _process;
        private string _adminToken;
        private readonly List<string> _recentStdLog = new List<string>();
        private readonly object _logLock = new object();

        public string DataDir { get; private set; }
        public int McpPort { get; private set; }
        public int AdminPort { get; private set; }
        public string CloudflaredPath { get; set; }
        public bool IsRunning { get { return _process != null && !_process.HasExited; } }

        public event Action<string> LogLine;

        public BackendHost(string dataDir)
        {
            DataDir = dataDir;
            _job = new JobObject();
            _json = new JavaScriptSerializer();
            _json.MaxJsonLength = 8 * 1024 * 1024;
            HttpClientHandler handler = new HttpClientHandler();
            handler.UseProxy = false; // Loopback IPC must NEVER go through HTTP proxy!
            _http = new HttpClient(handler);
            _http.Timeout = TimeSpan.FromSeconds(45);
        }

        private void EmitLog(string line)
        {
            if (string.IsNullOrWhiteSpace(line)) return;
            lock (_logLock)
            {
                _recentStdLog.Add(line);
                if (_recentStdLog.Count > 200) _recentStdLog.RemoveAt(0);
            }
            Action<string> h = LogLine;
            if (h != null) h(line);
        }

        private static int FindAvailablePort(int preferred)
        {
            if (IsPortFree(preferred)) return preferred;
            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int free = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return free;
        }

        private static bool IsPortFree(int port)
        {
            try
            {
                TcpListener listener = new TcpListener(IPAddress.Loopback, port);
                listener.Start();
                listener.Stop();
                return true;
            }
            catch
            {
                return false;
            }
        }

        private int ReadPreferredPort()
        {
            try
            {
                string cfgPath = Path.Combine(DataDir, "config.json");
                if (File.Exists(cfgPath))
                {
                    string raw = File.ReadAllText(cfgPath, Encoding.UTF8).TrimStart('\uFEFF');
                    Dictionary<string, object> obj = _json.Deserialize<Dictionary<string, object>>(raw);
                    if (obj != null && obj.ContainsKey("port"))
                    {
                        int p = Convert.ToInt32(obj["port"]);
                        if (p > 0 && p < 65536) return p;
                    }
                }
            }
            catch { }
            return 3000;
        }

        private string EnsureCoreBinary()
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            Stream res = asm.GetManifestResourceStream(EmbeddedResourceName);
            if (res == null)
            {
                // Fallback for dev runs where core sits next to the GUI binary.
                string sideBySide = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "local-share-mcp-core.exe");
                if (File.Exists(sideBySide)) return sideBySide;
                throw new FileNotFoundException("未找到内置核心组件 (LocalShareMCP.core.exe)。");
            }

            using (res)
            {
                string runtimeDir = Path.Combine(DataDir, "runtime", "v" + CoreVersion);
                if (!Directory.Exists(runtimeDir)) Directory.CreateDirectory(runtimeDir);
                string outPath = Path.Combine(runtimeDir, "local-share-mcp-core.exe");

                bool needExtract = true;
                if (File.Exists(outPath))
                {
                    FileInfo fi = new FileInfo(outPath);
                    if (fi.Length == res.Length) needExtract = false;
                }

                if (needExtract)
                {
                    string tmp = outPath + ".tmp";
                    using (FileStream fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 81920))
                    {
                        res.CopyTo(fs);
                    }
                    if (File.Exists(outPath))
                    {
                        try { File.Delete(outPath); } catch { }
                    }
                    File.Move(tmp, outPath);
                }

                return outPath;
            }
        }

        public async Task StartAsync(CancellationToken cancel)
        {
            if (IsRunning) return;

            if (!Directory.Exists(DataDir)) Directory.CreateDirectory(DataDir);
            string coreExe = EnsureCoreBinary();

            int prefPort = ReadPreferredPort();
            McpPort = FindAvailablePort(prefPort);
            AdminPort = FindAvailablePort(McpPort + 1 == prefPort + 1 ? prefPort + 1 : McpPort + 1);
            if (AdminPort == McpPort) AdminPort = FindAvailablePort(0);

            StringBuilder args = new StringBuilder();
            args.Append("--no-open --headless --ipc-ready --no-tunnel --no-cf-download ");
            args.Append("--port ").Append(McpPort).Append(' ');
            args.Append("--admin-port ").Append(AdminPort).Append(' ');
            args.Append("--data-dir \"").Append(DataDir.Replace("\"", "")).Append("\"");

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = coreExe;
            psi.Arguments = args.ToString();
            psi.WorkingDirectory = DataDir;
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            if (!string.IsNullOrEmpty(CloudflaredPath))
            {
                psi.EnvironmentVariables["CLOUDFLARED_PATH"] = CloudflaredPath;
            }

            TaskCompletionSource<bool> readyTcs = new TaskCompletionSource<bool>();
            Process proc = new Process();
            proc.StartInfo = psi;
            proc.EnableRaisingEvents = true;

            proc.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data == null) return;
                if (e.Data.StartsWith("@@LSM_READY@@ "))
                {
                    try
                    {
                        string payload = e.Data.Substring("@@LSM_READY@@ ".Length);
                        Dictionary<string, object> obj = _json.Deserialize<Dictionary<string, object>>(payload);
                        _adminToken = Convert.ToString(obj["adminToken"]);
                        AdminPort = Convert.ToInt32(obj["adminPort"]);
                        McpPort = Convert.ToInt32(obj["port"]);
                        readyTcs.TrySetResult(true);
                    }
                    catch (Exception ex)
                    {
                        readyTcs.TrySetException(ex);
                    }
                    return;
                }
                EmitLog(e.Data);
            };

            proc.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data == null) return;
                EmitLog("[err] " + e.Data);
            };

            proc.Exited += delegate
            {
                readyTcs.TrySetException(new InvalidOperationException("本地服务进程意外退出 (code=" + proc.ExitCode + ")"));
            };

            _process = proc;
            proc.Start();
            _job.AddProcess(proc);
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();

            using (cancel.Register(delegate { readyTcs.TrySetCanceled(); }))
            {
                Task timeout = Task.Delay(15000);
                Task completed = await Task.WhenAny(readyTcs.Task, timeout).ConfigureAwait(false);
                if (completed == timeout)
                {
                    Stop();
                    throw new TimeoutException("启动本地 MCP 服务超时。");
                }
                await readyTcs.Task.ConfigureAwait(false);
            }
        }

        private async Task<Dictionary<string, object>> SendJsonAsync(HttpMethod method, string path, object body)
        {
            if (string.IsNullOrEmpty(_adminToken))
            {
                throw new InvalidOperationException("本地服务尚未就绪。");
            }

            string url = "http://127.0.0.1:" + AdminPort + path;
            using (HttpRequestMessage req = new HttpRequestMessage(method, url))
            {
                req.Headers.Add("X-Admin-Token", _adminToken);
                if (body != null)
                {
                    string jsonBody = _json.Serialize(body);
                    req.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                }

                using (HttpResponseMessage resp = await _http.SendAsync(req).ConfigureAwait(false))
                {
                    string text = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                    Dictionary<string, object> parsed = _json.Deserialize<Dictionary<string, object>>(text);
                    if (!resp.IsSuccessStatusCode)
                    {
                        string msg = (parsed != null && parsed.ContainsKey("error"))
                            ? Convert.ToString(parsed["error"])
                            : ("HTTP " + (int)resp.StatusCode);
                        throw new InvalidOperationException(msg);
                    }
                    return parsed ?? new Dictionary<string, object>();
                }
            }
        }

        public Task<Dictionary<string, object>> GetStatusAsync()
        {
            return SendJsonAsync(HttpMethod.Get, "/api/status", null);
        }

        public async Task<string> GetTokenAsync()
        {
            Dictionary<string, object> res = await SendJsonAsync(HttpMethod.Get, "/api/token", null).ConfigureAwait(false);
            return res.ContainsKey("token") ? Convert.ToString(res["token"]) : string.Empty;
        }

        public Task<Dictionary<string, object>> RegenerateTokenAsync(bool revokeOAuth)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["revokeOAuth"] = revokeOAuth;
            return SendJsonAsync(HttpMethod.Post, "/api/token/regenerate", body);
        }

        public Task<Dictionary<string, object>> UpdateConfigAsync(Dictionary<string, object> patch)
        {
            return SendJsonAsync(HttpMethod.Post, "/api/config", patch);
        }

        public Task<Dictionary<string, object>> StartTunnelAsync(string provider)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            if (!string.IsNullOrEmpty(provider)) body["provider"] = provider;
            return SendJsonAsync(HttpMethod.Post, "/api/tunnel/start", body);
        }

        public Task<Dictionary<string, object>> StopTunnelAsync()
        {
            return SendJsonAsync(HttpMethod.Post, "/api/tunnel/stop", new Dictionary<string, object>());
        }

        public Task<Dictionary<string, object>> SetManualTunnelAsync(string url)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["url"] = url ?? string.Empty;
            return SendJsonAsync(HttpMethod.Post, "/api/tunnel/manual", body);
        }

        public async Task<List<string>> GetLogsAsync(string source, int lines)
        {
            Dictionary<string, object> res = await SendJsonAsync(
                HttpMethod.Get,
                "/api/logs?source=" + Uri.EscapeDataString(source) + "&lines=" + lines,
                null).ConfigureAwait(false);
            List<string> list = new List<string>();
            if (res.ContainsKey("lines") && res["lines"] is System.Collections.IEnumerable && !(res["lines"] is string))
            {
                foreach (object item in (System.Collections.IEnumerable)res["lines"])
                {
                    list.Add(Convert.ToString(item));
                }
            }
            return list;
        }

        public Task<Dictionary<string, object>> RevokeAllOAuthAsync()
        {
            return SendJsonAsync(HttpMethod.Post, "/api/oauth/revoke-all", new Dictionary<string, object>());
        }

        public Task<Dictionary<string, object>> ApplyAntigravityAsync()
        {
            return SendJsonAsync(HttpMethod.Post, "/api/clients/apply-antigravity", new Dictionary<string, object>());
        }

        public Task<Dictionary<string, object>> OpenFolderAsync(string target)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["target"] = target;
            return SendJsonAsync(HttpMethod.Post, "/api/server/open-folder", body);
        }

        public Task<Dictionary<string, object>> GetActivityAsync(int sinceId, int limit)
        {
            return SendJsonAsync(HttpMethod.Get, "/api/activity?since=" + sinceId + "&limit=" + limit, null);
        }

        public Task<Dictionary<string, object>> PushActivityNoteAsync(string kind, string title, string detail)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["kind"] = kind ?? "system";
            body["title"] = title ?? "任务事件";
            body["detail"] = detail ?? string.Empty;
            return SendJsonAsync(HttpMethod.Post, "/api/activity/note", body);
        }

        public Task<Dictionary<string, object>> GetTasksAsync()
        {
            return SendJsonAsync(HttpMethod.Get, "/api/tasks", null);
        }

        public Task<Dictionary<string, object>> SaveTasksAsync(List<Dictionary<string, object>> tasks)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["tasks"] = tasks;
            return SendJsonAsync(HttpMethod.Post, "/api/tasks", body);
        }

        public Task<Dictionary<string, object>> ListFilesAsync(string relPath)
        {
            return SendJsonAsync(HttpMethod.Get, "/api/files?path=" + Uri.EscapeDataString(relPath ?? ".") + "&limit=200", null);
        }

        public Task<Dictionary<string, object>> ReadFilePreviewAsync(string relPath)
        {
            return SendJsonAsync(HttpMethod.Get, "/api/files/read?path=" + Uri.EscapeDataString(relPath ?? string.Empty) + "&maxBytes=24000", null);
        }

        public Task<Dictionary<string, object>> WriteFileAsync(string relPath, string content)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["path"] = relPath;
            body["content"] = content ?? string.Empty;
            body["append"] = false;
            return SendJsonAsync(HttpMethod.Post, "/api/files/write", body);
        }

        public Task<Dictionary<string, object>> RunDiagnosticsAsync()
        {
            return SendJsonAsync(HttpMethod.Get, "/api/diagnostics", null);
        }

        public void Stop()
        {
            Process proc = _process;
            _process = null;
            if (proc == null) return;

            try
            {
                if (!proc.HasExited && !string.IsNullOrEmpty(_adminToken))
                {
                    try
                    {
                        SendJsonAsync(HttpMethod.Post, "/api/server/shutdown", new Dictionary<string, object>()).Wait(1200);
                    }
                    catch { }
                }
            }
            catch { }

            try
            {
                if (!proc.HasExited)
                {
                    if (!proc.WaitForExit(1500))
                    {
                        proc.Kill();
                    }
                }
            }
            catch { }
            finally
            {
                try { proc.Dispose(); } catch { }
            }
        }

        public void Dispose()
        {
            Stop();
            _http.Dispose();
            _job.Dispose();
        }
    }
}
