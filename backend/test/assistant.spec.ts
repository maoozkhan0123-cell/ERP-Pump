import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createTestStation, TestStation } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('ERP Help Assistant access and privacy', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestStation;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    owner = await createTestStation(app, prisma);
  });
  afterAll(async () => { await app.close(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('requires login and only sends minimal, redacted pump context', async () => {
    await request(app.getHttpServer()).post('/api/assistant/help').send({ message: 'How do I set up a pump?' }).expect(401);
    const mocked = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Open New Pump Setup.' } }] }),
    } as Response);
    const response = await owner.api.post('/api/assistant/station', {
      message: 'How do I set up a pump? My ID is 12345-1234567-1',
    }).expect(201);
    expect(response.body).toEqual({ reply: 'Open New Pump Setup.' });
    const sent = JSON.parse(String(mocked.mock.calls[0][1]?.body));
    expect(sent.messages[0].content).toContain('Scope: the selected pump station only');
    expect(sent.messages[0].content).not.toContain(owner.stationId);
    expect(sent.messages[1].content).toContain('[private ID]');
    expect(sent.messages[1].content).not.toContain('12345-1234567-1');
    expect(JSON.stringify(response.body)).not.toContain(process.env.GROQ_API_KEY);
  });

  it('blocks another business user before contacting Groq', async () => {
    const workspace = await owner.api.post('/api/organizations/workspaces', { name: 'Assistant Test Workspace' }).expect(201);
    const company = await owner.api.post('/api/organizations/companies', {
      workspaceId: workspace.body.id, businessType: 'AUTO_PARTS', name: 'Assistant Test Business',
      legalName: 'Assistant Test Business', branch: { code: 'MAIN', name: 'Main Branch' },
    }).expect(201);
    const other = await createTestStation(app, prisma);
    const mocked = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Help answer' } }] }),
    } as Response);
    await other.api.post(`/api/assistant/company/${company.body.id}`, { message: 'Tell me about this business' }).expect(403);
    expect(mocked).not.toHaveBeenCalled();
    const response = await owner.api.post(`/api/assistant/company/${company.body.id}`, { message: 'How do I use this business?' }).expect(201);
    expect(response.body.reply).toBe('Help answer');
    const sent = JSON.parse(String(mocked.mock.calls[0][1]?.body));
    expect(sent.messages[0].content).toContain('AUTO_PARTS');
    expect(sent.messages[0].content).not.toContain('Assistant Test Business');
  });
});
