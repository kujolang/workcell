import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isIP } from 'node:net';
import { archiveDownloadLimit, credential, executionEnvironment, handle, packageBytes, redactOutput, shellQuote, writeBoundedStream } from './protocol.mjs';
import { boundLogs, parseWorkspaceStatus } from './providers.mjs';

const API_VERSION = 'boat-openapi/2026-12-27';
const LEDGER_VERSION = 'workcell-boat-ledger/v1alpha1';
const MAX_RESPONSE = 8 * 1024 * 1024;
const MAX_PAGES = 100;
const CREATE_RECOVERY_MS = 24 * 60 * 60 * 1000;
const WORKER_PATH = '/home/user/workcell-worker.py';

function resourceId(req) { return req.payload.handle.resource_ids[0].id; }
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
function sha(value) { return createHash('sha256').update(value).digest('hex'); }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function deadline(req, configured) { return Date.now() + Math.min(req.deadline_ms, configured); }
function remoteRoot(req) { return `/home/user/workcell-runs/${req.run_id}`; }
function safeAttempt(value) {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) throw Object.assign(new Error('attempt id is unsafe'), { code: 'PROTOCOL_VIOLATION' });
  return value;
}

export function validateBoatProfile(profile, fixture = false) {
  const endpoint = profile.endpoint || 'https://boat.dev/api/v1';
  let url;
  try { url = new URL(endpoint); } catch { throw Object.assign(new Error('boat endpoint is invalid'), { code: 'PROFILE_INVALID' }); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search || url.pathname.replace(/\/$/, '') !== '/api/v1') throw Object.assign(new Error('boat endpoint must be an HTTPS /api/v1 origin without credentials, query, or fragment'), { code: 'PROFILE_INVALID' });
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || isPrivateAddress(host)) throw Object.assign(new Error('boat endpoint cannot use a local, link-local, or private address'), { code: 'PROFILE_INVALID' });
  if (!fixture && host !== 'boat.dev') throw Object.assign(new Error('boat live endpoint override is not enabled in adapter 0.1.0'), { code: 'PROFILE_INVALID' });
  if (!fixture && !profile.state_dir) throw Object.assign(new Error('boat live profile requires state_dir'), { code: 'PROFILE_INVALID' });
  if (profile.state_dir && (!path.isAbsolute(profile.state_dir) || ['/','/tmp','/var/tmp'].includes(path.resolve(profile.state_dir)))) throw Object.assign(new Error('boat state_dir must be a specific absolute path'), { code: 'PROFILE_INVALID' });
  if (profile.state_dir && (path.resolve(profile.state_dir) === process.cwd() || path.resolve(profile.state_dir).startsWith(`${process.cwd()}${path.sep}`))) throw Object.assign(new Error('boat state_dir must stay outside the active source checkout'), { code: 'PROFILE_INVALID' });
  if ((profile.type || 'small') !== 'small') throw Object.assign(new Error('boat adapter 0.1.0 certifiable profile supports only small'), { code: 'PROFILE_INVALID' });
  const ttl = profile.ttl_seconds ?? 600;
  if (!Number.isSafeInteger(ttl) || ttl < 60 || ttl > 3600) throw Object.assign(new Error('boat ttl_seconds must be between 60 and 3600'), { code: 'PROFILE_INVALID' });
  if (profile.no_env !== undefined && profile.no_env !== true) throw Object.assign(new Error('boat disposable profile requires no_env true'), { code: 'PROFILE_INVALID' });
  if (profile.snapshots !== undefined && profile.snapshots !== false) throw Object.assign(new Error('boat disposable profile requires snapshots false'), { code: 'PROFILE_INVALID' });
  if (profile.monitoring !== undefined && profile.monitoring !== true) throw Object.assign(new Error('boat disposable profile requires monitoring true'), { code: 'PROFILE_INVALID' });
  if ((profile.org || 'personal') !== 'personal' && !/^[A-Za-z0-9._-]{1,128}$/.test(profile.org)) throw Object.assign(new Error('boat org is invalid'), { code: 'PROFILE_INVALID' });
  for (const key of ['provision_timeout_ms','poll_interval_ms','delete_timeout_ms']) if (profile[key] !== undefined && (!Number.isSafeInteger(profile[key]) || profile[key] < 100 || profile[key] > 300_000)) throw Object.assign(new Error(`boat ${key} is invalid`), { code: 'PROFILE_INVALID' });
  if (profile.worker_sha256 && !/^sha256:[0-9a-f]{64}$/.test(profile.worker_sha256)) throw Object.assign(new Error('boat worker_sha256 is invalid'), { code: 'PROFILE_INVALID' });
  return { endpoint: url.toString().replace(/\/$/, ''), type: profile.type || 'small', ttl, org: profile.org || 'personal' };
}
function isPrivateAddress(host) {
  if (isIP(host) === 4) { const parts = host.split('.').map(Number); return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 || (parts[0] === 169 && parts[1] === 254) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168); }
  if (isIP(host) === 6) return host === '::1' || host === '::' || host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb') || host.startsWith('fc') || host.startsWith('fd');
  return false;
}

async function ensureStateDir(profile) {
  const root = path.resolve(profile.state_dir);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const info = await lstat(root);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || (typeof process.getuid === 'function' && info.uid !== process.getuid())) throw Object.assign(new Error('boat state_dir must be operator-owned, non-symlink, and mode 0700'), { code: 'STATE_UNSAFE' });
  return root;
}
function ledgerPath(root, runId) { return path.join(root, `${runId}.json`); }
async function readLedger(profile, runId) {
  const root = await ensureStateDir(profile);
  const file = ledgerPath(root, runId);
  let info;
  try { info = await lstat(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0) throw Object.assign(new Error('boat ledger permissions are unsafe'), { code: 'STATE_UNSAFE' });
  let value;
  try { value = JSON.parse(await readFile(file, 'utf8')); } catch { throw Object.assign(new Error('boat ledger is corrupt'), { code: 'STATE_CORRUPT' }); }
  if (value.schema !== LEDGER_VERSION || value.run_id !== runId || typeof value.nonce !== 'string') throw Object.assign(new Error('boat ledger schema is invalid'), { code: 'STATE_CORRUPT' });
  return value;
}
async function writeLedger(profile, value) {
  const root = await ensureStateDir(profile);
  const target = ledgerPath(root, value.run_id);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${canonical(value)}\n`, { mode: 0o600, flag: 'wx' });
  const file = await open(temporary, 'r'); await file.sync(); await file.close();
  await rename(temporary, target);
  const dir = await open(root, 'r'); await dir.sync().catch(() => {}); await dir.close();
}
async function acquireLedgerLock(profile, runId) {
  const root = await ensureStateDir(profile); const lock = path.join(root, `${runId}.lock`); const until = Date.now() + 5_000;
  while (true) {
    try {
      const file = await open(lock, 'wx', 0o600); await file.writeFile(`${canonical({ pid: process.pid, started_at: new Date().toISOString() })}\n`); await file.sync();
      return async () => { await file.close().catch(() => {}); await unlink(lock).catch(() => {}); };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const info = await lstat(lock); const value = JSON.parse(await readFile(lock, 'utf8')); let alive = true;
        if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0 || !Number.isSafeInteger(value.pid) || value.pid <= 0) throw Object.assign(new Error('boat ledger lock is unsafe'), { code: 'STATE_UNSAFE' });
        try { process.kill(value.pid, 0); } catch (probe) { if (probe.code === 'ESRCH') alive = false; else throw probe; }
        if (!alive) { const stale = `${lock}.stale.${process.pid}.${Date.now()}`; try { await rename(lock, stale); await unlink(stale); } catch (cleanup) { if (cleanup.code !== 'ENOENT') throw cleanup; } continue; }
      } catch (lockError) { if (lockError.code !== 'ENOENT') throw lockError; continue; }
      if (Date.now() >= until) throw Object.assign(new Error('boat ledger lock is busy'), { code: 'STATE_BUSY', retryable: true });
      await sleep(50);
    }
  }
}

async function bodyBounded(response) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_RESPONSE) throw Object.assign(new Error('boat response exceeded byte limit'), { code: 'PROVIDER_RESPONSE_LIMIT' });
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks = []; let bytes = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; bytes += value.byteLength; if (bytes > MAX_RESPONSE) { await reader.cancel(); throw Object.assign(new Error('boat response exceeded byte limit'), { code: 'PROVIDER_RESPONSE_LIMIT' }); } chunks.push(Buffer.from(value)); }
  return Buffer.concat(chunks).toString('utf8');
}
export async function boatRequest(req, method, pathname, { query, body, headers = {}, timeoutMs = 90_000 } = {}) {
  const config = validateBoatProfile(req.profile, false);
  const url = new URL(`${config.endpoint}${pathname}`);
  if (query) for (const [key, values] of Object.entries(query)) for (const value of (Array.isArray(values) ? values : [values])) if (value !== undefined) url.searchParams.append(key, String(value));
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(url, { method, redirect: 'error', signal: controller.signal, headers: { accept: 'application/json', authorization: `Bearer ${credential(req, 'boat')}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-boat-org': config.org, ...headers }, body: body === undefined ? undefined : canonical(body) });
  } catch (error) { if (error.name === 'AbortError') throw Object.assign(new Error('boat request timed out'), { code: 'PROVIDER_TIMEOUT', retryable: true }); throw error; }
  finally { clearTimeout(timer); }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) throw Object.assign(new Error(`boat returned unexpected content type (${response.status})`), { code: 'PROVIDER_RESPONSE_INVALID' });
  const text = await bodyBounded(response); let data;
  try { data = JSON.parse(text); } catch { throw Object.assign(new Error('boat returned malformed JSON'), { code: 'PROVIDER_RESPONSE_INVALID' }); }
  if (!response.ok) {
    const error = Object.assign(new Error(`boat request failed: ${String(data?.error?.message || data?.message || response.status).slice(0, 512)}`), { code: `BOAT_${String(data?.error?.code || data?.code || response.status).toUpperCase()}`, retryable: Boolean(data?.error?.retryable || data?.retryable || response.status === 429 || response.status >= 500), status: response.status });
    throw error;
  }
  return data;
}

async function command(req, commandText, timeoutSeconds = 90, detached = false) {
  return boatRequest(req, 'POST', `/sandboxes/${encodeURIComponent(resourceId(req))}/commands`, { body: { command: commandText, cwd: '/home/user', timeoutSeconds: Math.max(1, Math.min(600, Math.ceil(timeoutSeconds))), detached } });
}
async function writeRemote(req, remote, content) { return boatRequest(req, 'PUT', `/sandboxes/${encodeURIComponent(resourceId(req))}/files`, { body: { path: remote, content: Buffer.from(content).toString('base64'), encoding: 'base64' } }); }
async function readRemote(req, remote) { const data = await boatRequest(req, 'GET', `/sandboxes/${encodeURIComponent(resourceId(req))}/files`, { query: { path: remote, encoding: 'base64' } }); return Buffer.from(data.content || '', 'base64'); }
async function waitReady(req, sandboxId, until) {
  while (Date.now() < until) { const data = await boatRequest(req, 'GET', `/sandboxes/${encodeURIComponent(sandboxId)}`, { timeoutMs: 30_000 }); const sandbox = data.sandbox; if (['ready','idle','running'].includes(sandbox?.state)) return sandbox; if (['error','cancelled','archived'].includes(sandbox?.state)) throw Object.assign(new Error(`boat sandbox became ${sandbox.state}`), { code: 'PROVISION_FAILED' }); await sleep(req.profile.poll_interval_ms || 1000); }
  throw Object.assign(new Error('boat sandbox readiness timed out'), { code: 'PROVISION_TIMEOUT' });
}

function workerRequest(req) {
  if ((req.payload.secret_channel || []).length > 0) throw Object.assign(new Error('Boat adapter 0.1.0 does not transport workload secrets'), { code: 'UNSUPPORTED' });
  const plan = req.payload.handle.provider_state.resolved_plan || {};
  const requirements = plan.requirements || {};
  const compute = requirements.compute || {};
  const filesystem = requirements.filesystem || {};
  const image = plan.workload?.image || {};
  return { schema: 'workcell-boat-worker/v1alpha1', run_id: req.run_id, nonce: req.payload.handle.ownership.nonce, attempt_id: safeAttempt(req.payload.attempt_id), image: { reference: image.reference || 'alpine:3.20', digest: image.digest || '' }, argv: req.payload.argv, workdir: req.payload.workdir, environment: executionEnvironment(req), secret_names: req.payload.secret_channel || [], controls: { cpus: compute.cpus || 1, memory: compute.memory || '256m', pids: compute.pids || 64, timeout_ms: req.payload.timeout_ms, max_output_bytes: req.payload.max_output_bytes, network: requirements.network?.mode || 'none', read_only_root: filesystem.read_only_root !== false, tmpfs: filesystem.tmpfs || ['/tmp'] } };
}

async function pollProcess(req, processId, timeoutMs) {
  const until = Date.now() + timeoutMs; let stdout = ''; let stderr = ''; let stdoutOffset = 0; let stderrOffset = 0;
  while (Date.now() < until) {
    const data = await boatRequest(req, 'GET', `/sandboxes/${encodeURIComponent(resourceId(req))}/commands/${processId}`, { query: { stdoutOffset, stderrOffset }, timeoutMs: 30_000 });
    stdout += data.stdout || ''; stderr += data.stderr || ''; stdoutOffset = data.stdoutNextOffset ?? Buffer.byteLength(stdout); stderrOffset = data.stderrNextOffset ?? Buffer.byteLength(stderr);
    if (!data.running) return { ...data, stdout, stderr };
    await sleep(req.profile.poll_interval_ms || 1000);
  }
  await boatRequest(req, 'DELETE', `/sandboxes/${encodeURIComponent(resourceId(req))}/commands/${processId}`).catch(() => {});
  throw Object.assign(new Error('boat detached command timed out'), { code: 'ADAPTER_TIMEOUT' });
}

async function listOwned(req, ownership) {
  let cursor; const matches = []; let complete = true;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let data;
    try { data = await boatRequest(req, 'GET', '/sandboxes', { query: { label: [`workcell.run_id=${req.run_id}`, `workcell.nonce=${ownership.nonce}`], limit: 100, cursor } }); }
    catch { complete = false; break; }
    for (const item of data.sandboxes || []) if (item.labels?.['workcell.run_id'] === req.run_id && item.labels?.['workcell.nonce'] === ownership.nonce) matches.push(item);
    cursor = data.pageInfo?.nextCursor; if (!cursor) break; if (page === MAX_PAGES - 1) complete = false;
  }
  if (new Set(matches.map((item) => item.id)).size !== matches.length) complete = false;
  return { matches, complete };
}

export const boat = {
  async provision(req) {
    const releaseLock = await acquireLedgerLock(req.profile, req.run_id);
    try {
    const config = validateBoatProfile(req.profile, false); const ownership = req.payload.ownership;
    const body = { type: config.type, ttlSeconds: config.ttl, labels: { 'workcell.run_id': req.run_id, 'workcell.nonce': ownership.nonce }, noEnv: true, snapshots: false, monitoring: true, failFast: false };
    const bodyText = canonical(body); const now = Date.now();
    let ledger = await readLedger(req.profile, req.run_id);
    if (ledger && (ledger.nonce !== ownership.nonce || ledger.idempotency_key !== req.payload.idempotency_key || ledger.request_sha256 !== sha(bodyText))) throw Object.assign(new Error('boat provision intent conflicts with durable ledger'), { code: 'OWNERSHIP_MISMATCH' });
    if (!ledger) { ledger = { schema: LEDGER_VERSION, run_id: req.run_id, nonce: ownership.nonce, profile_fingerprint: sha(canonical(req.profile)), org: config.org, operation: 'create', request_body: body, request_sha256: sha(bodyText), idempotency_key: req.payload.idempotency_key, created_at: new Date(now).toISOString(), recovery_deadline: new Date(now + CREATE_RECOVERY_MS).toISOString(), state: 'provision-intent' }; await writeLedger(req.profile, ledger); }
    if (ledger.sandbox_id) return provisionResult(req, ledger, { id: ledger.sandbox_id, state: ledger.sandbox_state || 'unknown', type: ledger.sandbox_type || config.type });
    if (Date.now() > Date.parse(ledger.recovery_deadline)) throw Object.assign(new Error('boat create recovery window expired'), { code: 'RECOVERY_EXPIRED' });
    let created;
    const until = deadline(req, req.profile.provision_timeout_ms || 90_000);
    while (Date.now() < until) { try { created = await boatRequest(req, 'POST', '/sandboxes', { body: ledger.request_body, headers: { 'idempotency-key': ledger.idempotency_key }, timeoutMs: 60_000 }); break; } catch (error) { if (error.code !== 'BOAT_IDEMPOTENCY_IN_PROGRESS') throw error; await sleep(req.profile.poll_interval_ms || 1000); } }
    if (!created?.sandbox?.id) throw Object.assign(new Error('boat create returned no sandbox id'), { code: 'PROVIDER_RESPONSE_INVALID' });
    const observed = await waitReady(req, created.sandbox.id, until);
    ledger = { ...ledger, state: 'provisioned', sandbox_id: observed.id, sandbox_state: observed.state, sandbox_type: observed.type || config.type, observed_environment_version: observed.environmentVersion ?? null }; await writeLedger(req.profile, ledger);
    return provisionResult(req, ledger, observed);
    } finally { await releaseLock(); }
  },
  async prepare(req) {
    const worker = await readFile(new URL('./boat-worker.py', import.meta.url));
    const expectedWorker = req.profile.worker_sha256 || `sha256:${sha(worker)}`;
    if (`sha256:${sha(worker)}` !== expectedWorker) throw Object.assign(new Error('configured Boat worker digest does not match installed worker'), { code: 'WORKER_INTEGRITY' });
    const info = await stat(req.payload.workspace_package.archive_path); if (info.size > 5 * 1024 * 1024) throw Object.assign(new Error('Boat workspace package exceeds the initial 5 MiB file-API transport bound'), { code: 'WORKSPACE_LIMIT' });
    const archivePath = `${remoteRoot(req)}/workspace.tar`; const preparePath = `${remoteRoot(req)}/control/prepare.json`;
    await writeRemote(req, WORKER_PATH, worker);
    const initialized = await command(req, `mkdir -p ${shellQuote(`${remoteRoot(req)}/control`)} ${shellQuote(`${remoteRoot(req)}/evidence`)} ${shellQuote(`${remoteRoot(req)}/artifacts`)}`, 30);
    if (initialized.exitCode !== 0) throw Object.assign(new Error('Boat run directory initialization failed'), { code: 'WORKSPACE_PREPARE' });
    await writeRemote(req, archivePath, await packageBytes(req.payload.workspace_package));
    await writeRemote(req, preparePath, Buffer.from(canonical({ schema: 'workcell-boat-worker-prepare/v1alpha1', run_id: req.run_id, archive: archivePath, sha256: req.payload.workspace_package.sha256, max_files: req.payload.workspace_package.files || 100_000, max_bytes: req.payload.workspace_package.expanded_bytes || 1_000_000_000, max_depth: 64 })));
    const script = `set -eu; test "$(sha256sum ${shellQuote(WORKER_PATH)} | awk '{print $1}')" = ${shellQuote(expectedWorker.slice(7))}; python3 ${WORKER_PATH} prepare ${shellQuote(preparePath)}; docker version --format '{{.Server.Version}}'`;
    const result = await command(req, script, 120); if (result.exitCode !== 0) throw Object.assign(new Error(`Boat prepare failed: ${String(result.stderr || result.stdout).slice(0, 512)}`), { code: 'WORKSPACE_PREPARE' });
    return { handle: req.payload.handle, workspace_root: '/workspace', observed_package_digest: req.payload.workspace_package.sha256, worker_sha256: expectedWorker, docker_version: String(result.stdout || '').trim() };
  },
  async execute(req) {
    const requestPath = `${remoteRoot(req)}/control/${safeAttempt(req.payload.attempt_id)}.json`; await writeRemote(req, requestPath, Buffer.from(canonical(workerRequest(req))));
    let started;
    try { started = await command(req, `python3 ${WORKER_PATH} execute ${shellQuote(requestPath)}`, Math.ceil(req.payload.timeout_ms / 1000) + 30, true); }
    catch (error) { if (error.code === 'BOAT_BOAT_DIRECT_FAILED') throw Object.assign(new Error('Boat command submission is ambiguous; inspect persisted worker status before retry'), { code: 'EXECUTION_AMBIGUOUS', retryable: false }); throw error; }
    if (!Number.isSafeInteger(started.processId)) throw Object.assign(new Error('Boat detached command returned no process id'), { code: 'PROVIDER_RESPONSE_INVALID' });
    const result = await pollProcess(req, started.processId, req.payload.timeout_ms + 30_000);
    const statusBytes = await readRemote(req, `${remoteRoot(req)}/evidence/${safeAttempt(req.payload.attempt_id)}.json`); let status;
    try { status = JSON.parse(statusBytes.toString('utf8')); } catch { throw Object.assign(new Error('Boat worker terminal record is missing or malformed'), { code: 'EXECUTION_AMBIGUOUS' }); }
    const stdout = redactOutput(req, status.stdout || '', 'boat'); const stderr = redactOutput(req, status.stderr || result.stderr || '', 'boat'); const bounded = boundLogs(stdout, stderr, req.payload.max_output_bytes);
    return { events: [bounded.stdout ? { stream: 'stdout', bytes: bounded.stdout } : null, bounded.stderr ? { stream: 'stderr', bytes: bounded.stderr } : null].filter(Boolean), data: { handle: { ...req.payload.handle, provider_state: { ...req.payload.handle.provider_state, process_id: started.processId, attempt_id: req.payload.attempt_id } }, command_id: `boat:${started.processId}:${req.payload.attempt_id}`, terminal: status.terminal, logs: { stdout_bytes: Buffer.byteLength(bounded.stdout), stderr_bytes: Buffer.byteLength(bounded.stderr), truncated: Boolean(status.logs?.truncated || bounded.truncated), complete: !status.logs?.truncated && !bounded.truncated, ordering: 'per-stream' } } };
  },
  async cancel(req) { const match = /^boat:(\d+):([A-Za-z0-9._-]+)$/.exec(req.payload.command_id); if (!match) throw Object.assign(new Error('Boat command id is invalid'), { code: 'PROTOCOL_VIOLATION' }); await boatRequest(req, 'DELETE', `/sandboxes/${encodeURIComponent(resourceId(req))}/commands/${match[1]}`); return { cancel_result: 'requested', terminal_certainty: 'unknown' }; },
  async collect(req) { const bytes = await readRemote(req, `${remoteRoot(req)}/evidence/${safeAttempt(req.payload.attempt_id)}.json`); let status; try { status = JSON.parse(bytes.toString('utf8')); } catch { throw Object.assign(new Error('Boat worker evidence is malformed'), { code: 'WORKSPACE_COLLECT' }); } return { terminal: status.terminal, logs: status.logs, workspace_delta: { files: parseWorkspaceStatus(Buffer.from(status.workspace_status_base64 || '', 'base64').toString('utf8')), complete: status.workspace_delta_complete === true }, metrics: { worker: status.observations || {} }, attempt_inventory: status.container_id ? [{ kind: 'container', id: status.container_id }] : [] }; },
  async export(req) {
    if ((req.payload.declarations || []).length === 0) return { archive: null, manifest: { declared: [], files: [] }, failures: [], cleanup_resources: [] };
    const requestPath = `${remoteRoot(req)}/control/export.json`; const request = { schema: 'workcell-boat-worker-export/v1alpha1', run_id: req.run_id, declarations: req.payload.declarations, max_bytes: Math.min(req.payload.limits.max_bytes || 5 * 1024 * 1024, 5 * 1024 * 1024) }; await writeRemote(req, requestPath, Buffer.from(canonical(request)));
    const result = await command(req, `python3 ${WORKER_PATH} export ${shellQuote(requestPath)}`, 120); if (result.exitCode !== 0) throw Object.assign(new Error('Boat worker artifact export failed'), { code: 'ARTIFACT_EXPORT' });
    const remote = `${remoteRoot(req)}/artifacts/export.tar`; const data = await readRemote(req, remote); const limit = archiveDownloadLimit(req.payload.limits); if (data.length > limit) throw Object.assign(new Error('Boat artifact archive exceeded transport bound'), { code: 'ARTIFACT_LIMIT' });
    const local = path.join(req.payload.destination, 'artifacts.tar'); const archive = await writeBoundedStream(local, [data], limit); return { archive: { ...archive, sha256: sha(data) }, manifest: { declared: req.payload.declarations, files: [] }, failures: [], cleanup_resources: [{ kind: 'remote-file', id: remote }] };
  },
  async inventory(req) {
    const ledger = await readLedger(req.profile, req.run_id); if (!ledger || ledger.nonce !== req.payload.ownership.nonce) return { resources: [], complete: ledger === null };
    if (Date.now() > Date.parse(ledger.recovery_deadline) && !ledger.sandbox_id) return { resources: [], complete: false };
    const listed = await listOwned(req, req.payload.ownership); const matches = listed.matches; let complete = listed.complete;
    const ids = new Set(matches.map((item) => item.id)); if (ledger.sandbox_id && ids.size && !ids.has(ledger.sandbox_id)) complete = false;
    const resources = matches.map((item) => ({ kind: 'sandbox', id: item.id, state: item.state || 'unknown', ownership: req.payload.ownership })); if (ledger.deletion_operation_id && ledger.deletion_status !== 'completed') resources.push({ kind: 'deletion-operation', id: ledger.deletion_operation_id, state: ledger.deletion_status || 'pending', ownership: req.payload.ownership });
    return { resources, complete };
  },
  async destroy(req) {
    const releaseLock = await acquireLedgerLock(req.profile, req.run_id);
    try {
    let ledger = await readLedger(req.profile, req.run_id); if (!ledger || ledger.nonce !== req.payload.expected_ownership.nonce) throw Object.assign(new Error('Boat destroy ledger ownership does not match handle'), { code: 'OWNERSHIP_MISMATCH' });
    if (!ledger.sandbox_id) {
      const listed = await listOwned(req, req.payload.expected_ownership);
      if (!listed.complete || listed.matches.length !== 1 || listed.matches[0].id !== resourceId(req)) throw Object.assign(new Error('Boat intent-only cleanup could not prove one exact owned sandbox'), { code: 'OWNERSHIP_MISMATCH' });
      ledger = { ...ledger, sandbox_id: resourceId(req), sandbox_state: listed.matches[0].state, state: 'recovered-for-delete' }; await writeLedger(req.profile, ledger);
    }
    if (ledger.sandbox_id !== resourceId(req)) throw Object.assign(new Error('Boat destroy target does not match durable ledger'), { code: 'OWNERSHIP_MISMATCH' });
    ledger = { ...ledger, state: 'delete-intent' }; await writeLedger(req.profile, ledger);
    const deleted = await boatRequest(req, 'DELETE', `/sandboxes/${encodeURIComponent(ledger.sandbox_id)}`, { headers: { 'x-ascii-confirm-delete': ledger.sandbox_id }, timeoutMs: 60_000 });
    const operation = deleted.operation; if (!operation?.id || operation.targetId !== ledger.sandbox_id) throw Object.assign(new Error('Boat deletion response mismatched target'), { code: 'PROVIDER_RESPONSE_INVALID' });
    ledger = { ...ledger, deletion_operation_id: operation.id, deletion_status: operation.status, state: 'deleting' }; await writeLedger(req.profile, ledger);
    const until = deadline(req, req.profile.delete_timeout_ms || 90_000); let observed = operation;
    while (observed.status !== 'completed' && Date.now() < until) { await sleep(req.profile.poll_interval_ms || 1000); const result = await boatRequest(req, 'GET', `/deletion-operations/${encodeURIComponent(operation.id)}`, { timeoutMs: 30_000 }); observed = result.operation; ledger = { ...ledger, deletion_status: observed.status, deletion_stage: observed.stage || null }; await writeLedger(req.profile, ledger); }
    if (observed.status !== 'completed') return { items: [{ kind: 'sandbox', id: ledger.sandbox_id, status: 'pending' }], remaining: [{ kind: 'deletion-operation', id: operation.id, status: observed.status }] };
    ledger = { ...ledger, state: 'deleted', deletion_status: 'completed' }; await writeLedger(req.profile, ledger); return { items: [{ kind: 'sandbox', id: ledger.sandbox_id, status: 'removed' }, { kind: 'deletion-operation', id: operation.id, status: 'completed' }], remaining: [] };
    } finally { await releaseLock(); }
  }
};

function provisionResult(req, ledger, sandbox) { const h = handle('boat', req, sandbox.id, { sandbox_type: sandbox.type, sandbox_state: sandbox.state, org: ledger.org, resolved_plan: req.payload.resolved_plan, recovery_deadline: ledger.recovery_deadline }); return { handle: h, resource_inventory: [{ kind: 'sandbox', id: sandbox.id, state: sandbox.state, ownership: h.ownership }], actual_resolution: { sandbox_type: sandbox.type, outer_network: 'open-or-account-policy-unobserved', snapshots: false, no_env: true, monitoring: true } }; }

export const boatInternals = { canonical, sha, validateBoatProfile, API_VERSION, LEDGER_VERSION };
