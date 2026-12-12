/** @type {import('next').NextConfig} */
const nextConfig = {
  // Azure Static Web Apps serves the static export from out/.
  output: 'export',
  // Emit manage/index.html so /manage/ is served without server rewrites.
  trailingSlash: true,
};

export default nextConfig;
