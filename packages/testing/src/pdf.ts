import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const container = '/opt/pw-browsers/chromium';
/** CHROME_PATH, or the browser of the development container. Undefined means an installed Chrome. */
export const chromePath: string | undefined = process.env.CHROME_PATH ?? (existsSync(container) ? container : undefined);
/** The text of each page of a PDF, read with Poppler. */
export const pdfPages = (pdf: Uint8Array): string[] => execFileSync('pdftotext', ['-layout', '-', '-'], { input: pdf, maxBuffer: 1e8 }).toString().split('\f').slice(0, -1);
