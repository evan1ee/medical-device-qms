import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { chromium } from 'playwright-core';
import type { PdfPrinter } from '../application/documents.ts';
import { escaped, styles, type Page } from '../domain/layout.ts';

/** The font is part of the program, so a PDF looks the same whatever is installed on the server. Only Chinese needs a font of the server (see layout.ts). */
function fontFaces(): string {
  const folder = join(dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
  return [['DejaVuSans', 'normal', 'normal'], ['DejaVuSans-Bold', 'bold', 'normal'], ['DejaVuSans-Oblique', 'normal', 'italic'], ['DejaVuSans-BoldOblique', 'bold', 'italic']]
    .map(([file, weight, style]) => `@font-face{font-family:Document;font-weight:${weight};font-style:${style};src:url(data:font/ttf;base64,${readFileSync(join(folder, `${file}.ttf`)).toString('base64')})}`).join('');
}

/** Prints with Chrome. Each PDF gets its own browser, without scripts and without a network, and only one is made at a time. */
export class ChromePrinter implements PdfPrinter {
  readonly #options: { path?: string | undefined; sandbox: boolean };
  #fonts: string | undefined;
  #last: Promise<unknown> = Promise.resolve();
  constructor(options: { /** Without it, the installed Chrome is used. */ path?: string | undefined; /** Off only where Chrome's own sandbox cannot run, such as in some containers. */ sandbox: boolean }) { this.#options = options; }

  print(page: Page): Promise<Uint8Array> {
    const result = this.#last.then(() => this.#print(page));
    this.#last = result.catch(() => {});
    return result;
  }
  async #print({ title, body, header, footer }: Page): Promise<Uint8Array> {
    const { path, sandbox } = this.#options, fonts = (this.#fonts ??= fontFaces());
    const browser = await chromium.launch({ ...(path ? { executablePath: path } : { channel: 'chrome' }), chromiumSandbox: sandbox, timeout: 30_000 });
    try {
      const context = await browser.newContext({ javaScriptEnabled: false, offline: true }), page = await context.newPage();
      page.setDefaultTimeout(120_000);
      await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escaped(title)}</title><style>${fonts}${styles}</style></head><body>${body}</body></html>`, { waitUntil: 'load' });
      if (await page.locator('img').evaluateAll((all) => all.some((i) => !(i as unknown as { naturalWidth: number }).naturalWidth))) throw new Error('a picture could not be shown');
      const strip = `<style>${fonts}</style>`;
      return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, displayHeaderFooter: true, headerTemplate: strip + header, footerTemplate: strip + footer });
    } finally { await browser.close(); }
  }
}
