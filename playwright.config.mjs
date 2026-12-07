import {defineConfig} from '@playwright/test';

export default defineConfig({
 testDir:'./tests',
 testMatch:'**/*.spec.mjs',
 timeout:60_000,
 use:{
  baseURL:'http://127.0.0.1:8415',
  ...(process.env.RF_TEST_CHROMIUM ? {launchOptions:{executablePath:process.env.RF_TEST_CHROMIUM}} : {}),
 },
 webServer:{
  command:'node tests/serve.mjs',
  url:'http://127.0.0.1:8415',
 },
});
