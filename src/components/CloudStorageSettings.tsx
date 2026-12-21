import React, { useEffect, useState } from 'react';
import {
  Cloud,
  CloudOff,
  HardDriveDownload,
  Loader2,
  Server,
  ShieldCheck,
  X,
  CheckCircle2,
} from 'lucide-react';
import {
  CloudProviderAvailability,
  StorageDestinationId,
} from '../types/classroom';
import {
  clearCloudConnection,
  CloudProviderId,
  connectThirdPartyCloud,
  fetchCloudProviderAvailability,
  getCloudConnection,
  getSavedDefaultStorageDestination,
  saveDefaultStorageDestination,
  subscribeCloudConnections,
} from '../utils/cloudAuth';
import { playMechanicalClick } from '../utils/sound';

interface CloudStorageSettingsProps {
  open: boolean;
  onClose: () => void;
  onDefaultDestinationChange?: (dest: StorageDestinationId) => void;
}

export const CloudStorageSettings: React.FC<CloudStorageSettingsProps> = ({
  open,
  onClose,
  onDefaultDestinationChange,
}) => {
  const [availability, setAvailability] = useState<CloudProviderAvailability | null>(null);
  const [defaultDest, setDefaultDest] = useState<StorageDestinationId>(
    getSavedDefaultStorageDestination,
  );
  const [connecting, setConnecting] = useState<CloudProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const unsub = subscribeCloudConnections(() => setTick((t) => t + 1));
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void fetchCloudProviderAvailability()
      .then(setAvailability)
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load cloud storage availability.');
      });
  }, [open]);

  if (!open) return null;

  const oneDriveConn = getCloudConnection('onedrive');
  const dropboxConn = getCloudConnection('dropbox');

  const handleSelectDefault = (dest: StorageDestinationId) => {
    playMechanicalClick('on');
    setDefaultDest(dest);
    saveDefaultStorageDestination(dest);
    onDefaultDestinationChange?.(dest);
  };

  const handleConnect = async (provider: CloudProviderId) => {
    playMechanicalClick('on');
    setError(null);
    setConnecting(provider);
    try {
      await connectThirdPartyCloud(provider);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not connect ${provider}.`);
    } finally {
      setConnecting(null);
    }
  };

  const handleDisconnect = async (provider: CloudProviderId) => {
    playMechanicalClick('off');
    clearCloudConnection(provider);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cloud Storage Settings"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              className="text-lg font-semibold text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Cloud Storage Settings
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Optional professor-owned destinations for lecture recordings.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cloud storage settings"
            className="min-w-[38px] min-h-[38px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto lecture-scroll p-4 sm:p-5 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-xs text-[var(--danger-text)]">
              {error}
            </div>
          )}

          {/* Privacy Guarantee Banner */}
          <div className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">
                Professor-Owned &amp; Optional
              </p>
              <p className="leading-relaxed">
                Cloud storage is completely optional. Olden Era only writes lecture videos into a
                dedicated <strong className="text-[var(--text-primary)]">Olden Era</strong> folder
                inside your account with your permission, never reading or exposing your other files.
              </p>
            </div>
          </div>

          {/* Connected Accounts */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Optional Storage Destinations
            </h3>

            {/* Microsoft OneDrive */}
            <div className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Cloud className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Microsoft OneDrive</span>
                  {oneDriveConn && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-medium">
                      <CheckCircle2 className="w-3 h-3" />
                      Connected
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {oneDriveConn
                    ? oneDriveConn.accountLabel
                    : availability?.onedrive.note || 'Checking provider configuration...'}
                </p>
              </div>
              {availability?.onedrive.configured ? (
                oneDriveConn ? (
                  <button
                    type="button"
                    onClick={() => void handleDisconnect('onedrive')}
                    className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-medium text-[var(--danger-text)] cursor-pointer"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connecting === 'onedrive'}
                    onClick={() => void handleConnect('onedrive')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {connecting === 'onedrive' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Connect OneDrive</span>
                  </button>
                )
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                  <CloudOff className="w-3.5 h-3.5" />
                  Needs Server Keys
                </span>
              )}
            </div>

            {/* Dropbox */}
            <div className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Cloud className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Dropbox</span>
                  {dropboxConn && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-medium">
                      <CheckCircle2 className="w-3 h-3" />
                      Connected
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {dropboxConn
                    ? dropboxConn.accountLabel
                    : availability?.dropbox.note || 'Checking provider configuration...'}
                </p>
              </div>
              {availability?.dropbox.configured ? (
                dropboxConn ? (
                  <button
                    type="button"
                    onClick={() => void handleDisconnect('dropbox')}
                    className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-medium text-[var(--danger-text)] cursor-pointer"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connecting === 'dropbox'}
                    onClick={() => void handleConnect('dropbox')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {connecting === 'dropbox' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Connect Dropbox</span>
                  </button>
                )
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                  <CloudOff className="w-3.5 h-3.5" />
                  Needs Server Keys
                </span>
              )}
            </div>
          </div>

          {/* Default Save Destination */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Default Post-Recording Destination
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  { id: 'server', label: 'Olden Era Archive (30 days)', icon: Server },
                  { id: 'device', label: 'Download to This Device', icon: HardDriveDownload },
                  ...(availability?.onedrive.configured
                    ? [{ id: 'onedrive' as const, label: 'Microsoft OneDrive', icon: Cloud }]
                    : []),
                  ...(availability?.dropbox.configured
                    ? [{ id: 'dropbox' as const, label: 'Dropbox', icon: Cloud }]
                    : []),
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = defaultDest === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectDefault(opt.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                        : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[var(--bg-header)] border-t border-[var(--border-subtle)] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
