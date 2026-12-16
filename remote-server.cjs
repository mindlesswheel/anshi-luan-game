#!/usr/bin/env node
/* 安史之乱 · 电子桌游 —— 远程联机服务器（零依赖）
 *
 * 启动：node remote-server.cjs   （或双击 启动远程联机服务器.cmd）
 * 默认：http://localhost:8787/
 * 可选端口：set PORT=9000 && node remote-server.cjs
 *
 * 说明：
 *  - 服务器同时提供本目录（anshi-hub）的静态页面与 /api 房间接口。
 *  - 房间状态保存在内存中；服务器重启后房间清空。
 *  - 同一 Wi-Fi / 局域网内用本机局域网地址访问即可联机；公网需做端口映射或使用隧道。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT || process.argv[2] || '8787', 10);
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 24 * 3600 * 1000;
const MAX_BODY = 8 * 1024 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function json(res, status, obj) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, Object.assign({}, CORS, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store'
  }));
  res.end(data);
}
function text(res, status, str) {
  res.writeHead(status, Object.assign({}, CORS, { 'Content-Type': 'text/plain; charset=utf-8' }));
  res.end(str);
}
function readJson(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}
function newCode() {
  for (;;) {
    let s = '';
    for (let i = 0; i < 4; i++) s += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    if (!rooms.has(s)) return s;
  }
}
function newToken() { return crypto.randomBytes(18).toString('hex'); }
function openInBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) { /* ignore */ }
}
function getLanOrigins() {
  const urls = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach(function (name) {
    (nets[name] || []).forEach(function (ni) {
      if (ni.family === 'IPv4' && !ni.internal) urls.push('http://' + ni.address + ':' + PORT);
    });
  });
  return urls;
}
function memberSide(room, token) {
  for (const side of ['tang', 'rebel']) {
    if (room.members[side] && token && room.members[side].token === token) return side;
  }
  return null;
}
function summary(room, token) {
  return {
    code: room.code,
    gameVersion: room.gameVersion,
    version: room.version,
    state: room.state || null,
    members: { tang: !!room.members.tang, rebel: !!room.members.rebel },
    you: memberSide(room, token),
    isHost: !!token && token === room.hostToken,
    hostSide: room.hostSide
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.cmd': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  let relPath;
  try { relPath = decodeURIComponent(pathname); } catch (e) { return text(res, 400, 'bad path'); }
  if (relPath === '/') relPath = '/index.html';
  const file = path.join(ROOT, relPath);
  const rel = path.relative(ROOT, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return text(res, 403, 'forbidden');
  fs.stat(file, function (err, st) {
    if (err) return text(res, 404, 'not found');
    let target = file;
    if (st.isDirectory()) {
      target = path.join(file, 'index.html');
      try { st = fs.statSync(target); } catch (e) { return text(res, 404, 'not found'); }
    }
    const ext = path.extname(target).toLowerCase();
    const head = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache'
    };
    if (ext === '.html' || ext === '.js' || ext === '.css') head['Cache-Control'] = 'no-store';
    res.writeHead(200, head);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).pipe(res);
  });
}

const server = http.createServer(function (req, res) {
  let u;
  try { u = new URL(req.url, 'http://localhost'); } catch (e) { return text(res, 400, 'bad url'); }
  const pathname = u.pathname;
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }

  if (pathname === '/api/ping') return json(res, 200, { ok: true, name: 'anshi-remote', time: Date.now(), lanUrls: getLanOrigins() });

  if (pathname === '/api/create' && req.method === 'POST') {
    return readJson(req).then(function (body) {
      const side = body.side === 'rebel' ? 'rebel' : 'tang';
      const gv = body.gameVersion === 'history' ? 'history' : 'original';
      const code = newCode();
      const token = newToken();
      const room = {
        code: code, gameVersion: gv, hostSide: side, hostToken: token,
        members: {}, version: 0, state: null,
        createdAt: Date.now(), updatedAt: Date.now()
      };
      room.members[side] = { token: token, joinedAt: Date.now() };
      rooms.set(code, room);
      console.log('[房间 ' + code + '] 创建：房主执 ' + (side === 'tang' ? '唐朝' : '叛军') + ' · 版本 ' + gv);
      var out = summary(room, token); out.token = token; return json(res, 200, out);
    }).catch(function (e) { json(res, 400, { error: String(e.message || e) }); });
  }

  if (pathname === '/api/join' && req.method === 'POST') {
    return readJson(req).then(function (body) {
      const code = String(body.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return json(res, 404, { error: '没有这个房间，请检查房间号。' });
      if (room.members.tang && room.members.rebel) return json(res, 409, { error: '房间已满。' });
      const side = !room.members.tang ? 'tang' : 'rebel';
      const token = newToken();
      room.members[side] = { token: token, joinedAt: Date.now() };
      room.updatedAt = Date.now();
      console.log('[房间 ' + code + '] 加入：' + (side === 'tang' ? '唐朝' : '叛军') + '（双方已到齐）');
      var out = summary(room, token); out.token = token; return json(res, 200, out);
    }).catch(function (e) { json(res, 400, { error: String(e.message || e) }); });
  }

  let mm = pathname.match(/^\/api\/room\/([^/]+)$/);
  if (mm && req.method === 'GET') {
    const room = rooms.get(decodeURIComponent(mm[1] || '').toUpperCase());
    if (!room) return json(res, 404, { error: '房间不存在' });
    room.updatedAt = Date.now();
    return json(res, 200, summary(room, u.searchParams.get('token') || ''));
  }

  mm = pathname.match(/^\/api\/room\/([^/]+)\/state$/);
  if (mm && req.method === 'POST') {
    return readJson(req).then(function (body) {
      const code = decodeURIComponent(mm[1] || '').toUpperCase();
      const room = rooms.get(code);
      if (!room) return json(res, 404, { error: '房间不存在' });
      const side = memberSide(room, body.token || '');
      if (!side) return json(res, 403, { error: '令牌无效' });
      if (!body.state || typeof body.state !== 'object' || typeof body.state.year !== 'number') return json(res, 400, { error: '状态无效' });
      room.state = body.state;
      room.version++;
      room.updatedAt = Date.now();
      return json(res, 200, { version: room.version });
    }).catch(function (e) { json(res, 400, { error: String(e.message || e) }); });
  }

  if (pathname.startsWith('/api/')) return json(res, 404, { error: 'API not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'method not allowed');
  return serveStatic(req, res, pathname);
});

server.on('error', function (err) {
  if (err.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 已被占用 —— 可能服务器已经启动。');
    console.error('直接打开 http://localhost:' + PORT + '/remote.html 即可。');
    console.error('或者换端口：set PORT=8788 && node remote-server.cjs');
    if (process.env.OPEN_BROWSER === '1') openInBrowser('http://localhost:' + PORT + '/remote.html?auto=host&quick=1');
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', function () {
  console.log('============================================================');
  console.log(' 安史之乱 · 电子桌游 —— 远程联机服务器已启动');
  console.log('============================================================');
  console.log(' 本机打开：   http://localhost:' + PORT + '/remote.html');
  console.log(' 标题页面：   http://localhost:' + PORT + '/');
  const addrs = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach(function (name) {
    (nets[name] || []).forEach(function (ni) {
      if (ni.family === 'IPv4' && !ni.internal) addrs.push('http://' + ni.address + ':' + PORT + '/remote.html');
    });
  });
  if (addrs.length) {
    console.log(' 同一局域网/同一 Wi-Fi 下，让好友打开：');
    addrs.forEach(function (a) { console.log('   ' + a); });
  } else {
    console.log(' 未发现局域网 IPv4 地址；请在联网后重新启动。');
  }
  console.log(' 公网联机：需要在本机防火墙放行 TCP ' + PORT + '，并在路由器/云主机做端口映射或隧道。');
  console.log(' Ctrl+C 停止。房间只保存在内存里，重启后需重新创建。');
  if (process.env.OPEN_BROWSER === '1') {
    console.log(' 一键联机：正在打开浏览器并自动创建房间…');
    setTimeout(function () { openInBrowser('http://localhost:' + PORT + '/remote.html?auto=host&quick=1'); }, 600);
  }
});

setInterval(function () {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.updatedAt > ROOM_TTL_MS) { rooms.delete(code); console.log('[房间 ' + code + '] 过期清理'); }
  }
}, 3600 * 1000).unref();
