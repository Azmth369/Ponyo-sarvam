import http from 'node:http';
import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';

const port = Number(process.env.PORT || 10000);
const triggerToken = process.env.PONYO_TRIGGER_TOKEN || '';
let activeJob = null;

function authorized(req) {
  const supplied = (req.headers.authorization || '').replace(/^Bearer\\s+/i, '');
  if (!triggerToken || !supplied) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(triggerToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

function startJob(kind, res) {
  if (activeJob) {
    res.writeHead(409, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'A collector job is already running', activeJob }));
    return;
  }
  const args = kind === 'audit' ? ['src/sync.js', '--audit'] : ['src/sync.js'];
  const child = spawn(process.execPath, args, { cwd: process.cwd(), env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  const job = { kind, pid: child.pid, startedAt: new Date().toISOString(), status: 'running' };
  activeJob = job;
  child.stdout.on('data', chunk => process.stdout.write('[collector] ' + chunk));
  child.stderr.on('data', chunk => process.stderr.write('[collector] ' + chunk));
  child.on('error', error => {
    job.status = 'error';
    job.error = error.message;
    activeJob = null;
    console.error('Could not start collector:', error);
  });
  child.on('close', code => {
    job.status = code === 0 ? 'success' : 'error';
    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    console.log('Collector job finished:', JSON.stringify(job));
    activeJob = null;
  });
  res.writeHead(202, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, accepted: true, job }));
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, service: 'ponyo-sarvam', job: activeJob || null }));
    return;
  }
  if (req.method === 'POST' && (req.url === '/run-sync' || req.url === '/run-audit')) {
    if (!authorized(req)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
      return;
    }
    startJob(req.url === '/run-audit' ? 'audit' : 'sync', res);
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(port, '0.0.0.0', () => console.log('Ponyo-sarvam listening on port ' + port));
