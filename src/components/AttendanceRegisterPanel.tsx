import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AttendanceEntryRecord,
  AttendancePermissionSet,
  AttendanceRosterItem,
  AttendanceSessionRecord,
} from '../types/classroom';
import { exportAttendanceExcel, exportAttendancePdf } from '../utils/attendanceExport';
import { playMechanicalClick } from '../utils/sound';

interface AttendanceRegisterPanelProps {
  roomCode: string;
  hallTitle: string;
  isHost: boolean;
  isCohost: boolean;
  attendancePermissions: AttendancePermissionSet;
  apiToken: string | null;
  attendanceUpdatedTick: number;
}

function parseRosterText(raw: string): AttendanceRosterItem[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const items: AttendanceRosterItem[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const parts = line.split(/[,\t;|]+/).map((p) => p.trim());
    const reg = parts[0];
    if (!reg || /^reg(istration)?/i.test(reg)) continue;
    const key = reg.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      registrationNumber: reg.slice(0, 48),
      fullName: parts[1] ? parts[1].slice(0, 80) : undefined,
    });
    if (items.length >= 500) break;
  }
  return items;
}

export const AttendanceRegisterPanel: React.FC<AttendanceRegisterPanelProps> = ({
  roomCode,
  hallTitle,
  isHost,
  isCohost,
  attendancePermissions,
  apiToken,
  attendanceUpdatedTick,
}) => {
  const canView = isHost || (isCohost && attendancePermissions.viewAttendance);
  const canDownload = isHost || (isCohost && attendancePermissions.downloadReports);
  const canManage = isHost || (isCohost && attendancePermissions.manageAttendance);

  const [sessions, setSessions] = useState<AttendanceSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createTitle, setCreateTitle] = useState(`${hallTitle} Lecture`);
  const [createClassroom, setCreateClassroom] = useState(hallTitle);
  const [createClosing, setCreateClosing] = useState('');
  const [rosterText, setRosterText] = useState('');
  const [creating, setCreating] = useState(false);

  // Search, manual entry, editing & audit UI state
  const [searchTerm, setSearchTerm] = useState('');
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualReg, setManualReg] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editReg, setEditReg] = useState('');
  const [editStatus, setEditStatus] =
    useState<AttendanceEntryRecord['status']>('student_submitted');
  const [showAudit, setShowAudit] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'excel' | null>(null);

  const loadSessions = useCallback(async () => {
    if (!apiToken || !canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/attendance`, {
        headers: { Authorization: `Bearer ${apiToken}` },
      });
      const data = (await res.json()) as {
        sessions?: AttendanceSessionRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load attendance registers.');
      }
      const list = data.sessions || [];
      setSessions(list);
      setSelectedSessionId((prev) =>
        prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance registers.');
    } finally {
      setLoading(false);
    }
  }, [apiToken, canView, roomCode]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions, attendanceUpdatedTick]);

  const activeSession = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null;

  const replaceSessionInState = (updated: AttendanceSessionRecord) => {
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((s) => (s.id === updated.id ? updated : s));
    });
    setSelectedSessionId(updated.id);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiToken || !canManage || creating) return;
    setError(null);
    setCreating(true);
    playMechanicalClick('on');
    try {
      const closingMs = createClosing ? new Date(createClosing).getTime() : null;
      const roster = parseRosterText(rosterText);
      const res = await fetch('/api/attendance/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify({
          title: createTitle.trim() || `${hallTitle} Lecture`,
          classroomName: createClassroom.trim() || hallTitle,
          closingTime: closingMs && !Number.isNaN(closingMs) ? closingMs : null,
          roster,
        }),
      });
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Could not create attendance register.');
      }
      replaceSessionInState(data.session);
      setShowCreateForm(false);
      setRosterText('');
      setCreateClosing('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create register.');
    } finally {
      setCreating(false);
    }
  };

  const handleRosterFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRosterText(reader.result.slice(0, 60_000));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyShareLink = async (session: AttendanceSessionRecord) => {
    const url = `${window.location.origin}/?attendance=${encodeURIComponent(
      session.id,
    )}&room=${encodeURIComponent(roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      playMechanicalClick('on');
      setCopiedId(session.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === session.id ? null : curr)), 2200);
    } catch {
      setError('Copy failed. Please copy the link manually.');
    }
  };

  const handleToggleStatus = async (session: AttendanceSessionRecord) => {
    if (!apiToken || !canManage) return;
    setError(null);
    playMechanicalClick(session.status === 'open' ? 'off' : 'on');
    try {
      const nextStatus = session.status === 'open' ? 'closed' : 'open';
      const res = await fetch(
        `/api/attendance/sessions/${encodeURIComponent(session.id)}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            status: nextStatus,
            closingTime: nextStatus === 'open' ? null : undefined,
          }),
        },
      );
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Could not update register status.');
      }
      replaceSessionInState(data.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiToken || !activeSession || !canManage || manualBusy) return;
    setError(null);
    setManualBusy(true);
    playMechanicalClick('on');
    try {
      const res = await fetch(
        `/api/attendance/sessions/${encodeURIComponent(activeSession.id)}/entries`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            fullName: manualName.trim(),
            registrationNumber: manualReg.trim(),
            email: manualEmail.trim(),
          }),
        },
      );
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Could not add scholar.');
      }
      replaceSessionInState(data.session);
      setManualName('');
      setManualReg('');
      setManualEmail('');
      setShowManualAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual addition failed.');
    } finally {
      setManualBusy(false);
    }
  };

  const handleSaveEntryEdit = async (entryId: string) => {
    if (!apiToken || !activeSession || !canManage) return;
    setError(null);
    playMechanicalClick('on');
    try {
      const res = await fetch(
        `/api/attendance/sessions/${encodeURIComponent(activeSession.id)}/entries/${encodeURIComponent(
          entryId,
        )}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            fullName: editName.trim(),
            registrationNumber: editReg.trim(),
            status: editStatus,
          }),
        },
      );
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Could not update attendance entry.');
      }
      replaceSessionInState(data.session);
      setEditingEntryId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Entry update failed.');
    }
  };

  const handleVerifyEntry = async (entry: AttendanceEntryRecord) => {
    if (!apiToken || !activeSession || !canManage) return;
    setError(null);
    playMechanicalClick('on');
    try {
      const res = await fetch(
        `/api/attendance/sessions/${encodeURIComponent(activeSession.id)}/entries/${encodeURIComponent(
          entry.id,
        )}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({ status: 'teacher_verified' }),
        },
      );
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Could not verify entry.');
      }
      replaceSessionInState(data.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!apiToken || !activeSession || !canManage) return;
    setError(null);
    playMechanicalClick('off');
    try {
      const res = await fetch(
        `/api/attendance/sessions/${encodeURIComponent(activeSession.id)}/entries/${encodeURIComponent(
          entryId,
        )}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${apiToken}` },
        },
      );
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Could not remove entry.');
      }
      replaceSessionInState(data.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Removal failed.');
    }
  };

  const handleExport = async (format: 'pdf' | 'excel') => {
    if (!activeSession || !canDownload || !apiToken || exportingFormat) return;
    setError(null);
    setExportingFormat(format);
    playMechanicalClick('on');
    try {
      const res = await fetch(
        `/api/attendance/sessions/${encodeURIComponent(activeSession.id)}/export-log`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({ format }),
        },
      );
      const data = (await res.json()) as { session?: AttendanceSessionRecord; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Export authorization failed.');
      }
      replaceSessionInState(data.session);
      if (format === 'pdf') {
        exportAttendancePdf(data.session);
      } else {
        await exportAttendanceExcel(data.session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  if (!canView) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
        <Lock className="w-8 h-8 text-[var(--text-muted)]" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Register Restricted to Professor &amp; Authorized TAs
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          Ask the professor to grant attendance view permissions in the People roster if you are a
          Teaching Assistant.
        </p>
      </div>
    );
  }

  const normalizedQuery = searchTerm.trim().toLowerCase();
  const filteredSubmissions = activeSession
    ? activeSession.submissions.filter(
        (s) =>
          !normalizedQuery ||
          s.fullName.toLowerCase().includes(normalizedQuery) ||
          s.registrationNumber.toLowerCase().includes(normalizedQuery),
      )
    : [];

  return (
    <div className="flex-1 overflow-y-auto lecture-scroll p-3.5 space-y-3.5">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            Attendance Register
          </h3>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Room <span className="font-mono uppercase">{roomCode}</span> · {sessions.length}{' '}
            {sessions.length === 1 ? 'session' : 'sessions'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadSessions()}
            aria-label="Refresh attendance registers"
            className="min-w-[34px] min-h-[34px] rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setShowCreateForm((v) => !v);
              }}
              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Register</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-3 py-2 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/45 text-xs text-[var(--danger-text)] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[var(--danger-text)] hover:opacity-80 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create New Attendance Session Form */}
      {canManage && showCreateForm && (
        <form
          onSubmit={handleCreateSession}
          className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--accent)]/45 p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Create Attendance Session
            </span>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <input
            type="text"
            required
            value={createTitle}
            onChange={(e) => setCreateTitle(e.target.value)}
            placeholder="Lecture title"
            maxLength={120}
            className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
          />

          <input
            type="text"
            required
            value={createClassroom}
            onChange={(e) => setCreateClassroom(e.target.value)}
            placeholder="Classroom / Hall name"
            maxLength={90}
            className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
          />

          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Optional closing time
            </label>
            <input
              type="datetime-local"
              value={createClosing}
              onChange={(e) => setCreateClosing(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11px] text-[var(--text-secondary)]">
                Optional Class Roster (one per line: RegNo, Name)
              </label>
              <label className="text-[11px] font-semibold text-[var(--accent-text)] cursor-pointer hover:underline">
                Upload CSV/TXT
                <input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={handleRosterFileUpload}
                  className="hidden"
                />
              </label>
            </div>
            <textarea
              rows={2}
              value={rosterText}
              onChange={(e) => setRosterText(e.target.value)}
              placeholder="00412/CS, Ada Lovelace&#10;00413/CS, Alan Turing"
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs font-mono text-[var(--text-primary)]"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full min-h-[38px] rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
          >
            {creating ? 'Creating Register…' : 'Open Attendance Register'}
          </button>
        </form>
      )}

      {/* Session Switcher */}
      {sessions.length > 0 && (
        <div className="space-y-1.5">
          <label
            htmlFor="att-session-select"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Active Register Session
          </label>
          <select
            id="att-session-select"
            value={activeSession?.id ?? ''}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} · {s.submissions.length} present ({s.status})
              </option>
            ))}
          </select>
        </div>
      )}

      {!loading && !activeSession && !showCreateForm && (
        <div className="rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] p-6 text-center space-y-2.5">
          <ClipboardCheck className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No attendance registers yet
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Create a session register to share a check-in link with students and export official
            PDF or Excel sheets.
          </p>
        </div>
      )}

      {activeSession && (
        <div className="space-y-3">
          {/* Active Session Card: Status, Share Link & Export */}
          <div className="rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {activeSession.title}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {activeSession.submissions.length} recorded ·{' '}
                  {new Date(activeSession.createdAt).toLocaleDateString()}
                  {activeSession.roster.length > 0 &&
                    ` · Roster ${activeSession.roster.length}`}
                </div>
              </div>

              {canManage ? (
                <button
                  type="button"
                  onClick={() => void handleToggleStatus(activeSession)}
                  className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                    activeSession.status === 'open'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/45'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)] border-[var(--danger)]/45'
                  }`}
                >
                  {activeSession.status === 'open' ? (
                    <>
                      <Unlock className="w-3 h-3" />
                      <span>Open</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" />
                      <span>Closed</span>
                    </>
                  )}
                </button>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                  {activeSession.status}
                </span>
              )}
            </div>

            {/* Shareable Attendance Link */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={`${window.location.origin}/?attendance=${activeSession.id}&room=${roomCode}`}
                aria-label="Shareable student attendance link"
                className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)]"
              />
              <button
                type="button"
                onClick={() => void handleCopyShareLink(activeSession)}
                className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedId === activeSession.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>

            {/* Export PDF & Excel Actions */}
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                disabled={!canDownload || exportingFormat !== null}
                onClick={() => void handleExport('pdf')}
                title={
                  canDownload
                    ? 'Download Official PDF Register'
                    : 'Report download permission disabled for your role'
                }
                className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] disabled:opacity-45 text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{exportingFormat === 'pdf' ? 'Building PDF…' : 'Export PDF'}</span>
              </button>

              <button
                type="button"
                disabled={!canDownload || exportingFormat !== null}
                onClick={() => void handleExport('excel')}
                title={
                  canDownload
                    ? 'Download Official Excel (.xlsx) Register'
                    : 'Report download permission disabled for your role'
                }
                className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] disabled:opacity-45 text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{exportingFormat === 'excel' ? 'Building XLSX…' : 'Export Excel'}</span>
              </button>
            </div>
          </div>

          {/* Search & Manual Add Bar */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name or reg no..."
                className="w-full min-h-[36px] pl-8 pr-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
              />
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setShowManualAdd((v) => !v);
                }}
                className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Add</span>
              </button>
            )}
          </div>

          {/* Manual Scholar Add Form */}
          {canManage && showManualAdd && (
            <form
              onSubmit={handleManualAdd}
              className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] p-3 space-y-2"
            >
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Add Scholar Manually
              </div>
              <input
                type="text"
                required
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Full name"
                maxLength={80}
                className="w-full min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
              />
              <input
                type="text"
                required
                value={manualReg}
                onChange={(e) => setManualReg(e.target.value)}
                placeholder="Registration number (e.g., 00412/CS)"
                maxLength={48}
                className="w-full min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs font-mono text-[var(--text-primary)]"
              />
              <input
                type="email"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="Email (optional)"
                maxLength={120}
                className="w-full min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowManualAdd(false)}
                  className="min-h-[32px] px-3 rounded-lg text-xs text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={manualBusy}
                  className="min-h-[32px] px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
                >
                  {manualBusy ? 'Saving…' : 'Save Entry'}
                </button>
              </div>
            </form>
          )}

          {/* Recorded Scholars List */}
          <div className="space-y-1.5">
            {filteredSubmissions.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] text-center py-6">
                {activeSession.submissions.length === 0
                  ? 'No students have signed this register yet. Copy and share the link above.'
                  : 'No scholar records match your search.'}
              </p>
            ) : (
              filteredSubmissions.map((entry, idx) => {
                const isEditing = editingEntryId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] p-2.5 space-y-1.5"
                  >
                    {isEditing ? (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full min-h-[32px] px-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={editReg}
                            onChange={(e) => setEditReg(e.target.value)}
                            className="min-h-[32px] px-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs font-mono text-[var(--text-primary)]"
                          />
                          <select
                            value={editStatus}
                            onChange={(e) =>
                              setEditStatus(e.target.value as AttendanceEntryRecord['status'])
                            }
                            className="min-h-[32px] px-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                          >
                            <option value="student_submitted">Self-Submitted</option>
                            <option value="teacher_verified">Verified</option>
                            <option value="manually_added">Manual</option>
                          </select>
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingEntryId(null)}
                            className="min-h-[28px] px-2.5 rounded-lg text-[11px] text-[var(--text-secondary)] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEntryEdit(entry.id)}
                            className="min-h-[28px] px-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            <span className="font-mono text-[var(--text-muted)] mr-1.5">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {entry.fullName}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                            <span className="font-mono text-[var(--accent-text)] font-semibold">
                              {entry.registrationNumber}
                            </span>
                            <span>
                              {new Date(entry.submittedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span>
                              ·{' '}
                              {entry.status === 'teacher_verified'
                                ? 'Verified'
                                : entry.status === 'manually_added'
                                ? 'Manual'
                                : 'Submitted'}
                            </span>
                          </div>
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1 shrink-0">
                            {entry.status !== 'teacher_verified' && (
                              <button
                                type="button"
                                onClick={() => void handleVerifyEntry(entry)}
                                title="Mark as lecturer verified"
                                aria-label={`Verify ${entry.fullName}`}
                                className="min-w-[28px] min-h-[28px] rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--accent-text)] flex items-center justify-center cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEntryId(entry.id);
                                setEditName(entry.fullName);
                                setEditReg(entry.registrationNumber);
                                setEditStatus(entry.status);
                              }}
                              title="Edit entry"
                              aria-label={`Edit ${entry.fullName}`}
                              className="min-w-[28px] min-h-[28px] rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteEntry(entry.id)}
                              title="Remove entry"
                              aria-label={`Remove ${entry.fullName}`}
                              className="min-w-[28px] min-h-[28px] rounded-lg bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger-text)] hover:bg-[var(--danger)] hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Audit Trail Toggle & Log */}
          <div className="pt-1 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setShowAudit((v) => !v)}
              className="w-full min-h-[34px] px-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-between cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Audit Trail ({activeSession.auditTrail.length})</span>
              </span>
              <span>{showAudit ? 'Hide' : 'Show'}</span>
            </button>

            {showAudit && (
              <div className="mt-1.5 space-y-1 max-h-44 overflow-y-auto lecture-scroll">
                {activeSession.auditTrail
                  .slice()
                  .reverse()
                  .map((item) => (
                    <div
                      key={item.id}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
                    >
                      <div className="flex items-center justify-between gap-2 text-[var(--text-primary)] font-medium">
                        <span>{item.action}</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {new Date(item.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="truncate">
                        {item.actorName} ({item.actorRole}) · {item.details}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
