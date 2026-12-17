/**
 * Shared e2e test helpers. Tests run against DATABASE_URL_TEST (falls back to the _test database on :5434).
 * Each test file creates its OWN station via createTestStation() so files can run in parallel safely.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';

process.env.DATABASE_URL = process.env.DATABASE_URL_TEST || 'postgresql://postgres:postgres@localhost:5434/petrol_pump_erp_test?schema=public';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-access';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh';
process.env.TZ = 'Asia/Karachi';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Prisma } = require('@prisma/client');
Prisma.Decimal.prototype.toJSON = function () {
  return this.toString();
};

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AccountsSetupService, SYS } from '../src/core/accounts-setup.service';

export { SYS };

export async function createApp(): Promise<{ app: INestApplication; prisma: PrismaService }> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

export interface TestStation {
  stationId: string;
  token: string;
  userId: string;
  /** supertest agent preconfigured with auth + station headers */
  api: {
    get: (url: string) => request.Test;
    post: (url: string, body?: object) => request.Test;
    put: (url: string, body?: object) => request.Test;
    patch: (url: string, body?: object) => request.Test;
    del: (url: string) => request.Test;
  };
}

/** Create an isolated station (chart of accounts + shift templates) and an ADMIN user with access to it. */
export async function createTestStation(app: INestApplication, prisma: PrismaService, role: 'ADMIN' | 'MANAGER' | 'ACCOUNTANT' | 'OPERATOR' = 'ADMIN'): Promise<TestStation> {
  const setup = app.get(AccountsSetupService);
  const tag = randomUUID().slice(0, 8);
  const station = await prisma.tx(async (tx) => {
    const st = await tx.station.create({ data: { code: `T${tag}`, name: `Test Station ${tag}` } });
    await setup.seedStation(tx, st.id);
    await setup.seedShiftTemplates(tx, st.id);
    return st;
  });
  const username = `u_${tag}`;
  const user = await prisma.user.create({
    data: { username, name: 'Tester', role, passwordHash: await bcrypt.hash('secret123', 4), stations: { create: [{ stationId: station.id }] } },
  });
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: 'secret123' }).expect(201);
  const token = res.body.accessToken as string;
  const srv = app.getHttpServer();
  const h = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-Station-Id', station.id);
  return {
    stationId: station.id,
    token,
    userId: user.id,
    api: {
      get: (u) => h(request(srv).get(u)),
      post: (u, b) => h(request(srv).post(u)).send(b ?? {}),
      put: (u, b) => h(request(srv).put(u)).send(b ?? {}),
      patch: (u, b) => h(request(srv).patch(u)).send(b ?? {}),
      del: (u) => h(request(srv).delete(u)),
    },
  };
}

/** Sum of all debits and credits for a station; must be equal (trial balance). */
export async function trialBalance(prisma: PrismaService, stationId: string) {
  const agg = await prisma.journalLine.aggregate({ where: { stationId }, _sum: { debit: true, credit: true } });
  return { debit: agg._sum.debit?.toString() ?? '0', credit: agg._sum.credit?.toString() ?? '0' };
}

/** Balance (Dr − Cr) of a system account for a station. */
export async function sysBalance(prisma: PrismaService, stationId: string, key: string) {
  const acct = await prisma.account.findUniqueOrThrow({ where: { stationId_systemKey: { stationId, systemKey: key } } });
  const agg = await prisma.journalLine.aggregate({ where: { accountId: acct.id }, _sum: { debit: true, credit: true } });
  return new Prisma.Decimal(agg._sum.debit ?? 0).minus(agg._sum.credit ?? 0).toString();
}
