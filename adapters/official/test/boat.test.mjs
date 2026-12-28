import assert from 'node:assert/strict';
import { chmod, mkdtemp, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { boat, boatInternals, boatRequest, validateBoatProfile } from '../runtime/boat.mjs';
import { resolve } from '../runtime/protocol.mjs';

function request(profile = {}) {
  return { profile: { credential_ref: 'env:BOAT_TEST_KEY', state_dir: path.join(os.tmpdir(), 'workcell-boat-test-state'), ...profile } };
}

test('Boat canonical JSON is stable and body-sensitive', () => {
  assert.equal(boatInternals.canonical({ z: 1, a: { y: 2, x: [3, 4] } }), '{"a":{"x":[3,4],"y":2},"z":1}');
  assert.equal(boatInternals.sha(boatInternals.canonical({ a: 1, z: 2 })), boatInternals.sha(boatInternals.canonical({ z: 2, a: 1 })));
  assert.notEqual(boatInternals.sha(boatInternals.canonical({ a: 1 })), boatInternals.sha(boatInternals.canonical({ a: 2 })));
});

test('Boat profile keeps the disposable lane strict', async () => {
  const state = await mkdtemp(path.join(os.tmpdir(), 'workcell-boat-profile-'));
  assert.equal(validateBoatProfile({ state_dir: state }).type, 'small');
  for (const profile of [
    { state_dir: state, endpoint: 'http://boat.dev/api/v1' },
    { state_dir: state, endpoint: 'https://localhost/api/v1' },
    { state_dir: state, endpoint: 'https://127.0.0.1/api/v1' },
    { state_dir: state, ttl_seconds: 0 },
    { state_dir: state, no_env: false },
    { state_dir: state, snapshots: true },
    { state_dir: state, monitoring: false },
    { state_dir: state, type: 'large' },
    { state_dir: '/' },
  ]) assert.throws(() => validateBoatProfile(profile), { code: 'PROFILE_INVALID' });
});

test('Boat resolution fails closed outside small-machine and worker bounds', async () => {
  const state = await mkdtemp(path.join(os.tmpdir(), 'workcell-boat-resolution-'));
  const req = { profile: { state_dir: state }, payload: { intent: {}, requirements: [
    { id: 'compute.cpu_limit', value: 3 },
    { id: 'compute.memory_limit', value: '5g' },
    { id: 'execution.timeout', value: 600_000 },
    { id: 'filesystem.writable_paths', value: ['/workspace', '/other'] },
    { id: 'image.digest', value: 'latest' },
  ] } };
  const capabilities = resolve('boat', req).capabilities;
  assert.ok(capabilities.every((item) => item.acceptance === 'rejected' && item.support === 'unknown'));
});

test('Boat transport rejects redirects, malformed JSON, wrong content type, and oversized bodies', async () => {
  const priorFetch = globalThis.fetch;
  const priorKey = process.env.BOAT_TEST_KEY;
  process.env.BOAT_TEST_KEY = 'boat_test_credential_value';
  try {
    for (const response of [
      new Response('', { status: 302, headers: { location: 'https://example.invalid/' } }),
      new Response('not-json', { status: 200, headers: { 'content-type': 'application/json' } }),
      new Response('{}', { status: 200, headers: { 'content-type': 'text/plain' } }),
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': String(9 * 1024 * 1024) } }),
    ]) {
      globalThis.fetch = async (_url, options) => {
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.authorization, 'Bearer boat_test_credential_value');
        assert.equal(options.headers['x-boat-org'], 'personal');
        return response;
      };
      await assert.rejects(boatRequest(request(), 'GET', '/sandboxes'), (error) => ['PROVIDER_RESPONSE_INVALID', 'PROVIDER_RESPONSE_LIMIT'].includes(error.code));
    }
  } finally {
    globalThis.fetch = priorFetch;
    if (priorKey === undefined) delete process.env.BOAT_TEST_KEY; else process.env.BOAT_TEST_KEY = priorKey;
  }
});

test('Boat transport preserves repeated label filters and canonical create bytes', async () => {
  const priorFetch = globalThis.fetch;
  const priorKey = process.env.BOAT_TEST_KEY;
  process.env.BOAT_TEST_KEY = 'boat_test_credential_value';
  try {
    let observed;
    globalThis.fetch = async (url, options) => { observed = { url: String(url), options }; return new Response('{"ok":true,"sandboxes":[]}', { status: 200, headers: { 'content-type': 'application/json' } }); };
    await boatRequest(request(), 'POST', '/sandboxes', { query: { label: ['workcell.run_id=wc-a', 'workcell.nonce=n'] }, body: { snapshots: false, type: 'small' }, headers: { 'idempotency-key': 'same-key' } });
    const url = new URL(observed.url);
    assert.deepEqual(url.searchParams.getAll('label'), ['workcell.run_id=wc-a', 'workcell.nonce=n']);
    assert.equal(observed.options.body, '{"snapshots":false,"type":"small"}');
    assert.equal(observed.options.headers['idempotency-key'], 'same-key');
  } finally {
    globalThis.fetch = priorFetch;
    if (priorKey === undefined) delete process.env.BOAT_TEST_KEY; else process.env.BOAT_TEST_KEY = priorKey;
  }
});

test('Boat intent-only recovery proves labels before exact deletion and safely replays DELETE', async () => {
  const priorFetch = globalThis.fetch;
  const priorKey = process.env.BOAT_TEST_KEY;
  process.env.BOAT_TEST_KEY = 'boat_test_credential_value';
  const state = await mkdtemp(path.join(os.tmpdir(), 'workcell-boat-recovery-'));
  await chmod(state, 0o700);
  const runId = 'wc-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const nonce = 'nonce-test';
  await writeFile(path.join(state, `${runId}.json`), JSON.stringify({ schema: 'workcell-boat-ledger/v1alpha1', run_id: runId, nonce, state: 'provision-intent', recovery_deadline: new Date(Date.now() + 60_000).toISOString() }), { mode: 0o600 });
  await writeFile(path.join(state, `${runId}.lock`), JSON.stringify({ pid: 99999999, started_at: new Date(0).toISOString() }), { mode: 0o600 });
  const deletes = [];
  try {
    globalThis.fetch = async (url, options) => {
      const parsed = new URL(url);
      if (options.method === 'GET' && parsed.pathname.endsWith('/sandboxes')) return new Response(JSON.stringify({ sandboxes: [{ id: 'bx_23456789', state: 'ready', labels: { 'workcell.run_id': runId, 'workcell.nonce': nonce } }], pageInfo: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
      if (options.method === 'DELETE') { deletes.push({ path: parsed.pathname, confirm: options.headers['x-ascii-confirm-delete'] }); return new Response(JSON.stringify({ operation: { id: 'bdop_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', targetId: 'bx_23456789', status: 'completed', stage: 'completed' } }), { status: 202, headers: { 'content-type': 'application/json' } }); }
      throw new Error(`unexpected fake Boat request: ${options.method} ${parsed.pathname}`);
    };
    const ownership = { run_id: runId, nonce };
    const req = { run_id: runId, deadline_ms: 60_000, profile: { credential_ref: 'env:BOAT_TEST_KEY', state_dir: state }, payload: { handle: { backend: 'boat', provider: 'boat', ownership, resource_ids: [{ kind: 'sandbox', id: 'bx_23456789' }] }, expected_ownership: ownership, idempotency_key: 'delete-key' } };
    assert.deepEqual((await boat.destroy(req)).remaining, []);
    assert.deepEqual((await boat.destroy(req)).remaining, []);
    assert.equal(deletes.length, 2);
    assert.ok(deletes.every((item) => item.path.endsWith('/sandboxes/bx_23456789') && item.confirm === 'bx_23456789'));
  } finally {
    globalThis.fetch = priorFetch;
    if (priorKey === undefined) delete process.env.BOAT_TEST_KEY; else process.env.BOAT_TEST_KEY = priorKey;
  }
});
