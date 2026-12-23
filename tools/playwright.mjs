// Loads Playwright whether it is installed in this folder or globally.
import { createRequire } from 'node:module';

export const { chromium } = createRequire(import.meta.url)('playwright');
