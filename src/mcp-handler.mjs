import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { APP_VERSION } from './config.mjs';

export function getToolCatalog(allowWrite) {
  return [
    {
      name: 'shared_info',
      title: '共享目录信息',
      description: '查看当前共享目录根路径、是否允许写入、单次读取字节上限与可用工具列表。',
      mode: 'read',
      enabled: true,
      sampleArgs: {},
    },
    {
      name: 'list_files',
      title: '列出目录内容',
      description: '列出共享目录内某个子目录的文件与文件夹（默认根目录 "."）。',
      mode: 'read',
      enabled: true,
      sampleArgs: { path: '.', limit: 50 },
    },
    {
      name: 'read_text_file',
      title: '读取文本文件',
      description: '按 UTF-8 读取文本文件内容，支持 max_bytes 与 offset 分段读取。',
      mode: 'read',
      enabled: true,
      sampleArgs: { path: 'README.txt', max_bytes: 8000, offset: 0 },
    },
    {
      name: 'file_info',
      title: '文件详情',
      description: '获取文件或目录的大小、创建时间、修改时间以及文本行数估算。',
      mode: 'read',
      enabled: true,
      sampleArgs: { path: '.' },
    },
    {
      name: 'find_files',
      title: '递归搜索文件',
      description: '按文件名子串（不区分大小写）递归搜索共享目录。',
      mode: 'read',
      enabled: true,
      sampleArgs: { query: 'txt', path: '.', max_depth: 4, limit: 50 },
    },
    {
      name: 'write_text_file',
      title: '写入文本文件',
      description: '创建、覆盖或追加 UTF-8 文本文件（自动创建父目录）。需开启写权限。',
      mode: 'write',
      enabled: Boolean(allowWrite),
      sampleArgs: { path: 'hello-from-mcp.txt', content: '你好，来自 Local Share MCP！', append: false },
    },
    {
      name: 'make_directory',
      title: '新建目录',
      description: '在共享目录内递归创建文件夹。需开启写权限。',
      mode: 'write',
      enabled: Boolean(allowWrite),
      sampleArgs: { path: 'notes/demo' },
    },
    {
      name: 'move_file',
      title: '移动 / 重命名',
      description: '在共享目录内移动或重命名文件/文件夹（目标不得已存在）。需开启写权限。',
      mode: 'write',
      enabled: Boolean(allowWrite),
      sampleArgs: { from: 'hello-from-mcp.txt', to: 'notes/hello-renamed.txt' },
    },
    {
      name: 'delete_file',
      title: '删除文件 / 目录',
      description: '删除共享目录内的文件或目录（禁止删除根目录）。需开启写权限。',
      mode: 'write',
      enabled: Boolean(allowWrite),
      sampleArgs: { path: 'notes/hello-renamed.txt', recursive: false },
    },
  ];
}

function jsonText(obj) {
  return {
    content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }],
  };
}

export function createMcpServerInstance({
  root,
  allowWrite,
  maxReadBytes,
  sandbox,
  taskInfo = null,
  epochInfo = null,
  onAck = null,
  checkWriteAllowed = null,
}) {
  const canWrite = Boolean(allowWrite);
  const server = new McpServer(
    { name: 'local-share', version: APP_VERSION },
    {
      instructions:
        (taskInfo
          ? `Hard-isolated filesystem access strictly bound to task "${taskInfo.name}" (${taskInfo.id}). `
          : 'Filesystem access to a folder explicitly shared by the user on their Windows PC. ') +
        'All paths are relative to the shared folder root using forward slashes. ' +
        'Start with shared_info or list_files to discover contents.',
    }
  );

  function blockedResult(reason) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              blocked: true,
              reason,
              currentRoot: root,
              isolatedTask: taskInfo ? { id: taskInfo.id, name: taskInfo.name } : null,
              taskEpoch: epochInfo ? epochInfo.id : null,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  server.registerTool(
    'shared_info',
    {
      title: 'Shared folder info',
      description: 'Show the shared folder root, task isolation binding, whether writing is enabled, read size limit, and enabled tools.',
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      if (typeof onAck === 'function') onAck();
      return jsonText({
        root,
        readOnly: !canWrite,
        maxReadBytes,
        pathStyle: 'forward slashes, relative to root',
        isolatedTask: taskInfo ? { id: taskInfo.id, name: taskInfo.name } : null,
        taskEpoch: epochInfo ? epochInfo.id : null,
        tools: getToolCatalog(canWrite)
          .filter((t) => t.enabled)
          .map((t) => t.name),
      });
    }
  );

  server.registerTool(
    'list_files',
    {
      title: 'List files',
      description: 'List files and folders inside a directory of the shared folder (default: root ".").',
      inputSchema: {
        path: z.string().optional().describe('Directory relative to shared root, e.g. "." or "docs"'),
        limit: z.number().int().min(1).max(500).optional().describe('Max entries to return (default 200)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ path: p = '.', limit = 200 }) => {
      if (typeof onAck === 'function') onAck();
      const data = sandbox.listFiles(p, limit);
      return jsonText({
        path: data.path,
        total: data.total,
        returned: data.returned,
        taskEpoch: epochInfo ? epochInfo.id : null,
        entries: data.entries.map((e) => ({
          name: e.name,
          type: e.type,
          size: e.size,
          mtime: e.mtime,
        })),
      });
    }
  );

  server.registerTool(
    'read_text_file',
    {
      title: 'Read text file',
      description: 'Read a UTF-8 text file from the shared folder. Large files are truncated; use offset to page.',
      inputSchema: {
        path: z.string().describe('File path relative to shared root'),
        max_bytes: z.number().int().min(1).max(5_000_000).optional().describe('Max bytes to return'),
        offset: z.number().int().min(0).optional().describe('Byte offset to start reading from (default 0)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ path: p, max_bytes, offset = 0 }) => jsonText(sandbox.readTextFile(p, max_bytes, offset))
  );

  server.registerTool(
    'file_info',
    {
      title: 'File metadata info',
      description: 'Inspect size, timestamps, type, binary check, and line count (for small text files).',
      inputSchema: {
        path: z.string().describe('File or folder path relative to shared root'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ path: p }) => jsonText(sandbox.fileInfo(p))
  );

  server.registerTool(
    'find_files',
    {
      title: 'Find files by name',
      description: 'Recursively search the shared folder for names containing a substring (case-insensitive).',
      inputSchema: {
        query: z.string().min(1).describe('Substring of the file or folder name'),
        path: z.string().optional().describe('Directory to start from (default root)'),
        max_depth: z.number().int().min(0).max(8).optional().describe('Max recursion depth (default 4)'),
        limit: z.number().int().min(1).max(200).optional().describe('Max matches (default 50)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ query, path: p = '.', max_depth = 4, limit = 50 }) => {
      const res = sandbox.findFiles(query, p, max_depth, limit);
      return jsonText({
        query: res.query,
        count: res.count,
        matches: res.matches.map((m) => ({ path: m.path, type: m.type })),
      });
    }
  );

  if (canWrite) {
    server.registerTool(
      'write_text_file',
      {
        title: 'Write text file',
        description:
          'Create or overwrite a UTF-8 text file inside the shared folder (parent folders are created). Use append=true to append.',
        inputSchema: {
          path: z.string().describe('File path relative to shared root'),
          content: z.string().describe('Text content to write'),
          append: z.boolean().optional().describe('Append instead of overwrite'),
          expected_epoch: z.string().optional().describe('Optional taskEpoch guard from shared_info'),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      },
      async ({ path: p, content, append = false, expected_epoch }) => {
        const block = typeof checkWriteAllowed === 'function' ? checkWriteAllowed(expected_epoch, 'write_text_file', p) : null;
        if (block) return blockedResult(block);
        return jsonText(sandbox.writeTextFile(p, content, append));
      }
    );

    server.registerTool(
      'make_directory',
      {
        title: 'Create directory',
        description: 'Create a directory (and missing parent directories) inside the shared folder.',
        inputSchema: {
          path: z.string().describe('Directory path relative to shared root'),
          expected_epoch: z.string().optional().describe('Optional taskEpoch guard from shared_info'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async ({ path: p, expected_epoch }) => {
        const block = typeof checkWriteAllowed === 'function' ? checkWriteAllowed(expected_epoch, 'make_directory', p) : null;
        if (block) return blockedResult(block);
        return jsonText(sandbox.makeDirectory(p));
      }
    );

    server.registerTool(
      'move_file',
      {
        title: 'Move or rename file',
        description: 'Move or rename a file or folder strictly inside the shared folder (fails if destination exists).',
        inputSchema: {
          from: z.string().describe('Existing relative path inside shared root'),
          to: z.string().describe('New relative path inside shared root'),
          expected_epoch: z.string().optional().describe('Optional taskEpoch guard from shared_info'),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      },
      async ({ from, to, expected_epoch }) => {
        const block = typeof checkWriteAllowed === 'function' ? checkWriteAllowed(expected_epoch, 'move_file', `${from} -> ${to}`) : null;
        if (block) return blockedResult(block);
        return jsonText(sandbox.moveFile(from, to));
      }
    );

    server.registerTool(
      'delete_file',
      {
        title: 'Delete file or folder',
        description: 'Delete a file or directory inside the shared folder. Cannot delete the root folder.',
        inputSchema: {
          path: z.string().describe('Relative path to delete inside shared root'),
          recursive: z.boolean().optional().describe('Allow deleting non-empty directories (default false)'),
          expected_epoch: z.string().optional().describe('Optional taskEpoch guard from shared_info'),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      },
      async ({ path: p, recursive = false, expected_epoch }) => {
        const block = typeof checkWriteAllowed === 'function' ? checkWriteAllowed(expected_epoch, 'delete_file', p) : null;
        if (block) return blockedResult(block);
        return jsonText(sandbox.deleteFile(p, recursive));
      }
    );
  }

  return server;
}
