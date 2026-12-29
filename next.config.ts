import type { NextConfig } from 'next';
const csp=["default-src 'self'","script-src 'self' 'unsafe-inline'","style-src 'self' 'unsafe-inline'","img-src 'self' data: blob:","font-src 'self' data:","connect-src 'self'","frame-src 'none'","object-src 'none'","base-uri 'self'","frame-ancestors 'none'","form-action 'self'"].join('; ');
const config:NextConfig={reactStrictMode:true,poweredByHeader:false,serverExternalPackages:['pg','@node-rs/argon2','better-auth','@aws-sdk/client-s3','sharp'],async headers(){
 const general=[{key:'X-Content-Type-Options',value:'nosniff'},{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},{key:'X-Frame-Options',value:'DENY'},{key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=(), payment=()'},{key:'Cross-Origin-Opener-Policy',value:'same-origin'},{key:'X-Robots-Tag',value:'noindex, nofollow'}];
 if(process.env.NODE_ENV==='production')general.push({key:'Content-Security-Policy',value:csp});
 if(process.env.PORTFOLIO_RUNTIME_ENV==='production'&&process.env.PORTFOLIO_RELEASE_APPROVED==='true'&&process.env.PORTFOLIO_APP_ORIGIN?.startsWith('https://'))general.push({key:'Strict-Transport-Security',value:'max-age=31536000'});
 const restricted=[{key:'Cache-Control',value:'private, no-store, max-age=0'},{key:'Referrer-Policy',value:'no-referrer'}];
 return [{source:'/:path*',headers:general},{source:'/admin/:path*',headers:restricted},{source:'/api/admin/:path*',headers:restricted},{source:'/api/owner/:path*',headers:restricted},{source:'/:locale(en|fa)/book/:path*',headers:restricted},{source:'/:locale(en|fa)/contact/:path*',headers:restricted},{source:'/:locale(en|fa)/privacy/:path*',headers:restricted},{source:'/api/public/consultations/:path*',headers:restricted},{source:'/api/public/contact/:path*',headers:restricted},{source:'/api/public/privacy/:path*',headers:restricted}];
}};
export default config;
