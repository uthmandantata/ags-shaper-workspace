// @ts-check
import { defineConfig } from 'astro/config';

// The public website: a static site. Settings that differ per machine live in .env (see .env.example).
export default defineConfig({
  server: { port: 4321 },
});
