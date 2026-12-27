import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async redirects(){
    return [{source:'/',has:[{type:'query',key:'modules',value:'all'}],destination:'/inicio?modules=all',permanent:false}];
  },
  transpilePackages: ['@orbe/contracts', '@orbe/ui']
};

export default nextConfig;
