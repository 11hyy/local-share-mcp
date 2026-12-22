import { useEffect, useState } from 'react';
import { Shield, Trash2, KeyRound, RefreshCw, Users } from 'lucide-react';
import { SpotlightCard, ConfirmModal } from '@/components/ui/Primitives';
import { apiFetch } from '@/lib/api';
import { formatRemainingTtl, formatShortTime } from '@/lib/utils';
import type { OAuthClient, OAuthTokenItem } from '@/types';

interface Props {
  onNotify: (t: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
  onChanged: () => void;
}

export function OAuthView({ onNotify, onChanged }: Props) {
  const [clients, setClients] = useState<OAuthClient[]>([]);
  const [accessTokens, setAccessTokens] = useState<OAuthTokenItem[]>([]);
  const [refreshTokens, setRefreshTokens] = useState<OAuthTokenItem[]>([]);
  const [, setTick] = useState(0);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    action: () => Promise<void>;
  }>({ open: false, title: '', message: '', action: async () => {} });

  async function load() {
    try {
      const res = await apiFetch<{
        clients: OAuthClient[];
        accessTokens: OAuthTokenItem[];
        refreshTokens: OAuthTokenItem[];
      }>('/api/oauth');
      setClients(res.clients || []);
      setAccessTokens(res.accessTokens || []);
      setRefreshTokens(res.refreshTokens || []);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-white">OAuth 2.1 授权管理</h2>
          <p className="mt-1 text-xs text-slate-400">
            管理已动态注册的客户端（如 Google Gemini、claude.ai）与脱敏访问 / 刷新令牌。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> 刷新
          </button>
          <button
            onClick={() =>
              setConfirmState({
                open: true,
                title: '吊销全部 OAuth 授权？',
                message: '将移除全部已注册客户端及所有访问 / 刷新令牌，Gemini 等客户端下次需重新输入口令授权。',
                action: async () => {
                  await apiFetch('/api/oauth/revoke-all', { method: 'POST', body: {} });
                  onNotify('已吊销全部 OAuth 授权', 'warning');
                  await load();
                  onChanged();
                },
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            <Trash2 className="h-3.5 w-3.5" /> 全部吊销
          </button>
        </div>
      </div>

      {/* Clients */}
      <SpotlightCard className="p-5">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
          <Users className="h-4 w-4 text-sky-400" /> 已注册客户端 ({clients.length})
        </div>
        {clients.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] p-6 text-center text-xs text-slate-500">
            暂无已注册的 OAuth 客户端
          </div>
        ) : (
          <div className="space-y-2.5">
            {clients.map((c) => (
              <div
                key={c.client_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#080c12] p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{c.client_name || '未命名客户端'}</span>
                    <span className="font-mono-code rounded bg-white/[0.06] px-2 py-0.5 text-[11px] text-slate-300">
                      {c.client_id}
                    </span>
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                      Access {c.activeAccess} · Refresh {c.activeRefresh}
                    </span>
                  </div>
                  <div className="font-mono-code mt-1.5 truncate text-[11px] text-slate-400">
                    回调: {(c.redirect_uris || []).join(', ')}
                  </div>
                </div>
                <button
                  onClick={() =>
                    setConfirmState({
                      open: true,
                      title: `吊销客户端「${c.client_name || c.client_id}」？`,
                      message: '该客户端关联的访问令牌和刷新令牌会立即失效。',
                      action: async () => {
                        await apiFetch('/api/oauth/revoke-client', { method: 'POST', body: { client_id: c.client_id } });
                        onNotify('已吊销客户端', 'warning');
                        await load();
                        onChanged();
                      },
                    })
                  }
                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-500/20"
                >
                  吊销
                </button>
              </div>
            ))}
          </div>
        )}
      </SpotlightCard>

      {/* Tokens */}
      <div className="grid gap-5 lg:grid-cols-2">
        {[
          { title: 'Access Tokens（1 小时）', type: 'access' as const, items: accessTokens, color: 'text-sky-400' },
          { title: 'Refresh Tokens（30 天）', type: 'refresh' as const, items: refreshTokens, color: 'text-amber-400' },
        ].map((bucket) => (
          <SpotlightCard key={bucket.type} className="p-5" spotColor="rgba(245,166,35,0.12)">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              {bucket.type === 'access' ? <KeyRound className={`h-4 w-4 ${bucket.color}`} /> : <Shield className={`h-4 w-4 ${bucket.color}`} />}
              {bucket.title} ({bucket.items.length})
            </div>
            {bucket.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.1] p-5 text-center text-xs text-slate-500">
                暂无活跃令牌
              </div>
            ) : (
              <div className="space-y-2">
                {bucket.items.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#080c12] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-code text-xs font-semibold text-slate-100">{t.preview}</span>
                        <span className="text-[11px] text-slate-400">{t.client_name || t.client_id}</span>
                      </div>
                      <div className="font-mono-code mt-0.5 text-[10.5px] text-slate-500">
                        #{t.id} · 剩余 {formatRemainingTtl(t.exp)} · {formatShortTime(t.last_used_at ? new Date(t.last_used_at).toISOString() : null)}
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch('/api/oauth/revoke-token', { method: 'POST', body: { type: bucket.type, id: t.id } });
                        onNotify('令牌已吊销', 'warning');
                        await load();
                        onChanged();
                      }}
                      className="rounded-md border border-white/[0.1] px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/15"
                    >
                      吊销
                    </button>
                  </div>
                ))}
              </div>
            )}
          </SpotlightCard>
        ))}
      </div>

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        danger
        confirmText="确认吊销"
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
        onConfirm={async () => {
          const fn = confirmState.action;
          setConfirmState((s) => ({ ...s, open: false }));
          await fn();
        }}
      />
      </div>
    </div>
  );
}
