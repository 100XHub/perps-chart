/**
 * Same-origin market proxy.
 *
 * Binance USDS-M REST on fapi.binance.com returns HTTP 451 from some regions.
 * The same routes on https://www.binance.com are the public futures API the
 * website uses (CORS *, real USDS-M klines) and stay reachable. WebSockets
 * still go browser → wss://fstream.binance.com/market/stream.
 *
 * Toobit public REST does not send Access-Control-Allow-Origin, so the
 * browser must call it through this proxy. Paths are allowlisted.
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

const BINANCE_HOSTS = ['https://fapi.binance.com', 'https://www.binance.com'];
const TOOBIT_HOSTS = ['https://api.toobit.com'];

const ALLOW = {
  binance: new Set([
    '/fapi/v1/klines',
    '/fapi/v1/exchangeInfo',
    '/fapi/v1/ticker/24hr',
    '/fapi/v1/premiumIndex',
    '/fapi/v1/ping',
  ]),
  toobit: new Set([
    '/quote/v1/klines',
    '/api/v1/exchangeInfo',
    '/quote/v1/contract/ticker/24hr',
    '/api/v1/futures/fundingRate',
    '/api/v1/time',
  ]),
};

const prefer = { binance: 0, toobit: 0 };
const cache = new Map();
const MAX_CACHE = 200;
let inFlight = 0;
const queue = [];

function json(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  });
  res.end(raw);
}

function schedule(fn) {
  return new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject });
    pump();
  });
}

function pump() {
  while (inFlight < 6 && queue.length) {
    const job = queue.shift();
    inFlight += 1;
    Promise.resolve()
      .then(job.fn)
      .then(job.resolve, job.reject)
      .finally(() => {
        inFlight -= 1;
        pump();
      });
  }
}

function requestOnce(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          accept: 'application/json',
          'user-agent': 'perps-chart/1.0',
        },
      },
      (res) => {
        if ([301, 302, 307, 308].includes(res.statusCode || 0) && res.headers.location) {
          res.resume();
          let next;
          try {
            next = new URL(res.headers.location, url);
          } catch {
            reject(new Error('Bad redirect'));
            return;
          }
          const host = next.hostname;
          if (!host.endsWith('binance.com') && !host.endsWith('toobit.com')) {
            reject(new Error('Blocked redirect'));
            return;
          }
          resolve(requestOnce(next.href, timeoutMs));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 8_000_000) {
            req.destroy(new Error('Upstream response too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode || 502,
            body: Buffer.concat(chunks),
            type: res.headers['content-type'] || 'application/json',
          });
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Upstream timeout')));
    req.on('error', reject);
  });
}

function isRestricted(status, text) {
  return status === 451 || text.includes('restricted location');
}

function cacheTtl(pathname, search) {
  if (pathname.endsWith('/exchangeInfo')) return 10 * 60_000;
  if (pathname.endsWith('/klines')) {
    if (search.includes('endTime=') || search.includes('startTime=')) return 20_000;
    return 400;
  }
  if (
    pathname.includes('ticker') ||
    pathname.includes('premiumIndex') ||
    pathname.includes('fundingRate')
  ) {
    return 2500;
  }
  return 0;
}

async function fetchUpstream(exchange, pathname, search) {
  const hosts = exchange === 'binance' ? BINANCE_HOSTS : TOOBIT_HOSTS;
  const first = prefer[exchange] % hosts.length;
  const order = hosts.map((_, i) => hosts[(first + i) % hosts.length]);
  let last = null;
  for (let i = 0; i < order.length; i += 1) {
    const host = order[i];
    const timeout = i === 0 ? 8000 : 12000;
    try {
      const res = await requestOnce(host + pathname + search, timeout);
      const text = res.body.toString('utf8');
      if (isRestricted(res.status, text)) {
        last = { status: 451, body: res.body, type: 'application/json' };
        continue;
      }
      prefer[exchange] = hosts.indexOf(host);
      return { ...res, host };
    } catch (error) {
      last = error;
    }
  }
  if (last && last.body) return { ...last, host: order[0] };
  throw last instanceof Error ? last : new Error('Upstream failed');
}

async function handleApi(req, res, url) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': '*',
    });
    res.end();
    return;
  }
  if (req.method !== 'GET') {
    json(res, 405, { error: true, message: 'Method not allowed' });
    return;
  }
  if (url.pathname === '/api/health') {
    json(res, 200, {
      ok: true,
      binanceHost: BINANCE_HOSTS[prefer.binance] || BINANCE_HOSTS[0],
      toobitHost: TOOBIT_HOSTS[0],
    });
    return;
  }
  const match = url.pathname.match(/^\/api\/ex\/(binance|toobit)(\/.*)$/);
  if (!match) {
    json(res, 404, { error: true, message: 'Unknown API route' });
    return;
  }
  const exchange = match[1];
  const pathname = match[2];
  if (pathname.includes('..') || pathname.includes('//') || pathname.includes('\\')) {
    json(res, 400, { error: true, message: 'Bad path' });
    return;
  }
  if (!ALLOW[exchange].has(pathname)) {
    json(res, 403, { error: true, message: 'Path is not allowed' });
    return;
  }
  if (url.search.length > 4000) {
    json(res, 400, { error: true, message: 'Query too long' });
    return;
  }
  const key = `${exchange}${pathname}${url.search}`;
  const ttl = cacheTtl(pathname, url.search);
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) {
    res.writeHead(hit.status, {
      'content-type': hit.type,
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'x-cache': 'HIT',
      'x-upstream': hit.host,
    });
    res.end(hit.body);
    return;
  }
  try {
    const upstream = await schedule(() => fetchUpstream(exchange, pathname, url.search));
    if (upstream.status >= 200 && upstream.status < 300 && ttl > 0) {
      cache.set(key, {
        exp: Date.now() + ttl,
        status: upstream.status,
        body: upstream.body,
        type: upstream.type,
        host: upstream.host,
      });
      if (cache.size > MAX_CACHE) {
        const oldest = cache.keys().next().value;
        cache.delete(oldest);
      }
    }
    res.writeHead(upstream.status, {
      'content-type': upstream.type.includes('json') ? 'application/json; charset=utf-8' : upstream.type,
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'x-cache': 'MISS',
      'x-upstream': upstream.host,
    });
    res.end(upstream.body);
  } catch (error) {
    json(res, 502, {
      error: true,
      message: error instanceof Error ? error.message : 'Upstream failed',
    });
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  if (!fs.existsSync(distDir)) return false;
  const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.normalize(path.join(distDir, rel));
  const root = distDir.endsWith(path.sep) ? distDir : distDir + path.sep;
  if (file !== distDir && !file.startsWith(root)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(distDir, 'index.html');
  if (!fs.existsSync(target)) return false;
  const ext = path.extname(target);
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
  return true;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((error) => {
      json(res, 500, { error: true, message: error instanceof Error ? error.message : 'Server error' });
    });
    return;
  }
  if (!serveStatic(req, res, url)) {
    json(res, 404, { error: true, message: 'Not found' });
  }
});

server.listen(PORT, HOST, () => {
  const built = fs.existsSync(path.join(distDir, 'index.html'));
  console.log(`perps chart listening on ${HOST}:${PORT}`);
  if (built) console.log(`app and market proxy: http://127.0.0.1:${PORT}/`);
  else console.error(`No build at ${distDir}. Run npm run build before npm start.`);
});
