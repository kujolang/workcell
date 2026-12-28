#!/usr/bin/env node
import { assertDestroyOwnership, describe, envelope, event, fixture, readRequest, redactError, resolve, validateProfile } from './protocol.mjs';
import { daytona, e2b, vercel } from './providers.mjs';
import { boat } from './boat.mjs';

const provider = process.argv[2];
const implementations = { e2b, 'vercel-sandbox': vercel, daytona, boat };

let req;
try {
  if (process.argv[3] !== 'protocol') throw Object.assign(new Error('usage: adapter <provider> protocol'), { code: 'USAGE' });
  req = await readRequest();
  validateProfile(provider, req.profile);
  if (req.operation === 'destroy') assertDestroyOwnership(provider, req);
  let value;
  if (req.operation === 'describe') value = describe(provider);
  else if (req.operation === 'resolve') value = resolve(provider, req);
  else if (req.profile.fixture_mode === true) value = await fixture(provider, req);
  else {
    const fn = implementations[provider]?.[req.operation];
    if (!fn) throw Object.assign(new Error(`operation ${req.operation} is unsupported`), { code: 'UNSUPPORTED' });
    value = await fn(req);
  }
  const events = value?.events || [];
  events.forEach((entry, index) => process.stdout.write(`${JSON.stringify(event(req, index, entry.stream, entry.bytes))}\n`));
  process.stdout.write(`${JSON.stringify(envelope(req, true, value?.data || value))}\n`);
} catch (error) {
  const fallback = req || { request_id: '', run_id: '', operation: '' };
  const timedOut = req?.operation === 'execute' && /(?:timed?\s*out|timeout)/i.test(String(error?.name || '') + ' ' + String(error?.message || ''));
  process.stdout.write(`${JSON.stringify(envelope(fallback, false, {}, { code: error.code || (timedOut ? 'ADAPTER_TIMEOUT' : 'ADAPTER_INTERNAL'), message: redactError(req, error, provider), provider_code: error.name || '', retryable: Boolean(error.retryable) }))}\n`);
}
