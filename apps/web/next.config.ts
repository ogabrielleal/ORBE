import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@orbe/contracts', '@orbe/ui']
};

export default nextConfig;
