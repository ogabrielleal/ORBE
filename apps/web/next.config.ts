import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers(){
    return [{source:'/:path*',headers:[
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'X-Frame-Options',value:'SAMEORIGIN'}
    ]},{source:'/sieg-callback.html',headers:[
      {key:'Cache-Control',value:'private, no-store'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'X-Frame-Options',value:'DENY'}
    ]}];
  },
  async redirects(){
    return [{source:'/portal',has:[{type:'query',key:'view',value:'(request|notifications|protocols|deliveries)'}],destination:'/protocolos',permanent:false},
      {source:'/',has:[{type:'query',key:'modules',value:'all'}],destination:'/inicio?modules=all',permanent:false}];
  },
  transpilePackages: ['@orbe/contracts', '@orbe/ui']
};

export default nextConfig;
