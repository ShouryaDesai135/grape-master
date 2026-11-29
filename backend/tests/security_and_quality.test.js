import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { v4 as uuidv4 } from 'uuid';

// Use isolated temp DB for this test file
const TEST_DB = path.join(os.tmpdir(), `gm_sec_test_${Date.now()}.db`);
process.env.DB_PATH = TEST_DB;

const { app } = await import('../server.js');
const {
  initDatabase,
  createFarmer,
  createAdmin,
  createConversation,
  insertMessage,
  purgeExpiredData,
  getDb,
} = await import('../database.js');
const { checkImageQuality, analyzeImage } = await import('../services/visionEngine.js');

const JWT_SECRET = process.env.JWT_SECRET || 'CHANGE_ME_IN_PRODUCTION';

function invokeApp({ method = 'GET', url, headers = {}, body = undefined }) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = {
      'content-type': 'application/json',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    req.body = body;
    req._body = body !== undefined;
    req.connection = { remoteAddress: '127.0.0.1' };
    req.socket = { remoteAddress: '127.0.0.1' };
    req.ip = '127.0.0.1';
    req.get = (name) => req.headers[name.toLowerCase()];
    req.header = req.get;

    const chunks = [];
    const resHeaders = {};
    const res = {
      statusCode: 200,
      locals: {},
      setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
      set(k, v) {
        if (typeof k === 'object') Object.entries(k).forEach(([a, b]) => this.setHeader(a, b));
        else this.setHeader(k, v);
        return this;
      },
      getHeader(k) { return resHeaders[k.toLowerCase()]; },
      removeHeader(k) { delete resHeaders[k.toLowerCase()]; },
      status(code) { this.statusCode = code; return this; },
      json(data) {
        this.setHeader('content-type', 'application/json');
        this.end(JSON.stringify(data));
        return this;
      },
      send(data) {
        this.end(data);
        return this;
      },
      end(data) {
        if (data !== undefined) {
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
        }
        const rawBuffer = Buffer.concat(chunks);
        const text = rawBuffer.toString('utf8');
        let parsed = text;
        try { parsed = JSON.parse(text); } catch { /* binary or plain text */ }
        resolve({ status: this.statusCode, headers: resHeaders, body: parsed, buffer: rawBuffer });
      },
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else resolve({ status: 404, headers: resHeaders, body: null, buffer: Buffer.alloc(0) });
    });
  });
}

test('T02/T03/T04 Offline Security, Privacy, Consent & Image Quality Suite', async () => {
  initDatabase();
  const uid = Date.now();
  const ownerId = `farmer-owner-${uid}`;
  const otherId = `farmer-other-${uid}`;
  const adminId = `admin-sec-${uid}`;

  createFarmer({ id: ownerId, firebaseUid: `fb-o-${uid}`, name: 'Owner Farmer', email: `owner.${uid}@example.com` });
  createFarmer({ id: otherId, firebaseUid: `fb-x-${uid}`, name: 'Other Farmer', email: `other.${uid}@example.com` });
  createAdmin({ id: adminId, email: `admin.${uid}@example.com`, passwordHash: 'hash', fullName: 'Sec Admin', role: 'admin' });

  const ownerToken = jwt.sign({ id: ownerId, type: 'farmer', email: `owner.${uid}@example.com` }, JWT_SECRET, { expiresIn: '1h' });
  const otherToken = jwt.sign({ id: otherId, type: 'farmer', email: `other.${uid}@example.com` }, JWT_SECRET, { expiresIn: '1h' });
  const adminToken = jwt.sign({ id: adminId, type: 'admin', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });

  // T03: Consent gate blocks /api/chat when consent_given = 0
  const blockedChat = await invokeApp({
    method: 'POST',
    url: '/api/chat',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: { text: 'Mildew on leaves', language: 'en' },
  });
  assert.equal(blockedChat.status, 403);
  assert.equal(blockedChat.body.code, 'CONSENT_REQUIRED');

  // Grant consent and create conversation + image message inside backend/uploads
  getDb().prepare('UPDATE farmers SET consent_given = 1 WHERE id = ?').run(ownerId);

  const convoId = uuidv4();
  createConversation({ id: convoId, farmerId: ownerId, title: 'Leaf Check', language: 'en' });

  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const testFileName = `sec_test_${uid}.jpg`;
  const testImagePath = path.join(uploadsDir, testFileName);

  // Create a JPEG with synthetic EXIF metadata
  await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 60, g: 140, b: 60 } },
  })
    .withMetadata({ exif: { IFD0: { ImageDescription: 'SECRET_GPS_TAG' } } })
    .jpeg()
    .toFile(testImagePath);

  const msgId = uuidv4();
  insertMessage({ id: msgId, conversationId: convoId, sender: 'farmer', content: 'Leaf photo', imagePath: testImagePath });

  // T02: Public /uploads/* must NOT be served
  const publicFetch = await invokeApp({ method: 'GET', url: `/uploads/${testFileName}` });
  assert.equal(publicFetch.status, 404);

  // T02: Unauthenticated /api/images/:messageId -> 401
  const unauthImg = await invokeApp({ method: 'GET', url: `/api/images/${msgId}` });
  assert.equal(unauthImg.status, 401);

  // T02: Another farmer -> 403
  const otherImg = await invokeApp({
    method: 'GET',
    url: `/api/images/${msgId}`,
    headers: { Authorization: `Bearer ${otherToken}` },
  });
  assert.equal(otherImg.status, 403);

  // T02: Owning farmer -> 200 with EXIF stripped
  const ownerImg = await invokeApp({
    method: 'GET',
    url: `/api/images/${msgId}`,
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(ownerImg.status, 200);
  const servedMeta = await sharp(ownerImg.buffer).metadata();
  assert.equal(servedMeta.format, 'jpeg');
  assert.equal(servedMeta.exif, undefined, 'EXIF metadata must be stripped');

  // T02: Admin -> 200
  const adminImg = await invokeApp({
    method: 'GET',
    url: `/api/images/${msgId}`,
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminImg.status, 200);

  // T03: GDPR Data Export
  const exportRes = await invokeApp({
    method: 'GET',
    url: '/api/auth/export',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.body.profile.id, ownerId);
  assert.equal(exportRes.body.conversations.length, 1);
  assert.equal(exportRes.body.messages.length, 1);

  // T03: Retention purge removes old messages while keeping farmer profile
  getDb().prepare("UPDATE messages SET created_at = datetime('now', '-200 days') WHERE id = ?").run(msgId);
  const purge = purgeExpiredData(180);
  assert.equal(purge.deletedMessages, 1);
  assert.ok(purge.imagePaths.includes(testImagePath));

  // T04: Laplacian blur/exposure quality gate
  const blankPng = path.join(os.tmpdir(), `gm_blank_${uid}.png`);
  const sharpPng = path.join(os.tmpdir(), `gm_sharp_${uid}.png`);
  await sharp({ create: { width: 128, height: 128, channels: 3, background: { r: 120, g: 120, b: 120 } } }).png().toFile(blankPng);
  const grid = Buffer.alloc(128 * 128 * 3);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const v = ((x >> 3) + (y >> 3)) % 2 ? 220 : 30;
      const i = (y * 128 + x) * 3;
      grid[i] = v; grid[i + 1] = v; grid[i + 2] = v;
    }
  }
  await sharp(grid, { raw: { width: 128, height: 128, channels: 3 } }).png().toFile(sharpPng);

  const qBlank = await checkImageQuality(blankPng);
  const qSharp = await checkImageQuality(sharpPng);
  assert.equal(qBlank.ok, false);
  assert.equal(qSharp.ok, true);

  const analyzedBlank = await analyzeImage(blankPng);
  assert.equal(analyzedBlank.subjectType, 'low_quality');
  assert.equal(analyzedBlank.notLeaf, true);

  // T09: /metrics Prometheus exposition + X-Request-Id header
  const metricsRes = await invokeApp({ method: 'GET', url: '/metrics' });
  assert.equal(metricsRes.status, 200);
  assert.ok(metricsRes.headers['x-request-id']);
  assert.match(metricsRes.body, /grape_master_vector_chunks/);
  assert.match(metricsRes.body, /http_requests_total/);

  // T11: Validation + Audit Logs
  const badReview = await invokeApp({
    method: 'POST',
    url: '/api/admin/review',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { queueId: 999999, status: 'bogus_status' },
  });
  assert.equal(badReview.status, 400);

  const auditRes = await invokeApp({
    method: 'GET',
    url: '/api/admin/audit-logs',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(auditRes.status, 200);
  assert.ok(Array.isArray(auditRes.body.logs));

  // Cleanup temp files
  for (const f of [testImagePath, blankPng, sharpPng, TEST_DB]) {
    try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* ignore */ }
  }
});
