using System;
using System.Collections.Generic;

namespace LocalShareMCP
{
    internal sealed class TaskWorkspace
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string Folder { get; set; }
        public bool AllowWrite { get; set; }
        public string CreatedAt { get; set; }
        public string LastActiveAt { get; set; }

        public Dictionary<string, object> ToDict()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["id"] = Id ?? Guid.NewGuid().ToString("N").Substring(0, 12);
            d["name"] = Name ?? "未命名任务";
            d["folder"] = Folder ?? string.Empty;
            d["allowWrite"] = AllowWrite;
            d["createdAt"] = CreatedAt ?? DateTime.UtcNow.ToString("o");
            d["lastActiveAt"] = LastActiveAt ?? DateTime.UtcNow.ToString("o");
            return d;
        }

        public static TaskWorkspace FromDict(Dictionary<string, object> d)
        {
            if (d == null) return null;
            TaskWorkspace t = new TaskWorkspace();
            t.Id = d.ContainsKey("id") ? Convert.ToString(d["id"]) : Guid.NewGuid().ToString("N").Substring(0, 12);
            t.Name = d.ContainsKey("name") ? Convert.ToString(d["name"]) : "未命名任务";
            t.Folder = d.ContainsKey("folder") ? Convert.ToString(d["folder"]) : string.Empty;
            t.AllowWrite = d.ContainsKey("allowWrite") && Convert.ToBoolean(d["allowWrite"]);
            t.CreatedAt = d.ContainsKey("createdAt") ? Convert.ToString(d["createdAt"]) : DateTime.UtcNow.ToString("o");
            t.LastActiveAt = d.ContainsKey("lastActiveAt") ? Convert.ToString(d["lastActiveAt"]) : t.CreatedAt;
            return t;
        }
    }

    internal sealed class ActivityItem
    {
        public int Id { get; set; }
        public string Ts { get; set; }
        public string Kind { get; set; } // read | write | auth | system
        public string Title { get; set; }
        public string Detail { get; set; }
        public string Tool { get; set; }
        public string Method { get; set; }
        public int Status { get; set; }
        public int DurationMs { get; set; }
        public bool IsError { get; set; }

        public static ActivityItem FromDict(Dictionary<string, object> d)
        {
            if (d == null) return null;
            ActivityItem item = new ActivityItem();
            item.Id = d.ContainsKey("id") && d["id"] != null ? Convert.ToInt32(d["id"]) : 0;
            item.Ts = d.ContainsKey("ts") ? Convert.ToString(d["ts"]) : string.Empty;
            item.Kind = d.ContainsKey("kind") ? Convert.ToString(d["kind"]) : "system";
            item.Title = d.ContainsKey("title") ? Convert.ToString(d["title"]) : string.Empty;
            item.Detail = d.ContainsKey("detail") ? Convert.ToString(d["detail"]) : string.Empty;
            item.Tool = d.ContainsKey("tool") && d["tool"] != null ? Convert.ToString(d["tool"]) : string.Empty;
            item.Method = d.ContainsKey("method") && d["method"] != null ? Convert.ToString(d["method"]) : string.Empty;
            item.Status = d.ContainsKey("status") && d["status"] != null ? Convert.ToInt32(d["status"]) : 0;
            item.DurationMs = d.ContainsKey("durationMs") && d["durationMs"] != null ? Convert.ToInt32(d["durationMs"]) : 0;
            item.IsError = d.ContainsKey("isError") && d["isError"] != null && Convert.ToBoolean(d["isError"]);
            return item;
        }
    }

    internal sealed class WorkspaceFileEntry
    {
        public string Name { get; set; }
        public string RelPath { get; set; }
        public string Type { get; set; }
        public long Size { get; set; }
        public string Mtime { get; set; }
    }
}
