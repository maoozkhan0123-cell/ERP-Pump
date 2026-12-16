import { Readable } from 'node:stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(request) {
  if (!process.env.ERP_DATABASE_URL) {
    return Response.json({ error: 'ERP database is not configured' }, { status: 503 });
  }
  if (process.env.VERCEL && !process.env.ERP_ACCESS_PASSWORD) {
    return Response.json({ error: 'ERP access password is not configured' }, { status: 503 });
  }
  const url = new URL(request.url);
  const body = request.method === 'GET' || request.method === 'HEAD'
    ? Buffer.alloc(0)
    : Buffer.from(await request.arrayBuffer());
  const incoming = Readable.from(body.length ? [body] : []);
  incoming.url = `${url.pathname.replace(/^\/local-api/, '')}${url.search}`;
  incoming.method = request.method;
  incoming.headers = Object.fromEntries(request.headers);

  let status = 500;
  let headers = {};
  let output;
  const outgoing = {
    writeHead(code, values) { status = code; headers = values; },
    end(value) { output = value; }
  };
  // The development API uses Node request/response methods; adapt them for a Next route.
  const { handleRequest } = await import('../../../../local-erp/server.mjs');
  await handleRequest(incoming, outgoing);
  return new Response(output, { status, headers });
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
