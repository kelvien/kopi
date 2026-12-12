/** @type {import('next').NextConfig} */
const nextConfig = {
  // Azure Static Web Apps serves the static export from out/.
  output: 'export',
  // Emit admin/index.html so /admin/ is served without server rewrites.
  trailingSlash: true,
};

export default nextConfig;
