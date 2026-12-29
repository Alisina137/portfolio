import {NextResponse,type NextRequest} from 'next/server';
export function proxy(request:NextRequest){
  const path=request.nextUrl.pathname;
  const headers=new Headers(request.headers);
  // Never accept a caller's locale/panel header; derive both from the actual route.
  headers.set('x-portfolio-locale',/^\/fa(?:\/|$)/.test(path)?'fa':'en');
  headers.set('x-portfolio-panel',/^\/admin(?:\/|$)/.test(path)?'admin':'public');
  return NextResponse.next({request:{headers}});
}
export const config={matcher:['/((?!api/|_next/|favicon.ico|robots.txt|sitemap.xml|.*\\.[a-z0-9]+$).*)']};
