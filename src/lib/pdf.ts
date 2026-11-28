import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { TemplateConfig } from '@/types/domain';
import { paginationCSS, printingCSS, paperDimensions } from './pagination';
import { AppError } from './errors';
import { compressGeneratedPDF } from './pdf-compression';
let running = 0;
export async function generatePDF(html: string, config: TemplateConfig) {
  if (running >= 3) throw new AppError('PDF generation is busy. Please retry shortly.', 503);
  running++;
  try {
    const browser = await chromium.launch({
      headless: true,
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : {}),
      args: ['--disable-dev-shm-usage'],
    });
    try {
      const dimensions = paperDimensions[config.paper];
      const page = await browser.newPage({
        viewport: {
          width: config.landscape ? dimensions[1] : dimensions[0],
          height: config.landscape ? dimensions[0] : dimensions[1],
        },
      });
      await page.route('**/*', (route) => route.abort());
      const css = html.match(/<style>([\s\S]*?)<\/style>/i)?.[1] ?? '';
      const body = html.match(/<body>([\s\S]*?)<\/body>/i)?.[1] ?? '';
      await page.setContent(
        '<!doctype html><html><head><meta charset="utf-8"/></head><body><div id="pages"></div></body></html>',
      );
      await page.addScriptTag({
        content: await readFile(path.join(process.cwd(), 'public/paged-preview.js'), 'utf8'),
      });
      await page.evaluate(
        ({ html, css }) => window.postMessage({ type: 'srk-render', html, css, revision: 1 }, '*'),
        { html: body, css: paginationCSS(css, config) },
      );
      await page.waitForFunction(
        () => document.documentElement.dataset.pagedReady === '1',
        undefined,
        { timeout: 30000 },
      );
      await page.addStyleTag({ content: printingCSS(config) });
      const pdf = await page.pdf({
        format: config.paper,
        landscape: config.landscape,
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
        margin: { top: 0, bottom: 0, left: 0, right: 0 },
      });
      return await compressGeneratedPDF(pdf);
    } finally {
      await browser.close();
    }
  } finally {
    running--;
  }
}
