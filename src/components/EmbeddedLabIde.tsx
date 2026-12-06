import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  FileCode2,
  FolderOpen,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { HandsOnCommand, StudyDocument } from '../types';
import { safeFetchJson } from '../lib/api';
import {
  SHELL_META,
  STARTER_SNIPPETS,
  createInitialVirtualFiles,
  normalizeCommandShell,
  runPythonInBrowser,
  runVirtualShellScript,
} from '../lib/labSandbox';
import type {
  CommandFlagNote,
  IdeExecutionResult,
  IdeShell,
  VirtualFileMap,
} from '../lib/labSandbox';

interface EmbeddedLabIdeProps {
  document: StudyDocument;
  isOnline: boolean;
  initialCommand?: HandsOnCommand | null;
  onMarkCommandPracticed?: (cmdId: string) => void;
  onJumpToRef?: (refLabel: string) => void;
}

interface ConsoleEntry {
  id: string;
  timestamp: string;
  shell: IdeShell;
  cwd: string;
  code: string;
  result: IdeExecutionResult;
}

const SHELL_ORDER: IdeShell[] = ['python', 'bash', 'powershell', 'cmd'];

function formatPromptLabel(shell: IdeShell, cwd: string): string {
  if (shell === 'python') return 'python3 >>>';
  if (shell === 'bash') return `analyst@lab:${cwd}$`;
  if (shell === 'powershell') return `PS ${cwd}>`;
  return `${cwd}>`;
}

function formatEngineLabel(engine: IdeExecutionResult['engine']): string {
  if (engine === 'pyodide-wasm') return 'Python 3 WASM';
  if (engine === 'ai-lab-sim') return 'Lab Simulator';
  return 'Virtual Lab Shell';
}

export const EmbeddedLabIde: React.FC<EmbeddedLabIdeProps> = ({
  document,
  isOnline,
  initialCommand,
  onMarkCommandPracticed,
  onJumpToRef,
}) => {
  const [shell, setShell] = useState<IdeShell>(() =>
    initialCommand ? normalizeCommandShell(initialCommand.shell, initialCommand.command) : 'bash'
  );
  const [code, setCode] = useState<string>(() =>
    initialCommand ? initialCommand.command : STARTER_SNIPPETS.bash[0].code
  );
  const [activeCommandId, setActiveCommandId] = useState<string | null>(
    initialCommand?.id ?? null
  );
  const [virtualFiles, setVirtualFiles] = useState<VirtualFileMap>(() =>
    createInitialVirtualFiles()
  );
  const [cwdByShell, setCwdByShell] = useState<Record<IdeShell, string>>({
    python: SHELL_META.python.defaultCwd,
    bash: SHELL_META.bash.defaultCwd,
    powershell: SHELL_META.powershell.defaultCwd,
    cmd: SHELL_META.cmd.defaultCwd,
  });
  const [history, setHistory] = useState<ConsoleEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'commands' | 'files'>('commands');
  const [selectedFilePath, setSelectedFilePath] = useState<string>('/opt/lab/nist-csf-controls.json');
  const [copiedEditor, setCopiedEditor] = useState(false);

  const consoleEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Sync when user clicks "Test in IDE" from Hands-On Commands
  useEffect(() => {
    if (!initialCommand) return;
    const detected = normalizeCommandShell(initialCommand.shell, initialCommand.command);
    setShell(detected);
    setCode(initialCommand.command);
    setActiveCommandId(initialCommand.id);
    setErrorBanner(null);
  }, [initialCommand]);

  // Reset active linked command when switching documents
  useEffect(() => {
    if (activeCommandId && !(document.commands || []).some((c) => c.id === activeCommandId)) {
      setActiveCommandId(null);
    }
  }, [document.id, document.commands, activeCommandId]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [history.length]);

  const activeLinkedCommand = useMemo(
    () => (document.commands || []).find((c) => c.id === activeCommandId) ?? null,
    [document.commands, activeCommandId]
  );

  const currentCwd = cwdByShell[shell];
  const lineCount = Math.max(6, code.split('\n').length);

  const sortedFilePaths = useMemo(() => {
    const allPaths = Object.keys(virtualFiles).sort();
    const isWin = shell === 'powershell' || shell === 'cmd';
    const primary = allPaths.filter((p) => (isWin ? p.includes(':\\') : p.startsWith('/')));
    const secondary = allPaths.filter((p) => (isWin ? !p.includes(':\\') : !p.startsWith('/')));
    return [...primary, ...secondary];
  }, [virtualFiles, shell]);

  const handleSelectShell = (nextShell: IdeShell) => {
    if (nextShell === shell) return;
    const prevStarters = STARTER_SNIPPETS[shell].map((s) => s.code.trim());
    const trimmed = code.trim();
    const shouldReplaceCode = !trimmed || prevStarters.includes(trimmed);

    setShell(nextShell);
    setErrorBanner(null);
    if (shouldReplaceCode) {
      setCode(STARTER_SNIPPETS[nextShell][0].code);
      setActiveCommandId(null);
    }
    const preferredFile =
      nextShell === 'powershell' || nextShell === 'cmd'
        ? 'C:\\Users\\Analyst\\Desktop\\incident-events.log'
        : '/opt/lab/nist-csf-controls.json';
    if (preferredFile in virtualFiles) {
      setSelectedFilePath(preferredFile);
    }
  };

  const loadCommandIntoEditor = (cmd: HandsOnCommand) => {
    const detected = normalizeCommandShell(cmd.shell, cmd.command);
    setShell(detected);
    setCode(cmd.command);
    setActiveCommandId(cmd.id);
    setErrorBanner(null);
    textareaRef.current?.focus();
  };

  const runAiSimulation = async (
    targetShell: IdeShell,
    targetCode: string,
    targetCwd: string
  ): Promise<IdeExecutionResult> => {
    const started = performance.now();
    setStatusMessage('Simulating command in isolated lab & explaining CLI flags...');
    const sim = await safeFetchJson<{
      stdout?: string;
      stderr?: string;
      exitCode?: number;
      flagBreakdown?: CommandFlagNote[];
      securityNotes?: string;
    }>(
      '/api/ide-simulate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shell: targetShell,
          code: targetCode,
          documentTitle: document.title,
          virtualCwd: targetCwd,
        }),
      },
      { timeoutMs: 45_000, retries: 1 }
    );

    return {
      stdout: sim.stdout ?? '',
      stderr: sim.stderr ?? '',
      exitCode: typeof sim.exitCode === 'number' ? sim.exitCode : 0,
      durationMs: Math.round(performance.now() - started),
      engine: 'ai-lab-sim',
      flagBreakdown: Array.isArray(sim.flagBreakdown) ? sim.flagBreakdown : [],
      securityNotes: sim.securityNotes || '',
    };
  };

  const appendEntry = (
    execShell: IdeShell,
    execCwd: string,
    execCode: string,
    result: IdeExecutionResult
  ) => {
    const entry: ConsoleEntry = {
      id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      shell: execShell,
      cwd: execCwd,
      code: execCode,
      result,
    };
    setHistory((prev) => [...prev.slice(-29), entry]);
  };

  const handleRun = async (forceSimulate = false) => {
    const trimmed = code.trim();
    if (!trimmed || running) return;
    setRunning(true);
    setErrorBanner(null);
    setStatusMessage(null);

    try {
      if (forceSimulate) {
        if (!isOnline) {
          setErrorBanner('Simulate & Explain requires a network connection. Click Run for offline execution.');
          return;
        }
        const simResult = await runAiSimulation(shell, trimmed, currentCwd);
        appendEntry(shell, currentCwd, trimmed, simResult);
        return;
      }

      if (shell === 'python') {
        try {
          const pyResult = await runPythonInBrowser(trimmed, virtualFiles, (msg) =>
            setStatusMessage(msg)
          );
          appendEntry('python', currentCwd, trimmed, pyResult);
        } catch (pyErr) {
          const pyMsg =
            pyErr instanceof Error ? pyErr.message : 'Python WebAssembly runtime failed to load.';
          if (isOnline) {
            setStatusMessage('Python WASM unavailable — falling back to safe lab simulator...');
            const simResult = await runAiSimulation('python', trimmed, currentCwd);
            appendEntry('python', currentCwd, trimmed, simResult);
          } else {
            setErrorBanner(pyMsg);
          }
        }
        return;
      }

      // Bash, PowerShell, or CMD via deterministic in-browser Virtual Lab Shell
      const localResult = await runVirtualShellScript(shell, trimmed, virtualFiles, currentCwd);
      if (localResult.updatedFiles) {
        setVirtualFiles(localResult.updatedFiles);
      }
      if (localResult.updatedCwd && localResult.updatedCwd !== currentCwd) {
        setCwdByShell((prev) => ({ ...prev, [shell]: localResult.updatedCwd! }));
      }

      // If an external security/OS binary (nmap, tshark, iptables, Get-ADUser, etc.) was invoked and we're online,
      // automatically run the safe non-executing lab simulator so the learner gets realistic output + flag breakdown.
      if (localResult.needsAiSimulation && isOnline) {
        const simResult = await runAiSimulation(shell, trimmed, currentCwd);
        appendEntry(shell, currentCwd, trimmed, simResult);
        return;
      }

      appendEntry(shell, currentCwd, trimmed, localResult);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Command execution failed.');
    } finally {
      setRunning(false);
      setStatusMessage(null);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleRun(false);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const updated = `${code.slice(0, start)}  ${code.slice(end)}`;
      setCode(updated);
      window.requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  const handleCopyEditor = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedEditor(true);
      window.setTimeout(() => setCopiedEditor(false), 1600);
    } catch {
      // clipboard blocked
    }
  };

  const handleResetLab = () => {
    setVirtualFiles(createInitialVirtualFiles());
    setCwdByShell({
      python: SHELL_META.python.defaultCwd,
      bash: SHELL_META.bash.defaultCwd,
      powershell: SHELL_META.powershell.defaultCwd,
      cmd: SHELL_META.cmd.defaultCwd,
    });
    setHistory([]);
    setErrorBanner(null);
  };

  const handleInsertPath = (filePath: string) => {
    const quoted = filePath.includes(' ') ? `"${filePath}"` : filePath;
    setCode((prev) => (prev.endsWith(' ') || prev.endsWith('\n') || !prev ? `${prev}${quoted}` : `${prev} ${quoted}`));
    textareaRef.current?.focus();
  };

  return (
    <div className="space-y-5">
      {/* Top Runtime Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
          {SHELL_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => handleSelectShell(s)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                shell === s
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {SHELL_META[s].label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={running || !code.trim()}
            onClick={() => handleRun(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            title="Run command (Ctrl+Enter or Cmd+Enter)"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run
          </button>
          <button
            type="button"
            disabled={running || !code.trim() || !isOnline}
            onClick={() => handleRun(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            title="Simulate external CLI tools and explain flags step-by-step"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Simulate & Explain
          </button>
          <button
            type="button"
            onClick={handleResetLab}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            title="Reset virtual lab filesystem and clear console"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Lab
          </button>
        </div>
      </div>

      {/* Active Linked Document Command Strip */}
      {activeLinkedCommand && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#131922] p-4 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                  Loaded Lab Command
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{activeLinkedCommand.shell}</span>
                {onJumpToRef && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onJumpToRef(activeLinkedCommand.sourceRef)}
                      className="font-mono text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {activeLinkedCommand.sourceRef} →
                    </button>
                  </>
                )}
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeLinkedCommand.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {activeLinkedCommand.context}
              </p>
            </div>
            {onMarkCommandPracticed && (
              <button
                type="button"
                onClick={() => onMarkCommandPracticed(activeLinkedCommand.id)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeLinkedCommand.practiced
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                }`}
              >
                {activeLinkedCommand.practiced ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Circle className="w-3.5 h-3.5" />
                )}
                {activeLinkedCommand.practiced ? 'Practiced' : 'Mark Practiced'}
              </button>
            )}
          </div>
          {activeLinkedCommand.expectedOutput && (
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              <strong className="font-semibold text-slate-800 dark:text-slate-100">
                Expected Output to Verify:
              </strong>{' '}
              {activeLinkedCommand.expectedOutput}
            </div>
          )}
        </div>
      )}

      {errorBanner && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Main: Editor + Output Console */}
        <div className="lg:col-span-8 space-y-4 min-w-0">
          {/* Code Editor Surface */}
          <div className="rounded-xl border border-slate-800 bg-[#0B0F14] overflow-hidden shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/90 text-xs font-mono text-slate-400">
              <div className="flex items-center gap-2 min-w-0">
                <Terminal className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="truncate text-slate-200">
                  {formatPromptLabel(shell, currentCwd)}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] text-slate-500 hidden sm:inline">
                  Ctrl+Enter to run
                </span>
                <button
                  type="button"
                  onClick={handleCopyEditor}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors"
                >
                  {copiedEditor ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex font-mono text-xs sm:text-[13px] leading-6">
              {/* Line Number Gutter */}
              <div
                aria-hidden="true"
                className="select-none py-3.5 pl-3 pr-2.5 text-right text-slate-600 border-r border-slate-800/70 bg-[#090D12] tabular-nums"
              >
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i + 1}>{i + 1}</div>
                ))}
              </div>
              <textarea
                ref={textareaRef}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={handleEditorKeyDown}
                spellCheck={false}
                rows={Math.min(18, Math.max(6, lineCount))}
                placeholder={SHELL_META[shell].placeholder}
                className="w-full resize-y bg-transparent py-3.5 px-3.5 text-slate-100 placeholder:text-slate-600 focus:outline-none overflow-x-auto whitespace-pre"
              />
            </div>

            {/* Starter Snippets Strip */}
            <div className="flex flex-wrap items-center gap-2 px-3.5 py-2 border-t border-slate-800/80 bg-[#090D12]">
              <span className="text-[11px] font-mono text-slate-500">Quick Lab:</span>
              {STARTER_SNIPPETS[shell].map((snip) => (
                <button
                  key={snip.label}
                  type="button"
                  onClick={() => {
                    setCode(snip.code);
                    setActiveCommandId(null);
                    setErrorBanner(null);
                  }}
                  className="rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-[11px] font-mono text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
                >
                  {snip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Output Console */}
          <div className="rounded-xl border border-slate-800 bg-[#090D12] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/90 text-xs">
              <div className="flex items-center gap-2 font-mono text-slate-300">
                <span>Console Output</span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400 tabular-nums">
                  {history.length} {history.length === 1 ? 'run' : 'runs'}
                </span>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>

            {statusMessage && (
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800/80 bg-blue-950/30 text-xs text-blue-200">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            <div className="max-h-[420px] overflow-y-auto p-4 space-y-4 font-mono text-xs">
              {history.length === 0 ? (
                <div className="py-8 text-center space-y-1.5 text-slate-500">
                  <p className="text-slate-400">
                    Press Run (Ctrl+Enter) to execute in the isolated browser sandbox.
                  </p>
                  <p className="text-[11px]">
                    Python 3 runs live via WebAssembly · Bash, PowerShell & CMD run against the pre-populated lab files.
                  </p>
                </div>
              ) : (
                history.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-slate-800/90 bg-[#0B0F14] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pb-2 border-b border-slate-800/70">
                      <span className="text-blue-400 truncate">
                        {formatPromptLabel(entry.shell, entry.cwd)}
                      </span>
                      <div className="flex items-center gap-2 tabular-nums shrink-0">
                        <span
                          className={
                            entry.result.exitCode === 0 ? 'text-emerald-400' : 'text-red-400'
                          }
                        >
                          exit {entry.result.exitCode}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span>{entry.result.durationMs} ms</span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-300">
                          {formatEngineLabel(entry.result.engine)}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span>{entry.timestamp}</span>
                      </div>
                    </div>

                    <pre className="overflow-x-auto text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                      <code>{entry.code}</code>
                    </pre>

                    {entry.result.stdout && (
                      <pre className="overflow-x-auto rounded bg-slate-950/70 p-3 text-emerald-300 whitespace-pre-wrap break-words leading-relaxed">
                        <code>{entry.result.stdout}</code>
                      </pre>
                    )}

                    {entry.result.stderr && (
                      <pre className="overflow-x-auto rounded bg-red-950/30 border border-red-900/40 p-3 text-red-300 whitespace-pre-wrap break-words leading-relaxed">
                        <code>{entry.result.stderr}</code>
                      </pre>
                    )}

                    {!entry.result.stdout && !entry.result.stderr && (
                      <p className="text-slate-500 italic">(completed with no output)</p>
                    )}

                    {entry.result.needsAiSimulation && !isOnline && (
                      <p className="text-[11px] text-amber-300 font-sans">
                        External CLI tool detected ({entry.result.missingTool || 'tool'}). Reconnect online and click Simulate & Explain to inspect simulated output and flag breakdown.
                      </p>
                    )}

                    {entry.result.flagBreakdown && entry.result.flagBreakdown.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-1.5 font-sans">
                        <div className="text-[11px] font-semibold text-slate-300">
                          Flag & Syntax Breakdown
                        </div>
                        <div className="space-y-1">
                          {entry.result.flagBreakdown.map((item, idx) => (
                            <div
                              key={`${entry.id}-flag-${idx}`}
                              className="flex flex-wrap items-baseline gap-2 text-xs"
                            >
                              <code className="font-mono text-blue-300 bg-slate-900 px-1.5 py-0.5 rounded">
                                {item.token}
                              </code>
                              <span className="text-slate-300">{item.meaning}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {entry.result.securityNotes && (
                      <div className="pt-2 border-t border-slate-800/80 font-sans text-xs text-slate-300 leading-relaxed">
                        <strong className="font-semibold text-slate-100">
                          Operational / Audit Note:
                        </strong>{' '}
                        {entry.result.securityNotes}
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={consoleEndRef} />
            </div>
          </div>
        </div>

        {/* Right Utility Drawer: Document Commands & Virtual Lab Files */}
        <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 text-xs font-medium">
            <button
              type="button"
              onClick={() => setDrawerTab('commands')}
              className={`flex items-center justify-center gap-1.5 py-2.5 border-b-2 transition-colors ${
                drawerTab === 'commands'
                  ? 'border-blue-600 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Doc Commands ({document.commands?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setDrawerTab('files')}
              className={`flex items-center justify-center gap-1.5 py-2.5 border-b-2 transition-colors ${
                drawerTab === 'files'
                  ? 'border-blue-600 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Lab Files ({sortedFilePaths.length})
            </button>
          </div>

          {drawerTab === 'commands' && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[560px] overflow-y-auto">
              {(document.commands || []).length > 0 ? (
                (document.commands || []).map((cmd) => {
                  const isActive = cmd.id === activeCommandId;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onClick={() => loadCommandIntoEditor(cmd)}
                      className={`w-full text-left p-3.5 space-y-1.5 transition-colors ${
                        isActive
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span>{cmd.shell}</span>
                        <span>{cmd.practiced ? 'Practiced' : cmd.sourceRef}</span>
                      </div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {cmd.title}
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                        {cmd.command}
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    No commands extracted for this document yet.
                  </p>
                  <p>
                    Use the Quick Lab snippets below the editor or extract commands in the Hands-On Commands tab.
                  </p>
                </div>
              )}
            </div>
          )}

          {drawerTab === 'files' && (
            <div className="p-3.5 space-y-3">
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {sortedFilePaths.map((filePath) => {
                  const selected = filePath === selectedFilePath;
                  return (
                    <button
                      key={filePath}
                      type="button"
                      onClick={() => setSelectedFilePath(filePath)}
                      className={`w-full text-left rounded-md px-2.5 py-1.5 font-mono text-[11px] truncate transition-colors ${
                        selected
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      {filePath}
                    </button>
                  );
                })}
              </div>

              {selectedFilePath && selectedFilePath in virtualFiles && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {selectedFilePath}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleInsertPath(selectedFilePath)}
                      className="rounded border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0"
                    >
                      Insert Path
                    </button>
                  </div>
                  <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all">
                    <code>{virtualFiles[selectedFilePath]}</code>
                  </pre>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
