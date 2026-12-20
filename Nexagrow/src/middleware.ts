import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isStaff, operations } from '@/lib/roles';
import { getToken } from 'next-auth/jwt';

export async function middleware(req: NextRequest) {
  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET,
  });

  if (!token) {
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('callbackUrl', `${req.nextUrl.pathname}${req.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (!token.staffId || (!isStaff(token.role) && !token.needsMfa)) {
    return NextResponse.redirect(new URL('/', req.url));
  }

  if (!operations(token.role) && !token.needsMfa && req.nextUrl.pathname !== '/admin/staff') {
    return NextResponse.redirect(new URL('/admin/staff', req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*'],
};
