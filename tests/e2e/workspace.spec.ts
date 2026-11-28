import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { writeFile } from 'node:fs/promises';
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
  type FrameLocator,
} from '@playwright/test';
import { emptyData, newLine } from '../../src/config/defaults';
const email = process.env.E2E_EMAIL!,
  password = process.env.E2E_PASSWORD!;
const origin = process.env.E2E_BASE_URL ?? 'http://localhost:3100';
let renderingErrors: string[] = [];
test.beforeEach(({ page }) => {
  renderingErrors = [];
  page.on('pageerror', (error) => renderingErrors.push(error.message));
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      /Content Security Policy|hydration failed|Minified React error|Maximum update depth/i.test(
        message.text(),
      )
    )
      renderingErrors.push(message.text().replace(/data:[^']+/g, '[embedded asset]'));
  });
});
test.afterEach(() => {
  expect(
    renderingErrors,
    'Browser rendering must not raise runtime, hydration or CSP errors',
  ).toEqual([]);
});
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/dashboard-desktop.png', fullPage: true });
}
async function post(request: APIRequestContext, url: string, data: unknown, method = 'POST') {
  const r = await request.fetch(url, { method, data, headers: { origin } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()).data;
}
async function apiLogin(request: APIRequestContext) {
  const csrf = (await (await request.get('/api/auth/csrf')).json()).csrfToken;
  await request.post('/api/auth/callback/credentials', {
    form: { csrfToken: csrf, email, password, json: 'true' },
  });
}
async function expectReferenceFonts(page: Page, preview: FrameLocator) {
  const fontsLoaded = () => {
    const faces = Array.from(document.fonts).filter((face) => face.family.startsWith('SRK'));
    return faces.length > 0 && faces.every((face) => face.status === 'loaded');
  };
  await expect.poll(() => preview.locator('html').evaluate(fontsLoaded)).toBe(true);
  await expect.poll(() => page.evaluate(fontsLoaded)).toBe(true);
}
test('protects pages, APIs and request origins', async ({ page, request }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
  expect((await request.get('/api/invoices')).status()).toBe(401);
  expect(
    (
      await request.post('/api/invoices', {
        data: {},
        headers: { origin: 'https://untrusted.example' },
      })
    ).status(),
  ).toBe(403);
});
test('rejects invalid login and supports valid login and logout', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page.locator('.error-box')).toContainText('incorrect');
  await login(page);
  await page.getByLabel('Profile menu').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).last().click();
  await expect(page).toHaveURL(/\/login/);
});
test('creates a customer and invoice with reactive preview, autosave, issuance, PDF and payment', async ({
  page,
}) => {
  await login(page);
  await post(
    page.request,
    '/api/settings/business',
    {
      name: 'QA Business',
      legalName: 'QA Business',
      billingAddress: 'Hyderabad, Telangana',
      state: 'Telangana',
      gstin: '36ABCDE1234F1Z5',
    },
    'PUT',
  );
  await page.goto('/settings/customers');
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Browser Customer');
  await page.getByLabel('Email', { exact: true }).fill('browser@example.test');
  await page.getByLabel(/^Billing address$/i).fill('Customer address');
  await page.getByRole('button', { name: 'Save customer' }).click();
  await expect(page.getByRole('cell', { name: 'Browser Customer', exact: true })).toBeVisible();
  await page.goto('/invoices/new');
  await page
    .getByLabel('Select customer', { exact: true })
    .selectOption({ label: 'Browser Customer' });
  await page.getByLabel('Product / service', { exact: true }).fill('Consulting service');
  await page.getByLabel('Unit price', { exact: true }).fill('1000');
  await page.getByLabel('Tax rate %', { exact: true }).fill('18');
  await expect(
    page.frameLocator('iframe[title="Paginated document preview"]').locator('.pagedjs_pages'),
  ).toContainText('Consulting service');
  await expect(
    page.frameLocator('iframe[title="Paginated document preview"]').locator('.doc-grand'),
  ).toContainText('1,180.00');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page.getByText('All changes saved', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/invoices\/c/);
  const id = page.url().split('/').pop()!;
  await expect(page.getByLabel('Product / service', { exact: true })).toHaveValue(
    'Consulting service',
  );
  const secondSave = page.waitForResponse(
    (r) => r.url().endsWith(`/api/invoices/${id}`) && r.request().method() === 'PATCH' && r.ok(),
  );
  await page.getByLabel('Reference number', { exact: true }).fill('AFTER-FIRST-SAVE');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await secondSave;
  await page.reload();
  await expect(page.getByLabel('Product / service', { exact: true })).toHaveValue(
    'Consulting service',
  );
  await page.getByRole('button', { name: 'Issue document', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^[1-9][0-9]*$/ })).toBeVisible();
  await expect(page.getByLabel('Unit price', { exact: true })).toBeDisabled();
  const pdf = await page.request.get(`/api/invoices/${id}/pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
  await page.goto(`/print/invoices/${id}`);
  await page.evaluate(() => {
    window.print = () => {};
  });
  await page.getByRole('button', { name: 'Print document' }).click();
  await expect(page.locator('#srk-document-print .pagedjs_pages')).toContainText(
    'Consulting service',
  );
  const invoice = (await (await page.request.get(`/api/invoices/${id}`)).json()).data;
  await post(page.request, '/api/payments', {
    customerId: invoice.customerId,
    date: '2026-11-26',
    amount: '180',
    method: 'UPI',
    reference: 'BROWSER-TEST',
    notes: 'Partial collection',
    confirmAdvance: false,
    idempotencyKey: crypto.randomUUID(),
    allocations: [{ documentId: id, amount: '180' }],
  });
  const updated = (await (await page.request.get(`/api/invoices/${id}`)).json()).data;
  expect(updated.balance).toBe('1000.00');
  await page.goto('/payments');
  await expect(page.getByRole('cell', { name: 'BROWSER-TEST', exact: true })).toBeVisible();
});
test('converts quotation once and exports Form 22 draft while refusing issuance', async ({
  request,
}) => {
  await apiLogin(request);
  const c = await post(request, '/api/customers', {
    name: 'Workflow customer',
    email: 'workflow@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: c.name };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Product', price: '100', taxRate: '18' }];
  const q = await post(request, '/api/quotations', {
    customerId: c.id,
    date: '2026-11-26',
    dueDate: '2099-01-01',
    templateId: null,
    data,
  });
  await post(request, `/api/quotations/${q.id}/issue`, {});
  await post(request, `/api/quotations/${q.id}/status`, { status: 'ACCEPTED' });
  const a = await post(request, `/api/quotations/${q.id}/convert`, {});
  const b = await post(request, `/api/quotations/${q.id}/convert`, {});
  expect(a.id).toBe(b.id);
  const f = await post(request, '/api/form22', {
    invoiceId: a.id,
    customerId: c.id,
    date: '2026-11-26',
    dueDate: null,
    templateId: null,
    data: {
      ...data,
      items: [],
      vehicle: {
        make: 'Make',
        model: 'Model',
        chassis: 'TESTVAN123456789',
        engineNumber: 'MOTOR123',
      },
    },
  });
  expect((await request.get(`/api/form22/${f.id}/pdf`)).status()).toBe(200);
  expect(
    (await request.post(`/api/form22/${f.id}/issue`, { data: {}, headers: { origin } })).status(),
  ).toBe(403);
});
test('edits, publishes and restores independent templates', async ({ page }) => {
  await login(page);
  await page.goto('/settings/templates');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByLabel('Template name', { exact: true }).fill('Browser template');
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  await expect(page.getByLabel('Accent color')).toBeVisible();
  await page.getByLabel('Document footer').fill('Browser custom footer');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.getByLabel('Content / variables').fill('Prepared for {{customer.name}}');
  await expect(page.locator('.builder-canvas')).toContainText('Prepared for Sample customer');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Template published', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  const card = page.locator('.template-card').filter({ hasText: 'Browser template' });
  await expect(card).toContainText('published');
  await card.getByRole('button', { name: 'Set default', exact: true }).click();
  await expect(card).toContainText('Default');
  await card.getByRole('button', { name: 'Versions', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Version 2');
});
test('enforces viewer permissions, deactivation and private uploads', async ({
  request,
  playwright,
}) => {
  await apiLogin(request);
  const user = await post(request, '/api/users', {
    name: 'QA Viewer',
    email: 'viewer@example.test',
    password,
    role: 'VIEWER',
    permissions: [],
    active: true,
  });
  const viewer = await playwright.request.newContext({ baseURL: origin });
  try {
    const csrf = (await (await viewer.get('/api/auth/csrf')).json()).csrfToken;
    await viewer.post('/api/auth/callback/credentials', {
      form: { csrfToken: csrf, email: user.email, password, json: 'true' },
    });
    expect((await viewer.post('/api/invoices', { data: {}, headers: { origin } })).status()).toBe(
      403,
    );
    expect((await viewer.get('/api/users')).status()).toBe(403);
    expect((await viewer.get('/api/whatsapp/status')).status()).toBe(403);
    expect((await viewer.get('/api/whatsapp/chats')).status()).toBe(403);
    expect(
      (await viewer.post('/api/whatsapp/connect', { data: {}, headers: { origin } })).status(),
    ).toBe(403);
    expect(
      (
        await viewer.post('/api/uploads', {
          headers: { origin },
          multipart: {
            file: {
              name: 'bad.png',
              mimeType: 'image/png',
              buffer: Buffer.from('<script>evil</script>'),
            },
          },
        })
      ).status(),
    ).toBe(403);
    await post(
      request,
      `/api/users/${user.id}`,
      { name: user.name, email: user.email, role: 'VIEWER', permissions: [], active: false },
      'PATCH',
    );
    expect((await viewer.get('/api/invoices')).status()).toBe(401);
  } finally {
    await viewer.dispose();
  }
});
test('rejects disguised uploads and supports global search', async ({ page }) => {
  await login(page);
  const bad = await page.request.post('/api/uploads', {
    headers: { origin },
    multipart: {
      file: {
        name: 'bad.png',
        mimeType: 'image/png',
        buffer: Buffer.from('<script>evil</script>'),
      },
    },
  });
  expect(bad.status()).toBe(400);
  await post(page.request, '/api/customers', {
    name: 'Search customer',
    email: 'search@example.test',
    gstin: '',
  });
  await page.getByLabel('Search workspace').fill('Search customer');
  await expect(page.locator('.search-results')).toContainText('Search customer');
});
test('supports mobile sidebar and edit / preview tabs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await expect(page.locator('.sidebar')).toBeInViewport();
  await page.locator('.sidebar').getByRole('link', { name: 'Invoices', exact: true }).click();
  await page.getByRole('link', { name: 'Create invoice', exact: true }).click();
  await page.getByRole('button', { name: 'Document preview', exact: true }).click();
  await expect(page.locator('.editor-preview')).toBeVisible();
  await expect(page.locator('.editor-form')).toBeHidden();
  await page.getByRole('button', { name: 'Edit details', exact: true }).click();
  await expect(page.locator('.editor-form')).toBeVisible();
  await page.screenshot({ path: 'artifacts/mobile-editor.png', fullPage: true });
});

test('paginates long documents live and produces multiple PDF pages', async ({ page }) => {
  await login(page);
  const customer = await post(page.request, '/api/customers', {
    name: 'Pagination customer',
    email: 'pagination@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = {
    name: customer.name,
    billingAddress: 'A long customer address\nSecond address line\nHyderabad, Telangana',
  };
  data.placeOfSupply = 'Telangana';
  data.items = Array.from({ length: 65 }, (_, i) => ({
    ...newLine(),
    name: `Detailed product ${i + 1}`,
    description: 'A detailed service description for pagination verification.',
    price: '100',
    taxRate: '18',
  }));
  const d = await post(page.request, '/api/invoices', {
    customerId: customer.id,
    date: '2026-11-26',
    dueDate: '2026-12-26',
    templateId: null,
    data,
  });
  await page.goto(`/invoices/${d.id}`);
  const preview = page.frameLocator('iframe[title="Paginated document preview"]');
  await expect
    .poll(async () => preview.locator('.pagedjs_page').count(), { timeout: 20000 })
    .toBeGreaterThan(1);
  await expect(page.getByRole('button', { name: 'Next preview page' })).toBeEnabled();
  const pdf = await page.request.get(`/api/invoices/${d.id}/pdf`);
  expect(pdf.status()).toBe(200);
  const parsedPDF = await PDFDocument.load(await pdf.body());
  expect(parsedPDF.getPageCount()).toBeGreaterThan(1);
  expect(parsedPDF.getPageCount()).toBe(await preview.locator('.pagedjs_page').count());
  await page.screenshot({ path: 'artifacts/editor-desktop.png', fullPage: true });
});

test('records and refunds a payment through the user interface', async ({ page }) => {
  await login(page);
  const c = await post(page.request, '/api/customers', {
    name: 'Payment UI customer',
    email: 'paymentui@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: c.name };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Payment UI product', price: '100', taxRate: '18' }];
  const d = await post(page.request, '/api/invoices', {
    customerId: c.id,
    date: '2026-11-26',
    dueDate: '2026-12-26',
    templateId: null,
    data,
  });
  await post(page.request, `/api/invoices/${d.id}/issue`, {});
  await page.goto(`/payments?customer=${c.id}&invoice=${d.id}`);
  const dialog = page.getByRole('dialog', { name: 'Record payment', exact: true });
  await expect(dialog.getByLabel('Payment amount', { exact: true })).toHaveValue('118.00');
  await dialog.getByLabel('Transaction reference').fill('UI-PAYMENT');
  await dialog.getByRole('button', { name: 'Record payment', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: 'UI-PAYMENT' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Payment actions', exact: true }).click();
  await row.getByRole('menuitem', { name: 'Refund', exact: true }).click();
  const refund = page.getByRole('dialog', { name: 'Refund payment', exact: true });
  await refund.getByLabel('Refund amount').fill('20');
  await refund.getByLabel('Reason', { exact: true }).fill('Customer partial refund');
  await refund.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByText('Payment updated', { exact: true })).toBeVisible();
  const updated = (await (await page.request.get(`/api/invoices/${d.id}`)).json()).data;
  expect(updated.balance).toBe('20.00');
  const credit = await post(page.request, '/api/credit-notes', {
    documentId: d.id,
    amount: '10',
    reason: 'Agreed customer adjustment',
    idempotencyKey: crypto.randomUUID(),
  });
  expect((await page.request.get(`/api/credit-notes/${credit.id}/pdf`)).status()).toBe(200);
  await page.goto('/invoices');
  await expect(page.getByRole('cell', { name: credit.number, exact: true })).toBeVisible();
});

test('embeds uploaded business assets consistently in previews and issued snapshots', async ({
  page,
}) => {
  await login(page);
  const upload = await page.request.post('/api/uploads', {
    headers: { origin },
    multipart: {
      file: {
        name: 'logo.png',
        mimeType: 'image/png',
        buffer: await sharp({
          create: {
            width: 2,
            height: 2,
            channels: 4,
            background: { r: 20, g: 45, b: 70, alpha: 1 },
          },
        })
          .png()
          .toBuffer(),
      },
    },
  });
  expect(upload.status()).toBe(201);
  const file = (await upload.json()).data;
  await post(
    page.request,
    '/api/settings/business',
    {
      name: 'QA Business',
      state: 'Telangana',
      billingAddress: 'Hyderabad',
      gstin: '36ABCDE1234F1Z5',
      logoId: file.id,
    },
    'PUT',
  );
  const bootstrap = (await (await page.request.get('/api/bootstrap')).json()).data;
  expect(bootstrap.business.logoData).toMatch(/^data:image\/png;base64,/);
  const customer = await post(page.request, '/api/customers', {
    name: 'Asset customer',
    email: 'asset@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: customer.name };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Asset test', price: '10' }];
  const draft = await post(page.request, '/api/invoices', {
    customerId: customer.id,
    date: '2026-11-26',
    dueDate: null,
    templateId: null,
    data,
  });
  const issued = await post(page.request, `/api/invoices/${draft.id}/issue`, {});
  expect(issued.snapshot.company.logoData).toBe(bootstrap.business.logoData);
  expect((await page.request.get(`/api/invoices/${draft.id}/pdf`)).status()).toBe(200);
});

test('searches all customer and product masters and replaces the initial empty line', async ({
  page,
}) => {
  await login(page);
  await post(page.request, '/api/customers', {
    name: 'Remote customer',
    email: 'remote@example.test',
    gstin: '',
  });
  await post(page.request, '/api/products', {
    name: 'Selected master product',
    sku: 'SEARCHSKU',
    price: '150',
    taxRate: '18',
    description: 'Master product description',
    hsn: '9983',
    unit: 'Nos',
    active: true,
  });
  await page.goto('/invoices/new');
  await page.getByLabel('Search customers', { exact: true }).fill('Remote customer');
  await expect(
    page
      .getByLabel('Select customer', { exact: true })
      .locator('option', { hasText: 'Remote customer' }),
  ).toHaveCount(1);
  await page
    .getByLabel('Select customer', { exact: true })
    .selectOption({ label: 'Remote customer' });
  await page.getByLabel('Search products', { exact: true }).fill('Selected master');
  await expect(
    page
      .getByLabel('Add from product master')
      .locator('option', { hasText: 'Selected master product' }),
  ).toHaveCount(1);
  await page
    .getByLabel('Add from product master')
    .selectOption({ label: 'Selected master product' });
  await expect(page.getByLabel('Product / service', { exact: true })).toHaveValue(
    'Selected master product',
  );
  await expect(page.getByLabel('Unit price', { exact: true })).toHaveValue('150');
  await page.getByLabel('SKU', { exact: true }).fill('SEARCHSKU2');
  await page.getByRole('button', { name: 'Save to product master', exact: true }).click();
  await expect(page.getByText('Product saved to master', { exact: true })).toBeVisible();
});

test('keeps edits made during a slow autosave and recovers them after refresh', async ({
  page,
}) => {
  await login(page);
  const c = await post(page.request, '/api/customers', {
    name: 'Autosave customer',
    email: 'autosave@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: c.name };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Original item', price: '10' }];
  const d = await post(page.request, '/api/invoices', {
    customerId: c.id,
    date: '2026-11-26',
    dueDate: null,
    templateId: null,
    data,
  });
  await page.goto(`/invoices/${d.id}`);
  let delayed = false;
  await page.route(`**/api/invoices/${d.id}`, async (route) => {
    if (route.request().method() === 'PATCH' && !delayed) {
      delayed = true;
      await new Promise((resolve) => setTimeout(resolve, 2300));
    }
    await route.continue();
  });
  const first = page.waitForRequest(
    (r) => r.url().endsWith(`/api/invoices/${d.id}`) && r.method() === 'PATCH',
  );
  await page.getByLabel('Product / service', { exact: true }).fill('First edit');
  await first;
  await page.getByLabel('Product / service', { exact: true }).fill('Latest edit during save');
  await expect
    .poll(
      async () => {
        const r = (await (await page.request.get(`/api/invoices/${d.id}`)).json()).data;
        return r.data.items[0].name;
      },
      { timeout: 15000 },
    )
    .toBe('Latest edit during save');
  await page.reload();
  await expect(page.getByLabel('Product / service', { exact: true })).toHaveValue(
    'Latest edit during save',
  );
});

test('applies general presentation settings to the workspace and new documents', async ({
  page,
}) => {
  await login(page);
  await page.goto('/settings/general');
  await page.getByLabel('Application name', { exact: true }).fill('Configured Document Desk');
  await page.getByLabel('Currency', { exact: true }).fill('USD');
  await page.getByLabel('Timezone', { exact: true }).fill('America/New_York');
  await page.getByLabel('Date format', { exact: true }).selectOption('yyyy-MM-dd');
  await page.getByLabel('Financial year begins', { exact: true }).selectOption('July');
  await page.getByLabel('Language', { exact: true }).fill('en-US');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(page.getByText('Settings saved', { exact: true })).toBeVisible();
  await expect(page.locator('.brand')).toContainText('Configured Document Desk');
  await expect(page.locator('.app-footer')).toContainText('America/New_York');
  await page.goto('/invoices/new');
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('USD');
});

test('exports filtered records and neutralizes spreadsheet formulas', async ({ request }) => {
  await apiLogin(request);
  const name = '  =SUM(1,2)';
  await post(request, '/api/customers', { name, email: 'formula@example.test', gstin: '' });
  const customers = await request.get('/api/exports?type=customers');
  expect(customers.status()).toBe(200);
  expect(customers.headers()['content-type']).toContain('text/csv');
  expect(await customers.text()).toContain('"\'  =SUM(1,2)"');
  const invoices = await request.get('/api/exports?type=invoices&status=ISSUED');
  expect(invoices.status()).toBe(200);
  expect(invoices.headers()['content-disposition']).toContain('attachment');
});

test('keeps navigation wheel scrolling independent and provides back links', async ({ page }) => {
  await login(page);
  await page.goto('/settings/business');
  await page.setViewportSize({ width: 1280, height: 500 });
  const nav = page.locator('.settings-nav');
  await expect(nav).toBeVisible();
  await nav.hover();
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 1000);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  expect(await nav.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.locator('.sidebar').hover();
  await page.mouse.wheel(0, 1000);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await page.getByRole('link', { name: 'Back to dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('switches invoice GST mode, persists zero tax and issues a non-GST PDF', async ({ page }) => {
  await login(page);
  const customer = await post(page.request, '/api/customers', {
    name: 'Non GST customer',
    email: '',
    active: true,
  });
  await page.goto('/invoices/new');
  await page.getByLabel('Select customer', { exact: true }).selectOption(customer.id);
  await page.getByLabel('Product / service', { exact: true }).fill('Non GST service');
  await page.getByLabel('Unit price', { exact: true }).fill('100');
  await page.getByLabel('Tax rate %', { exact: true }).fill('18');
  await page.getByLabel('GST treatment').selectOption('NON_GST');
  await expect(page.getByLabel('Tax rate %', { exact: true })).toHaveCount(0);
  await expect(page.locator('.totals-box')).not.toContainText('CGST');
  await expect(page.locator('.totals-box')).toContainText('100.00');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page).toHaveURL(/\/invoices\/(?!new)[^/]+$/);
  await page.reload();
  await expect(page.getByLabel('GST treatment')).toHaveValue('NON_GST');
  await page.getByLabel('GST treatment').selectOption('GST');
  await expect(page.getByLabel('Tax rate %', { exact: true })).toHaveValue('18');
  await expect(page.locator('.totals-box')).toContainText('118.00');
  await page.getByLabel('GST treatment').selectOption('NON_GST');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  const id = page.url().split('/').pop()!;
  await post(page.request, `/api/invoices/${id}/issue`, {});
  const pdf = await page.request.get(`/api/invoices/${id}/pdf`);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
});

test('links a test QR session, shares selected bills once, and exchanges chat attachments', async ({
  page,
}) => {
  await login(page);
  await page.locator('.sidebar').getByRole('link', { name: 'WhatsApp', exact: true }).click();
  await expect(page).toHaveURL(/\/whatsapp$/);
  await expect(
    page.getByRole('heading', { name: 'WhatsApp', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('.settings-nav')).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect WhatsApp', exact: true }).click();
  await expect(page.getByAltText('WhatsApp connection QR code')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Disconnect', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('button', { name: /Test customer/ }).click();
  await expect(page.getByLabel('WhatsApp messages')).toContainText('Hello from the test customer');
  await page.getByLabel('WhatsApp message', { exact: true }).fill('Thank you for your order');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Sent successfully');
  await expect(page.getByLabel('WhatsApp messages')).toContainText('Thank you for your order');
  await page.getByLabel('Attach WhatsApp files').setInputFiles({
    name: 'chat-attachment.png',
    mimeType: 'image/png',
    buffer: await sharp({ create: { width: 4, height: 4, channels: 3, background: '#112233' } })
      .png()
      .toBuffer(),
  });
  await expect(page.locator('.whatsapp-file')).toContainText('chat-attachment.png');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.whatsapp-file')).toHaveCount(0);
  await expect(page.getByLabel('WhatsApp messages')).toContainText('chat-attachment.png');
  const customer = await post(page.request, '/api/customers', {
    name: 'WhatsApp batch customer',
    email: '',
    phone: '919876543210',
    active: true,
  });
  const ids: string[] = [];
  for (let i = 0; i < 2; i++) {
    const data = emptyData();
    data.customer = { name: 'WhatsApp batch customer', phone: '919876543210' };
    data.items = [{ ...newLine(), name: `Shared service ${i}`, price: '100' }];
    data.gstMode = 'NON_GST';
    data.placeOfSupply = 'Telangana';
    const doc = await post(page.request, '/api/invoices', {
      kind: 'INVOICE',
      customerId: customer.id,
      date: '2026-11-27',
      dueDate: null,
      templateId: null,
      data,
    });
    await post(page.request, `/api/invoices/${doc.id}/issue`, {});
    ids.push(doc.id);
  }
  await page.goto('/invoices');
  await page.getByLabel('Search documents', { exact: true }).fill('WhatsApp batch customer');
  await expect(page.locator('tbody tr').filter({ hasText: 'WhatsApp batch customer' })).toHaveCount(
    2,
  );
  await page.getByLabel('Select bills on this page').check();
  await page.getByRole('button', { name: 'Share 2 bills', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('WhatsApp recipient')).toHaveValue('919876543210');
  await dialog.getByRole('button', { name: 'Send PDFs to WhatsApp', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Sent 3 of 3');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Clear 2 selected' })).toHaveCount(0);
  await page.goto(`/invoices/${ids[0]}`);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.goto('/quotations');
  await expect(page.getByLabel('Select bills on this page')).toBeVisible();
  await page.goto('/settings/whatsapp');
  await expect(page).toHaveURL(/\/whatsapp$/);
  await page.screenshot({ path: 'artifacts/whatsapp-inbox.png', fullPage: true });
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Connect WhatsApp', exact: true })).toBeVisible();
});

test('creates an SRK quotation from To address, purpose and amount without selecting a customer', async ({
  page,
}) => {
  await login(page);
  const { srkQuotationTemplate } = await import('../../src/config/srk-quotation');
  const template = await post(page.request, '/api/templates', {
    name: 'SRK Reference quotation QA',
    kind: 'QUOTATION',
    config: srkQuotationTemplate(),
  });
  await post(page.request, `/api/templates/${template.id}/publish`, {});
  await post(page.request, `/api/templates/${template.id}/default`, {});
  await page.goto('/quotations/new');
  await expect(page.getByLabel('Select customer', { exact: true })).toHaveCount(0);
  await page
    .getByLabel('To address', { exact: true })
    .fill('Container quotation customer\nPlot 10, Hyderabad\nTelangana 500043');
  await page.getByLabel('Purpose / description', { exact: true }).fill('HALF-CLOSED CONTAINER');
  await page.getByLabel('Amount (before GST)', { exact: true }).fill('70000');
  await expect(page.getByLabel('Quotation totals')).toContainText('82,600.00');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page).toHaveURL(/\/quotations\/(?!new)[^/]+$/);
  const id = page.url().split('/').pop()!;
  await page.reload();
  await expect(page.getByLabel('To address', { exact: true })).toHaveValue(
    'Container quotation customer\nPlot 10, Hyderabad\nTelangana 500043',
  );
  await expect(page.getByLabel('Purpose / description', { exact: true })).toHaveValue(
    'HALF-CLOSED CONTAINER',
  );
  await expect(page.getByLabel('Amount (before GST)', { exact: true })).toHaveValue('70000');
  const preview = page.frameLocator('iframe');
  await expect(preview.getByText('HALF-CLOSED CONTAINER', { exact: true })).toBeVisible();
  await expectReferenceFonts(page, preview);
  const quotationFooter = await preview.locator('.srk-footer').evaluate((el) => {
    const terms = el.querySelector('.srk-terms')!.getBoundingClientRect();
    const signature = el.querySelector('.srk-signature')!.getBoundingClientRect();
    return signature.left - terms.right;
  });
  expect(quotationFooter).toBeGreaterThan(0);
  await expect(preview.locator('.srk-draft')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/srk-quotation-editor.png', fullPage: true });
  await page.getByRole('button', { name: 'Issue document', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.locator('.save-status')).toContainText('Read only');
  await expect(page.getByLabel('Amount (before GST)', { exact: true })).toBeDisabled();
  const pdf = await page.request.get(`/api/quotations/${id}/pdf`);
  expect(pdf.ok()).toBeTruthy();
  expect(pdf.headers()['content-disposition']).toMatch(
    /filename="\d{2}-\d{2}-\d{4} - quotation\.pdf"/,
  );
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
  await page.goto('/quotations');
  await expect(page.getByRole('link', { name: /^[1-9][0-9]*$/ }).first()).toBeVisible();
});

test('enters reference invoice details and uses the same vehicle data in preview, PDF and print', async ({
  page,
}) => {
  await login(page);
  const { srkInvoiceTemplate } = await import('../../src/config/srk-quotation');
  const template = await post(page.request, '/api/templates', {
    name: 'SRK Invoice QA',
    kind: 'INVOICE',
    config: srkInvoiceTemplate(),
  });
  await post(page.request, `/api/templates/${template.id}/publish`, {});
  await post(page.request, `/api/templates/${template.id}/default`, {});
  await page.goto('/invoices/new');
  await expect(page.getByLabel('Select customer', { exact: true })).toHaveCount(0);
  await page
    .getByLabel('To address', { exact: true })
    .fill('DATTA\nRep.by MADHAV RAO\nHyderabad, Telangana');
  await page.getByLabel('Customer GSTIN (optional)', { exact: true }).fill('36DDLPA4640D1ZW');
  await page
    .getByLabel('Purpose / description', { exact: true })
    .fill('CLOSED CONTAINER ON BADADOST I5 TNDD-\nNON-AC-FSD BSVI-PH2 DIESEL');
  await page.getByLabel('Amount (before GST)', { exact: true }).fill('80000');
  await page.getByLabel('Chassis number', { exact: true }).fill('MB1AB42E9TRMV6165');
  await page.getByLabel('Engine number', { exact: true }).fill('MTH028701P');
  await expect(page.getByLabel('Invoice totals')).toContainText('94,400.00');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page).toHaveURL(/\/invoices\/(?!new)[^/]+$/);
  const id = page.url().split('/').pop()!;
  await page.reload();
  await expect(page.getByLabel('Chassis number', { exact: true })).toHaveValue('MB1AB42E9TRMV6165');
  await expect(page.getByLabel('Engine number', { exact: true })).toHaveValue('MTH028701P');
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('TAX INVOICE', { exact: true })).toBeVisible();
  await expect(frame.getByText('CHASSIS NO:-MB1AB42E9TRMV6165', { exact: true })).toBeVisible();
  await expect(frame.getByText('ENGINE NO:-MTH028701P', { exact: true })).toBeVisible();
  await expectReferenceFonts(page, frame);
  await expect(frame.locator('.pagedjs_page')).toHaveCount(1);
  const invoiceFooter = await frame.locator('.srk-footer').evaluate((el) => {
    const terms = el.querySelector('.srk-terms')!.getBoundingClientRect();
    const signature = el.querySelector('.srk-signature')!.getBoundingClientRect();
    return signature.left - terms.right;
  });
  expect(invoiceFooter).toBeGreaterThan(0);
  await expect(frame.locator('.srk-draft')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/srk-invoice-editor.png', fullPage: true });
  await page.getByRole('button', { name: 'Issue document', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.locator('.save-status')).toContainText('Read only');
  const pdf = await page.request.get(`/api/invoices/${id}/pdf`);
  expect(pdf.ok()).toBeTruthy();
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
  // A fast iframe must also work when it loads before the parent hydrates.
  let releaseHydration!: () => void;
  const hydration = new Promise<void>((resolve) => {
    releaseHydration = resolve;
  });
  const chunks = /\/_next\/static\/chunks\/.*\.js(?:\?.*)?$/;
  await page.route(chunks, async (route) => {
    await hydration;
    await route.continue();
  });
  await page.goto(`/print/invoices/${id}`, { waitUntil: 'commit' });
  const print = page.frameLocator('iframe');
  try {
    await expect(print.locator('html')).toHaveAttribute('data-pager-ready', 'true');
    await expect(print.locator('.pagedjs_page')).toHaveCount(0);
  } finally {
    releaseHydration();
    await page.unrouteAll({ behavior: 'wait' });
  }
  await expect(print.getByText('TAX INVOICE', { exact: true })).toBeVisible();
  await expect(print.getByText('ENGINE NO:-MTH028701P', { exact: true })).toBeVisible();
  await expect(print.locator('.pagedjs_page')).toHaveCount(1);
  await expectReferenceFonts(page, print);
});

test('supports editable automatic numbers and prints only full-size invoice pages in GST and non-GST modes', async ({
  page,
}) => {
  await login(page);
  await page.goto('/invoices/new');
  const number = page.getByLabel('Invoice number', { exact: true });
  await expect(number).toHaveValue(/^[1-9][0-9]*$/);
  await expect(page.getByLabel('GST treatment', { exact: true })).toBeVisible();
  await page
    .getByLabel('To address', { exact: true })
    .fill('Print regression customer\nHyderabad, Telangana');
  await page.getByLabel('Purpose / description', { exact: true }).fill('HALF-CLOSED CONTAINER');
  await page.getByLabel('Amount (before GST)', { exact: true }).fill('60000');
  await expect(page.getByLabel('Invoice totals')).toContainText('70,800.00');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page).toHaveURL(/\/invoices\/(?!new)[^/]+$/);
  const id = page.url().split('/').pop()!;
  await expect(number).toHaveValue(/^[1-9][0-9]*$/);
  await page.getByRole('button', { name: 'Edit number', exact: true }).click();
  await number.fill('215');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page.locator('.save-status')).toContainText('All changes saved');
  await page.reload();
  await expect(number).toHaveValue('215');
  const preview = page.frameLocator('iframe');
  await expect(preview.getByText('SGST @ 9%', { exact: true })).toBeVisible();
  await expect(preview.locator('.pagedjs_page')).toHaveCount(1);
  const alignment = await page.locator('iframe').evaluate((iframe) => {
    const doc = (iframe as HTMLIFrameElement).contentDocument!;
    const text = (node: Element) => {
      const range = doc.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const sgst = text(doc.querySelector('[data-tax="SGST"] .tax-label')!);
    const cgst = text(doc.querySelector('[data-tax="CGST"] .tax-label')!);
    const amounts = [
      '[data-tax="SGST"] .rupees',
      '[data-tax="CGST"] .rupees',
      '.grand .rupees span',
    ].map((selector) => text(doc.querySelector(selector)!).right);
    return {
      labels: Math.abs(sgst.right - cgst.right),
      amounts: Math.max(...amounts) - Math.min(...amounts),
    };
  });
  expect(alignment.labels).toBeLessThan(1);
  expect(alignment.amounts).toBeLessThan(1);
  // Reproduce the user's native Ctrl/Cmd+P path, including an editor-only error.
  await page.evaluate(() => {
    const error = document.createElement('div');
    error.className = 'error-box';
    error.textContent = 'EDITOR_ONLY_VALIDATION_ERROR';
    document.querySelector('.page-content')!.prepend(error);
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
      document.documentElement.dataset.printCalled = 'true';
    };
  });
  await page.keyboard.press('Control+p');
  await expect(page.locator('html')).toHaveAttribute('data-print-called', 'true');
  await page.emulateMedia({ media: 'print' });
  const root = page.locator('#srk-document-print');
  await expect(root).toBeVisible();
  await expect(root.locator('.pagedjs_page')).toHaveCount(1);
  await expect(root.getByText('215', { exact: false })).toBeVisible();
  await expect(page.getByText('EDITOR_ONLY_VALIDATION_ERROR', { exact: true })).toBeHidden();
  expect(
    await root.locator('.pagedjs_page').evaluate((el) => el.getBoundingClientRect().width),
  ).toBeCloseTo(816, 0);
  const gstPrint = await page.pdf({
    path: 'artifacts/native-invoice-gst.pdf',
    preferCSSPageSize: true,
    printBackground: true,
  });
  expect((await PDFDocument.load(gstPrint)).getPageCount()).toBe(1);
  expect(gstPrint.subarray(0, 4).toString()).toBe('%PDF');
  await page.emulateMedia({ media: 'screen' });
  await page.getByLabel('GST treatment', { exact: true }).selectOption('NON_GST');
  await expect(page.getByLabel('Invoice totals')).toContainText('60,000.00');
  await expect(page.getByLabel('Invoice totals')).not.toContainText('SGST');
  await expect(page.getByLabel('Invoice totals')).not.toContainText('CGST');
  await expect(preview.getByText('NON-GST INVOICE', { exact: true })).toBeVisible();
  await expect(preview.locator('[data-tax="SGST"], [data-tax="CGST"]')).toHaveCount(0);
  await expect(preview.getByText('70,800', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+p');
  await page.emulateMedia({ media: 'print' });
  await expect(root).not.toContainText('SGST @');
  await expect(root).not.toContainText('CGST @');
  const nonGSTPrint = await page.pdf({
    path: 'artifacts/native-invoice-non-gst.pdf',
    preferCSSPageSize: true,
    printBackground: true,
  });
  expect((await PDFDocument.load(nonGSTPrint)).getPageCount()).toBe(1);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(page.locator('.save-status')).toContainText('All changes saved');
  await page.reload();
  await expect(page.getByLabel('GST treatment', { exact: true })).toHaveValue('NON_GST');
  expect(Number((await (await page.request.get(`/api/invoices/${id}`)).json()).data.total)).toBe(
    60000,
  );
  await page.getByLabel('GST treatment', { exact: true }).selectOption('GST');
  await expect(page.getByLabel('Invoice totals')).toContainText('70,800.00');
  await expect(preview.getByText('SGST @ 9%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use automatic number', exact: true }).click();
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect(number).toHaveValue(/^[1-9][0-9]*$/);
});

test('selects an invoice and automatically saves the matching Form 22 with the required filename', async ({
  page,
}) => {
  await login(page);
  const c = await post(page.request, '/api/customers', {
    name: 'Invoice-linked Form customer',
    email: 'form-source@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: c.name, billingAddress: 'Plot 21, Hyderabad' };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Half closed container', price: '60000', taxRate: '18' }];
  data.vehicle = {
    chassis: 'TESTVAN22221',
    engineNumber: 'ENGFORM21',
    make: 'Test make',
    model: 'Test model',
  };
  const invoice = await post(page.request, '/api/invoices', {
    receivedDate: '2026-11-01',
    customerId: c.id,
    date: '2026-11-27',
    dueDate: null,
    templateId: null,
    data,
  });
  expect(invoice.number).toMatch(/^[1-9][0-9]*$/);
  const invoicePDF = await page.request.get(`/api/invoices/${invoice.id}/pdf`);
  expect(invoicePDF.headers()['content-disposition']).toBe(
    `attachment; filename="${invoice.number}-QA Business.pdf"`,
  );
  await page.goto('/form22/new');
  await page.getByLabel('Search invoices', { exact: true }).fill('Invoice-linked Form customer');
  await expect(
    page
      .getByLabel('Select invoice', { exact: true })
      .locator('option', { hasText: invoice.number }),
  ).toHaveCount(1);
  await page.getByLabel('Select invoice', { exact: true }).selectOption(invoice.id);
  await expect(page.getByText('TESTVAN22221', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create & save Form 22', exact: true }).click();
  await expect(page).toHaveURL(/\/form22\/(?!new)[^/]+$/);
  const id = page.url().split('/').pop()!;
  await expect(page.getByLabel('Engine Number', { exact: true })).toHaveValue('ENGFORM21');
  await expect(page.getByLabel('Chassis', { exact: true })).toHaveValue('TESTVAN22221');
  await page.reload();
  await expect(page.getByLabel('Engine Number', { exact: true })).toHaveValue('ENGFORM21');
  const form = (await (await page.request.get(`/api/form22/${id}`)).json()).data;
  expect(form.invoiceId).toBe(invoice.id);
  expect(form.data.items[0].name).toBe('Half closed container');
  expect((await post(page.request, '/api/form22', { invoiceId: invoice.id })).id).toBe(id);
  const pdf = await page.request.get(`/api/form22/${id}/pdf`);
  expect(pdf.ok()).toBeTruthy();
  expect(pdf.headers()['content-disposition']).toBe(
    `attachment; filename="${invoice.number}- FORM 22A.pdf"`,
  );
  await writeFile('artifacts/form22-from-invoice.pdf', await pdf.body());
  const preview = page.frameLocator('iframe');
  await expect(preview.locator('.pagedjs_pages')).not.toContainText('DRAFT');
  await page.screenshot({ path: 'artifacts/form22-from-invoice.png', fullPage: true });
});

test('paginates invoices, quotations and Form 22 with row counts, numbered pages and first/last controls', async ({
  page,
}) => {
  await login(page);
  const c = await post(page.request, '/api/customers', {
    name: 'Pagination customer',
    email: 'pagination@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: c.name };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Pagination work', price: '100' }];
  for (let i = 0; i < 12; i++) {
    const input = { customerId: c.id, date: '2026-11-27', dueDate: null, templateId: null, data };
    const invoice = await post(page.request, '/api/invoices', input);
    await post(page.request, '/api/quotations', input);
    await post(page.request, '/api/form22', { invoiceId: invoice.id });
  }
  for (const sectionName of ['invoices', 'quotations', 'form22']) {
    await page.goto(`/${sectionName}`);
    await page.getByLabel('Rows per page', { exact: true }).selectOption('10');
    const nav = page.getByRole('navigation', { name: 'Document pages', exact: true });
    await expect(nav.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.locator('.data-table').first().locator('tbody tr')).toHaveCount(10);
    await nav.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Page 2', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await nav.getByRole('button', { name: 'Previous page', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await nav.getByRole('button', { name: 'Last page', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Next page', exact: true })).toBeDisabled();
    await nav.getByRole('button', { name: 'First page', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Previous page', exact: true })).toBeDisabled();
    await expect(page.locator('.badge-draft').first()).toHaveText('saved');
    await page.screenshot({ path: `artifacts/${sectionName}-pagination.png`, fullPage: true });
    await page.setViewportSize({ width: 375, height: 812 });
    const fits = await nav.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 && rect.right <= innerWidth;
    });
    expect(fits).toBe(true);
    await page.screenshot({
      path: `artifacts/${sectionName}-pagination-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
});

test('generates the supplied Form 22 A layout from invoice details and separately recorded vehicle dates', async ({
  page,
}) => {
  await login(page);
  const { srkForm22Template } = await import('../../src/config/srk-form22');
  const template = await post(page.request, '/api/templates', {
    name: 'Reference Form 22 A QA',
    kind: 'FORM22',
    config: srkForm22Template(),
  });
  await post(page.request, `/api/templates/${template.id}/publish`, {});
  await post(page.request, `/api/templates/${template.id}/default`, {});
  const customer = await post(page.request, '/api/customers', {
    name: 'Form 22 A reference customer',
    email: 'form22a@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: customer.name };
  data.placeOfSupply = 'Telangana';
  data.invoiceNumberMode = 'MANUAL';
  data.items = [
    {
      ...newLine(),
      name: 'CLOSED CONTAINER',
      description: 'ON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
      price: '30000',
      taxRate: '18',
    },
  ];
  data.vehicle = { chassis: 'MB1AB42E6TRKX3080', engineNumber: 'KTH035751P' };
  const invoice = await post(page.request, '/api/invoices', {
    number: '61',
    customerId: customer.id,
    date: '2026-11-26',
    dueDate: null,
    templateId: null,
    data,
  });
  const issued = await post(page.request, `/api/invoices/${invoice.id}/issue`, {});
  await page.goto('/form22/new');
  await page.getByLabel('Search invoices', { exact: true }).fill(customer.name);
  await page.getByLabel('Select invoice', { exact: true }).selectOption(invoice.id);
  await expect(
    page.getByRole('button', { name: 'Create & save Form 22', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText('Complete these invoice details first:', { exact: false }),
  ).toContainText('vehicle received date');
  await page.getByRole('link', { name: 'Open invoice 61', exact: true }).click();
  const received = page.getByLabel('Vehicle received date', { exact: true });
  await expect(received).toBeEnabled();
  await received.fill('2026-07-28');
  const saved = page.waitForResponse(
    (r) => r.url().endsWith(`/api/invoices/${invoice.id}/vehicle-dates`) && r.ok(),
  );
  await page.getByRole('button', { name: 'Save vehicle dates', exact: true }).click();
  await saved;
  const preserved = (await (await page.request.get(`/api/invoices/${invoice.id}`)).json()).data;
  expect(preserved.snapshot.renderedBody).toBe(issued.snapshot.renderedBody);
  expect(preserved.number).toBe('61');
  await page.goto('/form22/new');
  await page.getByLabel('Search invoices', { exact: true }).fill(customer.name);
  await page.getByLabel('Select invoice', { exact: true }).selectOption(invoice.id);
  await expect(
    page.getByRole('button', { name: 'Create & save Form 22', exact: true }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Create & save Form 22', exact: true }).click();
  await expect(page).toHaveURL(/\/form22\/(?!new)[^/]+$/);
  const id = page.url().split('/').pop()!;
  const preview = page.frameLocator('iframe[title="Paginated document preview"]');
  await expect(preview.getByText('FORM NO. 22 - A', { exact: true })).toBeVisible();
  await expect(preview.locator('.form22a-purpose-spec')).toHaveText(
    'ON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
  );
  await expect(preview.locator('.form22a-identifiers')).toContainText('MB1AB42E6TRKX3080');
  await expect(preview.locator('.form22a-identifiers')).toContainText('KTH035751P');
  await expect(preview.locator('.form22a-received')).toContainText('28-07-2026');
  await expect(preview.locator('.form22a-delivered')).toContainText('26-11-2026');
  await expect(preview.locator('.form22a-date')).toContainText('26-11-2026');
  await expect(preview.locator('.pagedjs_page')).toHaveCount(1);
  await expect(preview.locator('.doc-watermark')).toHaveCount(0);
  await expectReferenceFonts(page, preview);
  const pdf = await page.request.get(`/api/form22/${id}/pdf`);
  expect(pdf.ok()).toBeTruthy();
  expect(pdf.headers()['content-disposition']).toBe('attachment; filename="61- FORM 22A.pdf"');
  await writeFile('artifacts/form22a-61-reference.pdf', await pdf.body());
  await page.screenshot({ path: 'artifacts/form22a-reference-editor.png', fullPage: true });
  const refreshed = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Refresh from invoice', exact: true }).click();
  await refreshed;
  expect(page.url().split('/').pop()).toBe(id);
  await expect(preview.locator('.form22a-received')).toContainText('28-07-2026');
  await page.goto(`/print/form22/${id}`);
  const print = page.frameLocator('iframe');
  await expect(print.locator('.form22a-received')).toContainText('28-07-2026');
  await expect(print.locator('.pagedjs_page')).toHaveCount(1);
  await expectReferenceFonts(page, print);
  const secondData = {
    ...data,
    invoiceNumberMode: 'AUTO',
    vehicle: { chassis: 'TESTVAN62223', engineNumber: 'ENG62223' },
    items: [
      {
        ...newLine(),
        name: 'HALF CLOSED CONTAINER',
        description: 'ON A DIFFERENT VEHICLE',
        price: '60000',
      },
    ],
  };
  const second = await post(page.request, '/api/invoices', {
    customerId: customer.id,
    date: '2026-11-27',
    receivedDate: '2026-08-01',
    deliveryDate: '2026-11-25',
    dueDate: null,
    templateId: null,
    data: secondData,
  });
  const secondForm = await post(page.request, '/api/form22', { invoiceId: second.id });
  await page.goto(`/form22/${secondForm.id}`);
  const other = page.frameLocator('iframe[title="Paginated document preview"]');
  await expect(other.locator('.form22a-identifiers')).toContainText('ENG62223');
  await expect(other.locator('.form22a-identifiers')).not.toContainText('KTH035751P');
  await expect(other.locator('.form22a-delivered')).toContainText('25-11-2026');
});

test('keeps row action menus fully visible for one row, multiple rows and small screens', async ({
  page,
}) => {
  await login(page);
  const customer = await post(page.request, '/api/customers', {
    name: 'Action menu visibility customer',
    email: 'action-menu@example.test',
    gstin: '',
  });
  const data = emptyData();
  data.customer = { name: customer.name };
  data.placeOfSupply = 'Telangana';
  data.items = [{ ...newLine(), name: 'Container work', price: '100', taxRate: '18' }];
  data.vehicle = { chassis: 'TESTVAN55555', engineNumber: 'ENGINE55555' };
  const input = {
    customerId: customer.id,
    date: '2026-11-27',
    dueDate: null,
    templateId: null,
    receivedDate: '2026-07-28',
    data,
  };
  const invoice = await post(page.request, '/api/invoices', input);
  await post(page.request, `/api/invoices/${invoice.id}/issue`, {});
  await post(page.request, '/api/quotations', input);
  await post(page.request, '/api/form22', { invoiceId: invoice.id });
  await post(page.request, '/api/payments', {
    customerId: customer.id,
    date: '2026-11-27',
    amount: '30',
    method: 'Cash',
    reference: 'ACTION-MENU-PAYMENT',
    currency: 'INR',
    notes: '',
    confirmAdvance: false,
    idempotencyKey: crypto.randomUUID(),
    allocations: [{ documentId: invoice.id, amount: '30' }],
  });
  async function visibleOptions(label: string) {
    const menu = page.getByRole('menu', { name: label, exact: true });
    await expect(menu).toBeVisible();
    const visible = await menu.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const actions = Array.from(el.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      return (
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight &&
        actions.every((action) => {
          const r = action.getBoundingClientRect();
          return (
            r.top >= box.top &&
            r.bottom <= box.bottom &&
            el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          );
        })
      );
    });
    expect(visible).toBe(true);
    return menu;
  }
  for (const moduleName of ['invoices', 'quotations', 'form22', 'payments']) {
    await page.goto(`/${moduleName}?search=${encodeURIComponent(customer.name)}`);
    const label = moduleName === 'payments' ? 'Payment actions' : 'Document actions';
    const trigger = page.getByRole('button', { name: label, exact: true }).first();
    await trigger.click();
    const menu = await visibleOptions(label);
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem').last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await visibleOptions(label);
    // Full-page capture resizes the browser viewport and can dismiss native
    // popovers on Linux. Capture the viewport whose visible options we tested.
    await page.screenshot({ path: `artifacts/${moduleName}-single-row-menu.png`, fullPage: false });
    await expect(menu).toBeVisible();
    if (moduleName === 'invoices') {
      await menu.getByRole('menuitem', { name: 'Share', exact: true }).click();
      await expect(
        page.getByRole('dialog', { name: 'Share through WhatsApp', exact: true }),
      ).toBeVisible();
      await expect(menu).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } else {
      await page.keyboard.press('Escape');
    }
    await page.setViewportSize({ width: 375, height: 700 });
    await trigger.click();
    await visibleOptions(label);
    await page.screenshot({
      path: `artifacts/${moduleName}-single-row-menu-mobile.png`,
      fullPage: false,
    });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  for (let i = 0; i < 11; i++) await post(page.request, '/api/invoices', input);
  await page.goto(`/invoices?search=${encodeURIComponent(customer.name)}`);
  await expect(page.locator('.data-table').first().locator('tbody tr')).toHaveCount(12);
  await page.getByRole('button', { name: 'Document actions', exact: true }).last().click();
  const menu = await visibleOptions('Document actions');
  await expect(
    menu.getByRole('menuitem', { name: 'Create credit note', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'artifacts/invoices-last-row-menu.png', fullPage: false });
  await page.keyboard.press('Escape');
  await page.goto('/settings/customers');
  await expect(page.locator('.table-scroll').first()).toBeVisible();
  expect(
    await page
      .locator('.table-scroll')
      .first()
      .evaluate((el) => el.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(400);
});
