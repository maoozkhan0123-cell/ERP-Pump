import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  if (!process.env.VERCEL && !process.env.ERP_ACCESS_PASSWORD) return NextResponse.next();
  const password = process.env.ERP_ACCESS_PASSWORD;
  if (!password) return new NextResponse('ERP access password is not configured', { status: 503 });

  const username = process.env.ERP_ACCESS_USER || 'admin';
  const expected = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  if (request.headers.get('authorization') !== expected) {
    return new NextResponse('Authentication required', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="Pump ERP"', 'Cache-Control': 'no-store' }
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)']
};
