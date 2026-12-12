import express from 'express';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createAuthRouter } from '../routes/auth.js';
import { app } from '../app.js';
import { TOO_MANY_ATTEMPTS, authRateLimitFromEnv, createRateLimiter } from './rateLimit.js';

// Sprint 4 security hardening: brute-force protection on login and register.
// None of these tests need a database: every request stops at the limiter or at validation.

/** An app with only the auth routes and a small limit. The prisma stub is never reached. */
function authApp(max: number, now?: () => number) {
  const testApp = express();
  testApp.use(express.json());
  testApp.use(createAuthRouter({} as PrismaClient, { max, windowMs: 60_000, now }));
  return testApp;
}

// No password, so validation answers 400 without touching the database.
const attempt = (target: express.Express, email = 'ann@example.com', path = '/api/auth/login') =>
  request(target).post(path).send({ email });

describe('login and register rate limit', () => {
  test('allows attempts up to the limit, then answers 429 with Retry-After', async () => {
    const target = authApp(3);
    for (let i = 0; i < 3; i += 1) expect((await attempt(target)).status).toBe(400);

    const blocked = await attempt(target);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: TOO_MANY_ATTEMPTS });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  test('counts the same email however it is typed (case and spaces)', async () => {
    const target = authApp(2);
    await attempt(target, 'Ann@Example.com');
    await attempt(target, '  ann@example.com ');
    expect((await attempt(target, 'ANN@EXAMPLE.COM')).status).toBe(429);
  });

  test('one blocked email does not block a different email', async () => {
    const target = authApp(1);
    await attempt(target, 'ann@example.com');
    expect((await attempt(target, 'ann@example.com')).status).toBe(429);
    expect((await attempt(target, 'bob@example.com')).status).toBe(400);
  });

  test('register is limited too', async () => {
    const target = authApp(1);
    await attempt(target, 'ann@example.com', '/api/auth/register');
    expect((await attempt(target, 'ann@example.com', '/api/auth/register')).status).toBe(429);
  });

  test('the limit resets when the window ends', async () => {
    let time = 0;
    const target = authApp(1, () => time);
    await attempt(target);
    expect((await attempt(target)).status).toBe(429);
    time += 60_000;
    expect((await attempt(target)).status).toBe(400);
  });

  test('works on its own as middleware', async () => {
    const target = express();
    target.use(express.json());
    target.post('/x', createRateLimiter({ max: 1, windowMs: 1000 }), (_req, res) => {
      res.sendStatus(204);
    });
    expect((await request(target).post('/x').send({})).status).toBe(204);
    expect((await request(target).post('/x').send({})).status).toBe(429);
  });
});

describe('rate limit settings', () => {
  test('defaults to 10 attempts per 15 minutes', () => {
    expect(authRateLimitFromEnv({})).toEqual({ max: 10, windowMs: 900_000 });
  });

  test('reads AUTH_RATE_LIMIT_MAX and AUTH_RATE_LIMIT_WINDOW_MS', () => {
    expect(authRateLimitFromEnv({ AUTH_RATE_LIMIT_MAX: '5', AUTH_RATE_LIMIT_WINDOW_MS: '1000' })).toEqual({
      max: 5,
      windowMs: 1000
    });
  });

  test('ignores invalid values', () => {
    expect(authRateLimitFromEnv({ AUTH_RATE_LIMIT_MAX: 'abc', AUTH_RATE_LIMIT_WINDOW_MS: '-1' })).toEqual({
      max: 10,
      windowMs: 900_000
    });
  });
});

describe('auth routes are mounted once', () => {
  test('the old duplicate path /api/auth/api/auth/login no longer exists', async () => {
    const response = await request(app).post('/api/auth/api/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect(response.status).toBe(404);
  });
});
