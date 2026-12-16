import React, { useEffect, useState } from 'react';
import { GitBranch, AlertTriangle, X, Archive, UploadCloud } from 'lucide-react';
import { BranchInfo, RemoteInfo } from '../types/git';

interface CreateBranchModalProps {
  open: boolean;
  startPoint: string;
  onClose: () => void;
  onConfirm: (branchName: string, startPoint: string, checkoutAfter: boolean) => Promise<void>;
}

export const CreateBranchModal: React.FC<CreateBranchModalProps> = ({
  open,
  startPoint,
  onClose,
  onConfirm,
}) => {
  const [name, setName] = useState('');
  const [checkoutAfter, setCheckoutAfter] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setCheckoutAfter(true);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    await onConfirm(name.trim(), startPoint, checkoutAfter);
    setSubmitting(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-overlay border border-line rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <GitBranch className="w-4 h-4 text-[#3fb950]" />
            新建分支
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-fg-muted">基于起点 (Commit / Branch)</label>
            <div className="px-3 py-1.5 rounded-md bg-subtle border border-line font-mono text-xs text-accent-link truncate">
              {startPoint || 'HEAD'}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-fg-muted">新分支名称</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如: feature/login-page"
              className="w-full px-3 py-1.5 rounded-md bg-canvas border border-line text-xs text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-fg-secondary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checkoutAfter}
              onChange={(e) => setCheckoutAfter(e.target.checked)}
              className="rounded bg-canvas border-line text-[#238636]"
            />
            创建后立即切换到该分支 (git checkout -b)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs text-fg-secondary bg-muted hover:bg-hover"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              className="px-4 py-1.5 rounded-md text-xs font-medium text-white bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50"
            >
              {submitting ? '创建中...' : '创建分支'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface CreateStashModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (message: string, includeUntracked: boolean) => Promise<void>;
}

export const CreateStashModal: React.FC<CreateStashModalProps> = ({
  open,
  onClose,
  onConfirm,
}) => {
  const [message, setMessage] = useState('');
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setMessage('');
      setIncludeUntracked(true);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    await onConfirm(message.trim(), includeUntracked);
    setSubmitting(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-overlay border border-line rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <Archive className="w-4 h-4 text-accent" />
            贮藏当前更改 (Git Stash)
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-fg-muted">贮藏说明（可选）</label>
            <input
              type="text"
              autoFocus
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="例如: WIP 登录表单校验"
              className="w-full px-3 py-1.5 rounded-md bg-canvas border border-line text-xs text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-fg-secondary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeUntracked}
              onChange={(e) => setIncludeUntracked(e.target.checked)}
              className="rounded bg-canvas border-line"
            />
            包含未跟踪的新文件 (--include-untracked / -u)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs text-fg-secondary bg-muted hover:bg-hover"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-md text-xs font-medium text-white bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50"
            >
              {submitting ? '贮藏中...' : '创建 Stash'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  extraCheckboxLabel?: string;
  onClose: () => void;
  onConfirm: (extraChecked: boolean) => Promise<void>;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = '确认',
  danger = true,
  extraCheckboxLabel,
  onClose,
  onConfirm,
}) => {
  const [extraChecked, setExtraChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setExtraChecked(false);
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    await onConfirm(extraChecked);
    setSubmitting(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-overlay border border-line rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <AlertTriangle className={`w-4 h-4 ${danger ? 'text-[#f85149]' : 'text-amber-500'}`} />
            {title}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-xs text-fg-secondary leading-relaxed whitespace-pre-wrap">{description}</p>

          {extraCheckboxLabel && (
            <label className="flex items-center gap-2 text-xs text-amber-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={extraChecked}
                onChange={(e) => setExtraChecked(e.target.checked)}
                className="rounded bg-canvas border-line"
              />
              {extraCheckboxLabel}
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs text-fg-secondary bg-muted hover:bg-hover"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              onClick={handleConfirm}
              className={`px-4 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-50 ${
                danger ? 'bg-[#da3633] hover:bg-[#f85149]' : 'bg-[#1f6feb] hover:bg-[#388bfd]'
              }`}
            >
              {submitting ? '执行中...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PushBranchModalProps {
  open: boolean;
  branch: BranchInfo | null;
  remotes: RemoteInfo[];
  onClose: () => void;
  onConfirm: (
    branchName: string,
    options: {
      remote: string;
      remoteBranch: string;
      setUpstream: boolean;
      forceWithLease: boolean;
    }
  ) => Promise<void>;
}

export const PushBranchModal: React.FC<PushBranchModalProps> = ({
  open,
  branch,
  remotes,
  onClose,
  onConfirm,
}) => {
  const [remote, setRemote] = useState('origin');
  const [remoteBranch, setRemoteBranch] = useState('');
  const [setUpstream, setSetUpstream] = useState(true);
  const [forceWithLease, setForceWithLease] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && branch) {
      const upstreamRemote = branch.upstream?.includes('/')
        ? branch.upstream.split('/')[0]
        : remotes[0]?.name || 'origin';
      const upstreamBranchName = branch.upstream?.includes('/')
        ? branch.upstream.slice(branch.upstream.indexOf('/') + 1)
        : branch.name;

      setRemote(upstreamRemote);
      setRemoteBranch(upstreamBranchName);
      setSetUpstream(!branch.upstream);
      setForceWithLease(false);
    }
  }, [open, branch, remotes]);

  if (!open || !branch) return null;

  const isFirstPush = !branch.upstream;
  const hasRemotes = remotes.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remote.trim() || !remoteBranch.trim()) return;
    setSubmitting(true);
    await onConfirm(branch.name, {
      remote: remote.trim(),
      remoteBranch: remoteBranch.trim(),
      setUpstream,
      forceWithLease,
    });
    setSubmitting(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-overlay border border-line rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <UploadCloud className="w-4 h-4 text-[#3fb950]" />
            {isFirstPush ? '首次推送 / 发布分支到远程' : '推送分支到远程 (Git Push)'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {isFirstPush && (
            <div className="px-3 py-2 rounded-md bg-accent-subtle border border-accent-border text-xs text-fg">
              本地分支 <span className="font-mono font-semibold">{branch.name}</span> 尚未关联远程上游分支，将默认执行{' '}
              <code className="font-mono text-accent-link">git push -u</code> 建立跟踪关系。
            </div>
          )}

          {!hasRemotes && (
            <div className="px-3 py-2 rounded-md bg-amber-500/15 border border-amber-500/40 text-xs text-amber-500">
              当前仓库尚未配置任何远程仓库（remote），请先在仓库中添加 remote（例如{' '}
              <code className="font-mono">git remote add origin &lt;url&gt;</code>）。
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs text-fg-muted">本地分支</label>
            <div className="px-3 py-1.5 rounded-md bg-subtle border border-line font-mono text-xs text-fg truncate">
              {branch.name}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs text-fg-muted">目标远程仓库 (Remote)</label>
              {hasRemotes ? (
                <select
                  value={remote}
                  onChange={(e) => setRemote(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-md bg-canvas border border-line text-xs font-mono text-fg focus:outline-none focus:border-accent"
                >
                  {remotes.map((r) => (
                    <option key={r.name} value={r.name} title={r.url}>
                      {r.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={remote}
                  onChange={(e) => setRemote(e.target.value)}
                  placeholder="origin"
                  className="w-full px-2.5 py-1.5 rounded-md bg-canvas border border-line text-xs font-mono text-fg focus:outline-none focus:border-accent"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-fg-muted">远程分支名</label>
              <input
                type="text"
                value={remoteBranch}
                onChange={(e) => setRemoteBranch(e.target.value)}
                placeholder={branch.name}
                className="w-full px-2.5 py-1.5 rounded-md bg-canvas border border-line text-xs font-mono text-fg focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {hasRemotes && (
            <div className="text-[11px] font-mono text-fg-subtle truncate" title={remotes.find((r) => r.name === remote)?.url}>
              {remotes.find((r) => r.name === remote)?.url}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-fg-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={setUpstream}
                onChange={(e) => setSetUpstream(e.target.checked)}
                className="rounded bg-canvas border-line"
              />
              设为上游跟踪分支 (git push -u)
            </label>

            <label className="flex items-center gap-2 text-xs text-amber-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={forceWithLease}
                onChange={(e) => setForceWithLease(e.target.checked)}
                className="rounded bg-canvas border-line"
              />
              安全强制推送 (--force-with-lease)
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs text-fg-secondary bg-muted hover:bg-hover"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!hasRemotes || !remote.trim() || !remoteBranch.trim() || submitting}
              className="px-4 py-1.5 rounded-md text-xs font-medium text-white bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50"
            >
              {submitting ? '推送中...' : isFirstPush ? '发布并推送 (Push -u)' : '立即推送 (Push)'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
