export type IdeShell = 'python' | 'bash' | 'powershell' | 'cmd';

export interface VirtualFileMap {
  [path: string]: string;
}

export interface CommandFlagNote {
  token: string;
  meaning: string;
}

export interface IdeExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  engine: 'pyodide-wasm' | 'virtual-shell' | 'ai-lab-sim';
  needsAiSimulation?: boolean;
  missingTool?: string;
  updatedFiles?: VirtualFileMap;
  updatedCwd?: string;
  flagBreakdown?: CommandFlagNote[];
  securityNotes?: string;
}

export const SHELL_META: Record<
  IdeShell,
  {
    label: string;
    shortLabel: string;
    promptPrefix: string;
    defaultCwd: string;
    placeholder: string;
  }
> = {
  python: {
    label: 'Python 3',
    shortLabel: 'Python',
    promptPrefix: 'python3 >>>',
    defaultCwd: '/opt/lab',
    placeholder: '# Write Python 3 code (runs live in WebAssembly)...\nimport hashlib, json\n',
  },
  bash: {
    label: 'Bash (Linux)',
    shortLabel: 'Bash',
    promptPrefix: 'analyst@lab',
    defaultCwd: '/opt/lab',
    placeholder: '# Run Linux/Bash commands (pipes & lab files supported)...\ngrep "Failed password" /var/log/auth.log | wc -l',
  },
  powershell: {
    label: 'PowerShell',
    shortLabel: 'PowerShell',
    promptPrefix: 'PS',
    defaultCwd: 'C:\\Users\\Analyst\\Desktop',
    placeholder: '# Run PowerShell cmdlets...\nGet-Content incident-events.log | Select-String "4625"',
  },
  cmd: {
    label: 'Windows CMD',
    shortLabel: 'CMD',
    promptPrefix: '',
    defaultCwd: 'C:\\Users\\Analyst\\Desktop',
    placeholder: 'REM Run Windows CMD commands...\ndir\ncertutil -hashfile audit-checks.json SHA256',
  },
};

export const STARTER_SNIPPETS: Record<IdeShell, Array<{ label: string; code: string }>> = {
  python: [
    {
      label: 'Parse NIST Controls JSON',
      code: `import json

with open("/opt/lab/nist-csf-controls.json") as f:
    data = json.load(f)

print(f"Framework: {data['framework']} ({data['version']})")
for ctrl in data["controls"]:
    status = "PASS" if ctrl["verified"] else "GAP"
    print(f"  [{status}] {ctrl['id']} - {ctrl['title']}")`,
    },
    {
      label: 'SHA-256 Evidence Hash',
      code: `import hashlib

with open("/var/log/auth.log", "rb") as f:
    digest = hashlib.sha256(f.read()).hexdigest()

print("Artifact: /var/log/auth.log")
print("SHA-256 :", digest)`,
    },
    {
      label: 'Detect SSH Brute-Force IPs',
      code: `import re
from collections import Counter

with open("/var/log/auth.log") as f:
    text = f.read()

ips = re.findall(r"Failed password.*from (\\d+\\.\\d+\\.\\d+\\.\\d+)", text)
for ip, count in Counter(ips).most_common():
    print(f"{ip:16s} -> {count} failed logins")`,
    },
  ],
  bash: [
    {
      label: 'Triage SSH Brute Force',
      code: `grep "Failed password" /var/log/auth.log | sort | uniq -c`,
    },
    {
      label: 'Inspect NIST Controls with jq',
      code: `jq '.controls' /opt/lab/nist-csf-controls.json`,
    },
    {
      label: 'Hash Evidence & Check Sockets',
      code: `sha256sum /var/log/auth.log\nss -tulnp`,
    },
  ],
  powershell: [
    {
      label: 'Hunt Failed Logons (4625)',
      code: `Get-Content C:\\Users\\Analyst\\Desktop\\incident-events.log | Select-String "4625"`,
    },
    {
      label: 'Verify Evidence File Hash',
      code: `Get-FileHash C:\\Users\\Analyst\\Desktop\\audit-checks.json -Algorithm SHA256`,
    },
    {
      label: 'Check Listening Ports & Processes',
      code: `Get-NetTCPConnection\nGet-Process`,
    },
  ],
  cmd: [
    {
      label: 'Hash Audit Artifact (CertUtil)',
      code: `certutil -hashfile C:\\Users\\Analyst\\Desktop\\audit-checks.json SHA256`,
    },
    {
      label: 'Inspect Network & Active Sockets',
      code: `ipconfig /all\nnetstat -ano`,
    },
    {
      label: 'Search Windows Event Log',
      code: `findstr /i "4625 7045" C:\\Users\\Analyst\\Desktop\\incident-events.log`,
    },
  ],
};

export function createInitialVirtualFiles(): VirtualFileMap {
  return {
    '/etc/hosts': [
      '127.0.0.1       localhost',
      '10.10.20.10     dc01.corp.lab dc01',
      '10.10.20.14     siem01.corp.lab siem01',
      '10.10.20.22     web01.corp.lab web01',
    ].join('\n'),
    '/etc/passwd': [
      'root:x:0:0:root:/root:/bin/bash',
      'daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin',
      'www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin',
      'analyst:x:1000:1000:SOC Analyst:/home/analyst:/bin/bash',
      'svc-audit:x:1001:1001:Compliance Scanner:/opt/audit:/bin/sh',
    ].join('\n'),
    '/var/log/auth.log': [
      'Dec 06 00:12:01 web01 sshd[4102]: Failed password for invalid user admin from 198.51.100.44 port 51204 ssh2',
      'Dec 06 00:12:04 web01 sshd[4105]: Failed password for invalid user admin from 198.51.100.44 port 51218 ssh2',
      'Dec 06 00:12:07 web01 sshd[4109]: Failed password for root from 198.51.100.44 port 51233 ssh2',
      'Dec 06 00:12:10 web01 sshd[4114]: Failed password for root from 203.0.113.19 port 44812 ssh2',
      'Dec 06 00:14:22 web01 sshd[4188]: Accepted publickey for analyst from 10.10.20.5 port 59821 ssh2: ED25519 SHA256:9xK2mLabDemoKey',
      'Dec 06 00:15:09 web01 sudo: analyst : TTY=pts/0 ; PWD=/opt/lab ; USER=root ; COMMAND=/usr/bin/journalctl -u sshd',
    ].join('\n'),
    '/var/log/nginx/access.log': [
      '10.10.20.5 - - [06/Dec/2026:00:10:02 +0000] "GET /health HTTP/2.0" 200 18',
      '198.51.100.44 - - [06/Dec/2026:00:11:19 +0000] "GET /admin/login?id=1%27%20OR%201=1-- HTTP/1.1" 403 162',
      '198.51.100.44 - - [06/Dec/2026:00:11:21 +0000] "POST /api/v1/auth HTTP/1.1" 401 94',
      '10.10.20.14 - - [06/Dec/2026:00:13:45 +0000] "GET /metrics HTTP/2.0" 200 4120',
    ].join('\n'),
    '/opt/lab/nist-csf-controls.json': JSON.stringify(
      {
        framework: 'NIST CSF',
        version: '2.0',
        controls: [
          { id: 'GV.OC-01', function: 'Govern', title: 'Organizational mission informs cybersecurity risk', verified: true },
          { id: 'PR.AA-01', function: 'Protect', title: 'Identities and credentials managed for authorized users', verified: true },
          { id: 'DE.CM-01', function: 'Detect', title: 'Networks and network services monitored for adverse events', verified: false },
          { id: 'RS.MA-01', function: 'Respond', title: 'Incident response plan executed once declared', verified: true },
        ],
      },
      null,
      2
    ),
    '/opt/lab/tls-policy.conf': [
      'ssl_protocols TLSv1.3 TLSv1.2;',
      'ssl_prefer_server_ciphers off;',
      'ssl_ciphers ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384;',
      'ssl_session_tickets off;',
      'add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;',
    ].join('\n'),
    'C:\\Users\\Analyst\\Desktop\\incident-events.log': [
      '2026-12-06T00:08:11Z EventID=4624 Account=CORP\\analyst LogonType=10 SourceIP=10.10.20.5 Status=Success',
      '2026-12-06T00:09:42Z EventID=4625 Account=CORP\\Administrator LogonType=3 SourceIP=198.51.100.44 FailureReason=BadPassword',
      '2026-12-06T00:09:45Z EventID=4625 Account=CORP\\Administrator LogonType=3 SourceIP=198.51.100.44 FailureReason=BadPassword',
      '2026-12-06T00:10:03Z EventID=4688 Account=CORP\\svc-backup Process=powershell.exe CommandLine="powershell -nop -w hidden -enc JABj..."',
      '2026-12-06T00:10:18Z EventID=7045 ServiceName=UpdaterSvc ImagePath="C:\\ProgramData\\updater.exe" StartType=Auto',
    ].join('\n'),
    'C:\\Users\\Analyst\\Desktop\\audit-checks.json': JSON.stringify(
      {
        host: 'WIN-WS04.corp.lab',
        baseline: 'NIST SP 800-53 Rev. 5',
        checks: [
          { control: 'AC-2', check: 'Stale local admin accounts', status: 'PASS' },
          { control: 'AU-2', check: 'PowerShell ScriptBlock Logging (4104)', status: 'PASS' },
          { control: 'SC-8', check: 'SMB Signing Required', status: 'FAIL' },
        ],
      },
      null,
      2
    ),
    'C:\\Windows\\System32\\drivers\\etc\\hosts': [
      '127.0.0.1       localhost',
      '10.10.20.10     dc01.corp.lab',
      '10.10.20.14     siem01.corp.lab',
    ].join('\n'),
  };
}

export function normalizeCommandShell(rawShell: string, commandText = ''): IdeShell {
  const s = (rawShell || '').trim().toLowerCase();
  const cmd = (commandText || '').trim();

  if (s === 'python' || s === 'python3' || s === 'py' || /^python3?\b/i.test(cmd)) {
    return 'python';
  }
  if (
    s === 'powershell' ||
    s === 'pwsh' ||
    s === 'ps1' ||
    /^(?:Get|Set|New|Remove|Invoke|Test|Select|Measure|ConvertFrom|ConvertTo|Write)-[A-Z]/i.test(cmd) ||
    /^powershell\b/i.test(cmd)
  ) {
    return 'powershell';
  }
  if (
    s === 'cmd' ||
    s === 'bat' ||
    s === 'dos' ||
    /^(?:ipconfig|tasklist|systeminfo|certutil|wevtutil|findstr|netsh|wmic|icacls|reg\s|sc\s|dir\b)/i.test(cmd)
  ) {
    return 'cmd';
  }
  return 'bash';
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(64, '0');
}

function tokenizeCommand(line: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function splitPipes(line: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '|' && line[i + 1] !== '|') {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function resolveVirtualPath(inputPath: string, cwd: string, isWindows: boolean): string {
  const raw = (inputPath || '').trim().replace(/^["']|["']$/g, '');
  if (!raw || raw === '.') return cwd;

  if (isWindows) {
    const normalized = raw.replace(/\//g, '\\');
    if (/^[a-zA-Z]:\\/.test(normalized)) {
      return normalized.replace(/\\+$/, '') || 'C:\\';
    }
    const baseParts = cwd.replace(/\\+$/, '').split('\\');
    for (const part of normalized.split('\\')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (baseParts.length > 1) baseParts.pop();
      } else {
        baseParts.push(part);
      }
    }
    return baseParts.join('\\') || 'C:\\';
  }

  const startParts = raw.startsWith('/') ? [] : cwd.split('/').filter(Boolean);
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      startParts.pop();
    } else {
      startParts.push(part);
    }
  }
  return '/' + startParts.join('/');
}

function findFileCaseAware(
  files: VirtualFileMap,
  targetPath: string,
  isWindows: boolean
): { path: string; content: string } | null {
  if (targetPath in files) {
    return { path: targetPath, content: files[targetPath] };
  }
  if (isWindows) {
    const lower = targetPath.toLowerCase();
    for (const key of Object.keys(files)) {
      if (key.toLowerCase() === lower) {
        return { path: key, content: files[key] };
      }
    }
  }
  return null;
}

function listDirectoryEntries(files: VirtualFileMap, dirPath: string, isWindows: boolean): string[] {
  const sep = isWindows ? '\\' : '/';
  const normDir = isWindows
    ? dirPath.replace(/\\+$/, '').toLowerCase()
    : dirPath === '/'
      ? ''
      : dirPath.replace(/\/+$/, '');

  const entries = new Set<string>();
  for (const key of Object.keys(files)) {
    const cmpKey = isWindows ? key.toLowerCase() : key;
    const prefix = normDir ? `${normDir}${sep}` : sep;
    if (!cmpKey.startsWith(prefix)) continue;
    const remainder = key.slice(prefix.length);
    if (!remainder) continue;
    const firstSegment = remainder.split(sep)[0];
    const isSubDir = remainder.includes(sep);
    entries.add(isSubDir ? `${firstSegment}${sep}` : firstSegment);
  }
  return Array.from(entries).sort();
}

function evaluateJqQuery(jsonStr: string, query: string): string {
  const parsed = JSON.parse(jsonStr);
  const q = (query || '.').trim();
  if (q === '.' || q === '') {
    return JSON.stringify(parsed, null, 2);
  }
  const clean = q.replace(/^\./, '');
  const parts = clean.split('.').filter(Boolean);
  let cur: unknown = parsed;
  for (const part of parts) {
    if (cur === null || cur === undefined) {
      cur = null;
      break;
    }
    const arrMatch = part.match(/^([a-zA-Z0-9_-]*)\[(\d*)\]$/);
    if (arrMatch) {
      const prop = arrMatch[1];
      const idxStr = arrMatch[2];
      if (prop && typeof cur === 'object') {
        cur = (cur as Record<string, unknown>)[prop];
      }
      if (Array.isArray(cur)) {
        cur = idxStr !== '' ? cur[Number(idxStr)] : cur;
      }
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      cur = null;
    }
  }
  return typeof cur === 'string' ? cur : JSON.stringify(cur, null, 2);
}

/**
 * Runs Bash, PowerShell, or CMD scripts safely inside the browser's in-memory virtual lab.
 * Never executes OS processes on the server.
 */
export async function runVirtualShellScript(
  shell: Exclude<IdeShell, 'python'>,
  script: string,
  currentFiles: VirtualFileMap,
  currentCwd: string
): Promise<IdeExecutionResult> {
  const started = performance.now();
  const files: VirtualFileMap = { ...currentFiles };
  let cwd = currentCwd || SHELL_META[shell].defaultCwd;
  const isWindows = shell === 'powershell' || shell === 'cmd';

  const rawLines = script
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (l.startsWith('#')) return false;
      if (shell === 'cmd' && /^rem\b/i.test(l)) return false;
      return true;
    });

  if (rawLines.length === 0) {
    return {
      stdout: '',
      stderr: 'Enter a command to run.',
      exitCode: 1,
      durationMs: Math.round(performance.now() - started),
      engine: 'virtual-shell',
    };
  }

  const outChunks: string[] = [];
  const errChunks: string[] = [];
  let lastExit = 0;

  for (const line of rawLines) {
    // Handle basic output redirection `>` or `>>`
    let redirectMode: 'overwrite' | 'append' | null = null;
    let redirectTarget = '';
    let effectiveLine = line;
    const redirMatch = line.match(/^(.*?)\s+(>>|>)\s+([^\s]+)$/);
    if (redirMatch && !line.includes('|')) {
      effectiveLine = redirMatch[1].trim();
      redirectMode = redirMatch[2] === '>>' ? 'append' : 'overwrite';
      redirectTarget = redirMatch[3].trim();
    }

    const stages = splitPipes(effectiveLine);
    let pipeBuffer = '';

    for (let sIdx = 0; sIdx < stages.length; sIdx++) {
      const stage = stages[sIdx];
      const tokens = tokenizeCommand(stage);
      if (tokens.length === 0) continue;

      const rawCmd = tokens[0];
      const cmdLower = rawCmd.toLowerCase();
      const args = tokens.slice(1);
      let stageOut = '';
      let stageErr = '';
      let stageExit = 0;

      // Helper to read input either from pipe or file argument
      const readTargetOrPipe = (argList: string[]): { content: string; path?: string; error?: string } => {
        const fileArg = argList.find((a) => !a.startsWith('-'));
        if (fileArg) {
          const resolved = resolveVirtualPath(fileArg, cwd, isWindows);
          const found = findFileCaseAware(files, resolved, isWindows);
          if (!found) {
            return { content: '', error: `File not found in virtual lab: ${resolved}` };
          }
          return { content: found.content, path: found.path };
        }
        if (sIdx > 0) return { content: pipeBuffer };
        return { content: '', error: 'Missing file path argument.' };
      };

      // Shared built-ins & OS-specific commands
      if (cmdLower === 'clear' || cmdLower === 'cls' || cmdLower === 'clear-host') {
        stageOut = '[Terminal output cleared]';
      } else if (cmdLower === 'help') {
        stageOut =
          shell === 'bash'
            ? 'Virtual Linux Lab Built-ins: ls, cd, pwd, cat, head, tail, grep, wc, sort, uniq, echo, base64, sha256sum, jq, openssl, whoami, id, uname, ip, netstat, ss, ps, find, mkdir, touch, rm, help.\nExternal tools (nmap, tshark, iptables, auditctl, etc.) can be run via Simulate & Explain.'
            : shell === 'powershell'
              ? 'Virtual PowerShell Built-ins: Get-ChildItem (ls/dir), Get-Content (cat), Select-String, Get-FileHash, ConvertFrom-Json, Get-Process, Get-Service, Get-NetTCPConnection, Get-NetIPAddress, Get-LocalUser, Get-WinEvent, Test-NetConnection, Write-Output, Set-Location, Get-Location, $PSVersionTable.\nEnterprise cmdlets (Get-ADUser, etc.) can be run via Simulate & Explain.'
              : 'Virtual Windows CMD Built-ins: dir, cd, type, findstr, echo, whoami, hostname, ipconfig, netstat, tasklist, systeminfo, net user, arp, route, certutil -hashfile, ver, set, mkdir, del, help.\nAdditional tools can be run via Simulate & Explain.';
      } else if (cmdLower === 'pwd' || cmdLower === 'get-location' || cmdLower === 'gl') {
        stageOut = cwd;
      } else if (cmdLower === 'cd' || cmdLower === 'set-location' || cmdLower === 'sl') {
        if (args.length === 0) {
          stageOut = cwd;
        } else {
          cwd = resolveVirtualPath(args[0], cwd, isWindows);
        }
      } else if (cmdLower === 'ls' || cmdLower === 'll' || cmdLower === 'dir' || cmdLower === 'get-childitem' || cmdLower === 'gci') {
        const pathArg = args.find((a) => !a.startsWith('-') && !a.startsWith('/'));
        const targetDir = pathArg ? resolveVirtualPath(pathArg, cwd, isWindows) : cwd;
        const entries = listDirectoryEntries(files, targetDir, isWindows);
        if (entries.length === 0) {
          stageOut = `(no files under ${targetDir})`;
        } else if (shell === 'powershell') {
          stageOut = [
            `    Directory: ${targetDir}`,
            '',
            'Mode                 Length Name',
            '----                 ------ ----',
            ...entries.map((name) => {
              const full = resolveVirtualPath(name.replace(/\\$/, ''), targetDir, true);
              const f = findFileCaseAware(files, full, true);
              const mode = name.endsWith('\\') ? 'd-----' : '-a----';
              const len = f ? String(f.content.length).padStart(6) : '      ';
              return `${mode}               ${len} ${name}`;
            }),
          ].join('\n');
        } else if (shell === 'cmd') {
          stageOut = [
            ` Directory of ${targetDir}`,
            '',
            ...entries.map((name) => {
              const full = resolveVirtualPath(name.replace(/\\$/, ''), targetDir, true);
              const f = findFileCaseAware(files, full, true);
              return name.endsWith('\\')
                ? `12/06/2026  00:15 AM    <DIR>          ${name.replace(/\\$/, '')}`
                : `12/06/2026  00:15 AM        ${String(f?.content.length ?? 0).padStart(10)} ${name}`;
            }),
          ].join('\n');
        } else {
          stageOut = entries.join('\n');
        }
      } else if (cmdLower === 'cat' || cmdLower === 'type' || cmdLower === 'get-content' || cmdLower === 'gc') {
        const target = readTargetOrPipe(args);
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          stageOut = target.content;
        }
      } else if (cmdLower === 'head' || cmdLower === 'tail') {
        let count = 10;
        const nIdx = args.indexOf('-n');
        if (nIdx >= 0 && args[nIdx + 1]) count = Math.max(1, Number(args[nIdx + 1]) || 10);
        const filteredArgs = args.filter((_, i) => i !== nIdx && i !== nIdx + 1);
        const target = readTargetOrPipe(filteredArgs);
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          const allLines = target.content.split('\n');
          stageOut =
            cmdLower === 'head'
              ? allLines.slice(0, count).join('\n')
              : allLines.slice(-count).join('\n');
        }
      } else if (cmdLower === 'grep' || cmdLower === 'select-string' || cmdLower === 'sls' || cmdLower === 'findstr') {
        const flags = new Set(args.filter((a) => a.startsWith('-') || (cmdLower === 'findstr' && a.startsWith('/'))).map((f) => f.toLowerCase()));
        const nonFlags = args.filter((a) => !a.startsWith('-') && !(cmdLower === 'findstr' && a.startsWith('/')));
        const pattern = nonFlags[0] || '';
        const fileArgs = nonFlags.slice(1);
        if (!pattern) {
          stageErr = `${rawCmd}: missing search pattern.`;
          stageExit = 1;
        } else {
          const target = readTargetOrPipe(fileArgs);
          if (target.error) {
            stageErr = target.error;
            stageExit = 1;
          } else {
            const ignoreCase = flags.has('-i') || flags.has('/i') || cmdLower === 'select-string' || cmdLower === 'sls';
            const invert = flags.has('-v') || flags.has('/v');
            const countOnly = flags.has('-c');
            const showLineNum = flags.has('-n') || flags.has('/n');
            const terms = cmdLower === 'findstr' && pattern.includes(' ') ? pattern.split(/\s+/) : [pattern];
            const regex = new RegExp(
              terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
              ignoreCase ? 'i' : ''
            );
            const matched: string[] = [];
            target.content.split('\n').forEach((ln, idx) => {
              const hit = regex.test(ln);
              if (invert ? !hit : hit) {
                matched.push(showLineNum ? `${idx + 1}:${ln}` : ln);
              }
            });
            stageOut = countOnly ? String(matched.length) : matched.join('\n');
          }
        }
      } else if (cmdLower === 'wc') {
        const target = readTargetOrPipe(args);
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          const linesCount = target.content ? target.content.split('\n').filter((l) => l.length > 0).length : 0;
          const wordsCount = target.content.trim() ? target.content.trim().split(/\s+/).length : 0;
          const bytesCount = new TextEncoder().encode(target.content).length;
          if (args.includes('-l')) stageOut = String(linesCount);
          else if (args.includes('-w')) stageOut = String(wordsCount);
          else if (args.includes('-c')) stageOut = String(bytesCount);
          else stageOut = `  ${linesCount}  ${wordsCount}  ${bytesCount}${target.path ? ` ${target.path}` : ''}`;
        }
      } else if (cmdLower === 'sort') {
        const target = readTargetOrPipe(args);
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          let lines = target.content.split('\n').filter((l) => l.length > 0);
          lines.sort();
          if (args.includes('-r')) lines.reverse();
          if (args.includes('-u')) lines = Array.from(new Set(lines));
          stageOut = lines.join('\n');
        }
      } else if (cmdLower === 'uniq') {
        const target = readTargetOrPipe(args);
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          const lines = target.content.split('\n').filter((l) => l.length > 0);
          const countMode = args.includes('-c');
          const out: string[] = [];
          let i = 0;
          while (i < lines.length) {
            let run = 1;
            while (i + run < lines.length && lines[i + run] === lines[i]) run += 1;
            out.push(countMode ? `${String(run).padStart(7)} ${lines[i]}` : lines[i]);
            i += run;
          }
          stageOut = out.join('\n');
        }
      } else if (cmdLower === 'echo' || cmdLower === 'write-output' || cmdLower === 'printf') {
        stageOut = args.join(' ');
      } else if (cmdLower === 'base64') {
        const decode = args.includes('-d') || args.includes('--decode');
        const target = readTargetOrPipe(args);
        const input = target.error ? '' : target.content;
        try {
          stageOut = decode ? atob(input.trim()) : btoa(input);
        } catch {
          stageErr = 'base64: invalid base64 input.';
          stageExit = 1;
        }
      } else if (cmdLower === 'sha256sum' || cmdLower === 'get-filehash') {
        const target = readTargetOrPipe(args);
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          const hash = await sha256Hex(target.content);
          stageOut =
            cmdLower === 'get-filehash'
              ? [
                  'Algorithm       Hash                                                                   Path',
                  '---------       ----                                                                   ----',
                  `SHA256          ${hash.toUpperCase()}       ${target.path || '(stdin)'}`,
                ].join('\n')
              : `${hash}  ${target.path || '-'}`;
        }
      } else if (cmdLower === 'certutil' && args[0]?.toLowerCase() === '-hashfile') {
        const fileArg = args[1];
        if (!fileArg) {
          stageErr = 'certutil: missing file path.';
          stageExit = 1;
        } else {
          const target = readTargetOrPipe([fileArg]);
          if (target.error) {
            stageErr = target.error;
            stageExit = 1;
          } else {
            const hash = await sha256Hex(target.content);
            stageOut = [
              `SHA256 hash of ${target.path}:`,
              hash,
              'CertUtil: -hashfile command completed successfully.',
            ].join('\n');
          }
        }
      } else if (cmdLower === 'jq') {
        const query = args[0] || '.';
        const target = readTargetOrPipe(args.slice(1));
        if (target.error) {
          stageErr = target.error;
          stageExit = 1;
        } else {
          try {
            stageOut = evaluateJqQuery(target.content, query);
          } catch (e) {
            stageErr = `jq parse error: ${e instanceof Error ? e.message : 'invalid JSON'}`;
            stageExit = 1;
          }
        }
      } else if (cmdLower === 'convertfrom-json') {
        const target = readTargetOrPipe(args);
        try {
          const parsed = JSON.parse(target.content);
          stageOut = JSON.stringify(parsed, null, 2);
        } catch {
          stageErr = 'ConvertFrom-Json: invalid JSON input.';
          stageExit = 1;
        }
      } else if (cmdLower === 'openssl' && (args[0] === 'dgst' || args[0] === 'rand' || args[0] === 'version')) {
        if (args[0] === 'version') {
          stageOut = 'OpenSSL 3.0.13 (Lab Sandbox)';
        } else if (args[0] === 'rand') {
          const byteCount = Math.min(64, Math.max(8, Number(args[args.length - 1]) || 16));
          const buf = new Uint8Array(byteCount);
          crypto.getRandomValues(buf);
          stageOut = Array.from(buf)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        } else {
          const target = readTargetOrPipe(args.slice(1));
          if (target.error) {
            stageErr = target.error;
            stageExit = 1;
          } else {
            const hash = await sha256Hex(target.content);
            stageOut = `SHA2-256(${target.path || 'stdin'})= ${hash}`;
          }
        }
      } else if (cmdLower === 'whoami') {
        stageOut = isWindows ? 'corp\\analyst' : 'analyst';
      } else if (cmdLower === 'id') {
        stageOut = 'uid=1000(analyst) gid=1000(analyst) groups=1000(analyst),27(sudo),108(adm)';
      } else if (cmdLower === 'hostname') {
        stageOut = isWindows ? 'WIN-WS04' : 'web01.corp.lab';
      } else if (cmdLower === 'uname') {
        stageOut = args.includes('-a')
          ? 'Linux web01.corp.lab 6.1.0-28-amd64 #1 SMP PREEMPT_DYNAMIC x86_64 GNU/Linux'
          : 'Linux';
      } else if (cmdLower === 'ver') {
        stageOut = 'Microsoft Windows [Version 10.0.22631.4460] (Virtual Lab)';
      } else if (cmdLower === '$psversiontable') {
        stageOut = [
          'Name                           Value',
          '----                           -----',
          'PSVersion                      7.4.6',
          'PSEdition                      Core',
          'OS                             Windows 11 Enterprise (Virtual Lab)',
        ].join('\n');
      } else if (cmdLower === 'date' || cmdLower === 'get-date') {
        stageOut = new Date().toUTCString();
      } else if (cmdLower === 'env' || cmdLower === 'set') {
        stageOut = isWindows
          ? 'COMPUTERNAME=WIN-WS04\nUSERDOMAIN=CORP\nUSERNAME=analyst\nOS=Windows_NT'
          : 'USER=analyst\nHOSTNAME=web01.corp.lab\nSHELL=/bin/bash\nPWD=' + cwd;
      } else if (cmdLower === 'ip' || cmdLower === 'ifconfig' || cmdLower === 'ipconfig' || cmdLower === 'get-netipaddress') {
        stageOut = isWindows
          ? [
              'Ethernet adapter CorpNIC0:',
              '   Connection-specific DNS Suffix  . : corp.lab',
              '   IPv4 Address. . . . . . . . . . . : 10.10.20.5',
              '   Subnet Mask . . . . . . . . . . . : 255.255.255.0',
              '   Default Gateway . . . . . . . . . : 10.10.20.1',
              '   DNS Servers . . . . . . . . . . . : 10.10.20.10',
            ].join('\n')
          : [
              '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536',
              '    inet 127.0.0.1/8 scope host lo',
              '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500',
              '    inet 10.10.20.22/24 brd 10.10.20.255 scope global eth0',
            ].join('\n');
      } else if (cmdLower === 'ss' || cmdLower === 'netstat' || cmdLower === 'get-nettcpconnection') {
        stageOut = isWindows
          ? [
              'Active Connections',
              '  Proto  Local Address          Foreign Address        State           PID',
              '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       912',
              '  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       4',
              '  TCP    10.10.20.5:59821       10.10.20.22:22         ESTABLISHED     4120',
              '  TCP    10.10.20.5:49704       10.10.20.10:389        ESTABLISHED     688',
            ].join('\n')
          : [
              'Netid  State   Recv-Q  Send-Q   Local Address:Port   Peer Address:Port  Process',
              'tcp    LISTEN  0       128      0.0.0.0:22           0.0.0.0:*          users:(("sshd",pid=814))',
              'tcp    LISTEN  0       511      0.0.0.0:443          0.0.0.0:*          users:(("nginx",pid=1102))',
              'tcp    ESTAB   0       0        10.10.20.22:22       10.10.20.5:59821   users:(("sshd",pid=4188))',
            ].join('\n');
      } else if (cmdLower === 'ps' || cmdLower === 'tasklist' || cmdLower === 'get-process' || cmdLower === 'gps') {
        stageOut = isWindows
          ? [
              'Image Name                     PID Session Name       Mem Usage',
              '========================= ======== ================ ===========',
              'System                           4 Services               144 K',
              'lsass.exe                      688 Services            18,420 K',
              'svchost.exe                    912 Services            32,110 K',
              'powershell.exe                4120 Console             74,890 K',
              'updater.exe                   5216 Services            11,240 K',
            ].join('\n')
          : [
              'USER       PID %CPU %MEM COMMAND',
              'root         1  0.0  0.2 /sbin/init',
              'root       814  0.0  0.3 sshd: /usr/sbin/sshd -D',
              'www-data  1102  0.1  0.8 nginx: worker process',
              'analyst   4188  0.0  0.4 -bash',
            ].join('\n');
      } else if (cmdLower === 'get-service' || cmdLower === 'gsv') {
        stageOut = [
          'Status   Name               DisplayName',
          '------   ----               -----------',
          'Running  EventLog           Windows Event Log',
          'Running  WinDefend          Microsoft Defender Antivirus',
          'Running  UpdaterSvc         UpdaterSvc (Unverified binary C:\\ProgramData\\updater.exe)',
          'Stopped  RemoteRegistry     Remote Registry',
        ].join('\n');
      } else if (cmdLower === 'get-localuser' || (cmdLower === 'net' && args[0]?.toLowerCase() === 'user')) {
        stageOut = [
          'Name            Enabled  Description',
          '----            -------  -----------',
          'Administrator   False    Built-in account for administering the computer',
          'analyst         True     SOC & Audit Analyst workstation account',
          'svc-backup      True     Scheduled backup service account',
        ].join('\n');
      } else if (cmdLower === 'get-winevent' || cmdLower === 'get-eventlog') {
        stageOut = files['C:\\Users\\Analyst\\Desktop\\incident-events.log'] || '';
      } else if (cmdLower === 'systeminfo') {
        stageOut = [
          'Host Name:                 WIN-WS04',
          'OS Name:                   Microsoft Windows 11 Enterprise (Virtual Lab)',
          'OS Version:                10.0.22631 N/A Build 22631',
          'Domain:                    corp.lab',
          'Logon Server:              \\\\DC01',
        ].join('\n');
      } else if (cmdLower === 'arp') {
        stageOut = [
          'Interface: 10.10.20.5 --- 0x6',
          '  Internet Address      Physical Address      Type',
          '  10.10.20.1            00-50-56-c0-00-01     dynamic',
          '  10.10.20.10           00-50-56-8b-4a-10     dynamic',
          '  10.10.20.22           00-50-56-8b-4a-22     dynamic',
        ].join('\n');
      } else if (cmdLower === 'route') {
        stageOut = [
          'IPv4 Route Table (Virtual Lab)',
          'Network Destination        Netmask          Gateway       Interface  Metric',
          '          0.0.0.0          0.0.0.0       10.10.20.1      10.10.20.5      25',
          '       10.10.20.0    255.255.255.0         On-link       10.10.20.5     281',
        ].join('\n');
      } else if (cmdLower === 'touch') {
        const targetPath = args[0] ? resolveVirtualPath(args[0], cwd, isWindows) : '';
        if (!targetPath) {
          stageErr = 'touch: missing file operand.';
          stageExit = 1;
        } else if (!(targetPath in files)) {
          files[targetPath] = '';
        }
      } else if (cmdLower === 'rm' || cmdLower === 'del') {
        const targetArg = args.find((a) => !a.startsWith('-'));
        if (!targetArg) {
          stageErr = `${rawCmd}: missing file path.`;
          stageExit = 1;
        } else {
          const resolved = resolveVirtualPath(targetArg, cwd, isWindows);
          const found = findFileCaseAware(files, resolved, isWindows);
          if (!found) {
            stageErr = `${rawCmd}: cannot remove '${resolved}': No such file`;
            stageExit = 1;
          } else {
            delete files[found.path];
          }
        }
      } else if (cmdLower === 'find') {
        const base = args[0] && !args[0].startsWith('-') ? resolveVirtualPath(args[0], cwd, false) : cwd;
        const nameIdx = args.indexOf('-name');
        const pattern = nameIdx >= 0 ? args[nameIdx + 1] : '';
        const regex = pattern
          ? new RegExp('^' + pattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$', 'i')
          : null;
        const matches = Object.keys(files)
          .filter((p) => p.startsWith(base === '/' ? '/' : base))
          .filter((p) => {
            if (!regex) return true;
            const fname = p.split('/').pop() || p;
            return regex.test(fname);
          })
          .sort();
        stageOut = matches.join('\n');
      } else {
        // Command requires an external tool (e.g., nmap, tshark, auditctl, iptables, openssl s_client, Get-ADUser)
        return {
          stdout: outChunks.join('\n'),
          stderr: '',
          exitCode: 0,
          durationMs: Math.round(performance.now() - started),
          engine: 'virtual-shell',
          needsAiSimulation: true,
          missingTool: rawCmd,
          updatedFiles: files,
          updatedCwd: cwd,
        };
      }

      if (stageErr) {
        errChunks.push(stageErr);
        lastExit = stageExit || 1;
        pipeBuffer = '';
        break;
      }
      pipeBuffer = stageOut;
    }

    if (redirectMode && redirectTarget && lastExit === 0) {
      const dest = resolveVirtualPath(redirectTarget, cwd, isWindows);
      if (redirectMode === 'append' && files[dest]) {
        files[dest] = `${files[dest]}\n${pipeBuffer}`;
      } else {
        files[dest] = pipeBuffer;
      }
    } else if (pipeBuffer) {
      outChunks.push(pipeBuffer);
    }
  }

  return {
    stdout: outChunks.join('\n'),
    stderr: errChunks.join('\n'),
    exitCode: lastExit,
    durationMs: Math.round(performance.now() - started),
    engine: 'virtual-shell',
    updatedFiles: files,
    updatedCwd: cwd,
  };
}

// --- Real Browser WebAssembly Python 3 (Pyodide) Runner ---

interface PyodideInterface {
  FS: {
    mkdirTree: (dir: string) => void;
    writeFile: (path: string, data: string, opts?: { encoding: string }) => void;
    readFile: (path: string, opts?: { encoding: string }) => string;
  };
  runPythonAsync: (code: string) => Promise<unknown>;
  setStdout: (opts: { batched: (line: string) => void }) => void;
  setStderr: (opts: { batched: (line: string) => void }) => void;
}

declare global {
  interface Window {
    loadPyodide?: (opts: { indexURL: string }) => Promise<PyodideInterface>;
    __fdPyodideInstance?: PyodideInterface;
    __fdPyodidePromise?: Promise<PyodideInterface>;
  }
}

const PYODIDE_BASE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';

export async function ensurePyodideLoaded(onStatus?: (msg: string) => void): Promise<PyodideInterface> {
  if (typeof window === 'undefined') {
    throw new Error('Python WebAssembly runtime is only available in the browser.');
  }
  if (window.__fdPyodideInstance) {
    return window.__fdPyodideInstance;
  }
  if (window.__fdPyodidePromise) {
    return window.__fdPyodidePromise;
  }

  window.__fdPyodidePromise = (async () => {
    onStatus?.('Loading Python 3 WebAssembly sandbox (first run only)...');
    if (!window.loadPyodide) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${PYODIDE_BASE_URL}pyodide.js`;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () =>
          reject(new Error('Could not download Python WebAssembly runtime (offline or blocked).'));
        document.head.appendChild(script);
      });
    }
    if (!window.loadPyodide) {
      throw new Error('Python WebAssembly loader unavailable.');
    }
    const instance = await window.loadPyodide({ indexURL: PYODIDE_BASE_URL });
    window.__fdPyodideInstance = instance;
    return instance;
  })().catch((err) => {
    window.__fdPyodidePromise = undefined;
    throw err;
  });

  return window.__fdPyodidePromise;
}

export async function runPythonInBrowser(
  code: string,
  virtualFiles: VirtualFileMap,
  onStatus?: (msg: string) => void
): Promise<IdeExecutionResult> {
  const started = performance.now();
  const pyodide = await ensurePyodideLoaded(onStatus);

  // Sync Linux-style virtual lab files into Pyodide's in-memory filesystem
  for (const [filePath, content] of Object.entries(virtualFiles)) {
    if (!filePath.startsWith('/')) continue;
    const dir = filePath.slice(0, filePath.lastIndexOf('/')) || '/';
    try {
      pyodide.FS.mkdirTree(dir);
      pyodide.FS.writeFile(filePath, content, { encoding: 'utf8' });
    } catch {
      // ignore FS sync edge cases
    }
  }

  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];

  pyodide.setStdout({
    batched: (msg: string) => {
      stdoutLines.push(msg);
    },
  });
  pyodide.setStderr({
    batched: (msg: string) => {
      stderrLines.push(msg);
    },
  });

  try {
    const returnVal = await pyodide.runPythonAsync(code);
    if (
      stdoutLines.length === 0 &&
      returnVal !== undefined &&
      returnVal !== null &&
      typeof returnVal !== 'function'
    ) {
      stdoutLines.push(String(returnVal));
    }
    return {
      stdout: stdoutLines.join('\n'),
      stderr: stderrLines.join('\n'),
      exitCode: 0,
      durationMs: Math.round(performance.now() - started),
      engine: 'pyodide-wasm',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      stdout: stdoutLines.join('\n'),
      stderr: [...stderrLines, msg].filter(Boolean).join('\n'),
      exitCode: 1,
      durationMs: Math.round(performance.now() - started),
      engine: 'pyodide-wasm',
    };
  }
}
