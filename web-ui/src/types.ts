export interface ToolItem {
  name: string;
  title: string;
  description: string;
  mode: 'read' | 'write';
  enabled: boolean;
  sampleArgs?: Record<string, unknown>;
}

export interface TunnelState {
  status: 'stopped' | 'starting' | 'connected' | 'error';
  provider: 'cloudflare' | 'localhost.run' | 'manual' | null;
  publicUrl: string | null;
  mcpUrl: string | null;
  startedAt: string | null;
  error: string | null;
  fallbackUsed?: boolean;
}

export interface EpochInfo {
  number: number;
  id: string;
  guardActive: boolean;
  blockedWrites: number;
}

export interface AppStatus {
  ok: boolean;
  service: string;
  version: string;
  pid: number;
  startedAt: string;
  uptimeSec: number;
  platform: string;
  arch: string;
  nodeVersion: string;
  isSea: boolean;
  port: number;
  adminPort: number;
  mcpUrlLocal: string;
  root: string;
  dataDir: string;
  tokenFile: string;
  tokenPreview: string;
  tokenLength: number;
  allowWrite: boolean;
  maxReadBytes: number;
  autoTunnel: boolean;
  tunnelProvider: 'auto' | 'cloudflare' | 'localhost.run';
  manualTunnelUrl: string;
  hasCloudflared: boolean;
  cloudflaredPath: string | null;
  hasSsh: boolean;
  tunnel: TunnelState;
  oauthCounts: { clients: number; accessTokens: number; refreshTokens: number };
  stats: {
    totalRequests: number;
    toolCalls: number;
    authFailures: number;
    blockedWrites?: number;
    lastCallAt: string | null;
    lastTool: string | null;
  };
  epoch?: EpochInfo | null;
  antigravity: {
    configPath: string;
    exists: boolean;
    configured: boolean;
    url: string | null;
    tokenMatches: boolean;
  };
  tools: ToolItem[];
}

export interface TaskWorkspace {
  id: string;
  name: string;
  folder: string;
  allowWrite: boolean;
  createdAt: string;
  lastActiveAt: string;
}

export interface ActivityEntry {
  id: number;
  ts: string;
  kind: 'read' | 'write' | 'auth' | 'system';
  title: string;
  detail: string;
  tool: string | null;
  method: string | null;
  status: number | null;
  durationMs: number | null;
  isError: boolean;
}

export interface FileEntry {
  name: string;
  relPath: string;
  type: 'dir' | 'file' | 'other';
  size: number | null;
  mtime: string | null;
}

export interface OAuthClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: string;
  scope: string;
  created_at: number | null;
  activeAccess: number;
  activeRefresh: number;
}

export interface OAuthTokenItem {
  id: string;
  preview: string;
  client_id: string;
  client_name: string;
  scope: string;
  exp: number;
  last_used_at: number | null;
}

export interface DiagnosticCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface CfProgressDetail {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  message: string;
  done?: boolean;
  error?: string;
}

export type ActiveView = 'workspace' | 'files' | 'oauth' | 'playground' | 'connect' | 'settings';
