import { defineConfig } from 'vitest/config'

// Unit test frontend (chạy local: npm test). Môi trường jsdom có localStorage/window.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    env: { VITE_API_BASE_URL: 'http://gateway.test:8080/' },
  },
})
