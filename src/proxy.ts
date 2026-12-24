import { NextResponse, type NextRequest } from 'next/server';
import { authenticate, checkBrowserOrigin } from './lib/platform/auth';
import { requireScope } from './lib/platform/service';

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname.startsWith('/.well-known/') || pathname === '/api/health' || pathname === '/mcp') {
    return NextResponse.next();
  }
  try {
    const actor = await authenticate(request);
    if (['GET', 'HEAD'].includes(request.method) || !pathname.startsWith('/api/')) {
      requireScope(actor, 'read');
    }
    const localCapDisabled = process.env.YIHUIMIND_LOCAL_CAPABILITIES === 'false';
    if (
      (/^\/api\/(?:local-media|workspace\/open)(?:\/|$)/.test(pathname) ||
        (pathname.startsWith('/api/files/') && pathname.endsWith('/reveal'))) &&
      (process.platform !== 'darwin' || localCapDisabled || !actor.scopes.includes('local:adapter'))
    ) {
      return NextResponse.json(
        { error: 'This local capability is unavailable for this identity or host' },
        { status: 403 },
      );
    }
    // The X bookmarks route enforces its own, stricter origin rules so that the bundled browser
    // extension (chrome-extension:// / moz-extension://) can write over loopback.
    if (pathname !== '/api/x-bookmarks') checkBrowserOrigin(request);
    return NextResponse.next();
  } catch (error) {
    if ((error as { status?: number }).status === 403) {
      return NextResponse.json(
        { error: 'This identity does not have permission to read or operate this resource' },
        { status: 403 },
      );
    }
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    return new NextResponse(
      'Authentication required. Set YIHUIMIND_AUTH_MODE=none for local loopback development, or configure a service token / Cloudflare Access.',
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|pwa/|manifest.webmanifest|sw.js).*)'],
};
