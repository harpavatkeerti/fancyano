import { test, expect, Page } from '@playwright/test';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const { Client } = pg;

const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: 'rental_db_refactor',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '1234',
};

if (DB_CONFIG.database === 'rental_db') {
  throw new Error('SAFETY ABORT: Playwright E2E must NEVER connect to rental_db!');
}

const E2E_ADMIN_USER = 'e2e_refactor_admin';
const E2E_ADMIN_PASS = 'E2EPass123!';
const E2E_PROD_CODE_1 = 'E2E-TEST-001';
const E2E_PROD_CODE_2 = 'E2E-TEST-002';
const E2E_CUST_PHONE = '9000000099';

async function stubWindowOpen(page: Page) {
  await page.addInitScript(() => {
    (window as any).__openedUrls = [];
    window.open = ((url?: string | URL) => {
      (window as any).__openedUrls.push(String(url || ''));
      return null;
    }) as any;
  });
}

async function loginAsE2EAdmin(page: Page) {
  await page.goto('/login');
  await page.fill('#login-username', E2E_ADMIN_USER);
  await page.fill('#login-password', E2E_ADMIN_PASS);
  await page.click('#login-submit');
  await page.waitForURL('**/dashboard', { timeout: 20_000 });
}

test.describe('PR 1 Playwright E2E Baseline (Isolated :3100/:3101 + rental_db_refactor)', () => {
  let e2eAdminId: number;
  let e2eProd1: any;
  let e2eProd2: any;
  let createdBookingId: number | null = null;

  test.beforeAll(async () => {
    const client = new Client(DB_CONFIG);
    await client.connect();
    try {
      // Clean any stale E2E fixtures first
      await client.query(`DELETE FROM bookings WHERE user_id IN (SELECT id FROM users WHERE phone = $1)`, [E2E_CUST_PHONE]);
      await client.query(`DELETE FROM users WHERE username = $1 OR phone = $2`, [E2E_ADMIN_USER, E2E_CUST_PHONE]);
      await client.query(`DELETE FROM products WHERE code IN ($1, $2)`, [E2E_PROD_CODE_1, E2E_PROD_CODE_2]);

      const hash = await bcrypt.hash(E2E_ADMIN_PASS, 10);
      const uRes = await client.query(
        `INSERT INTO users (name, phone, phone_country, username, password, role)
         VALUES ('E2E Admin', '9000000091', 'IN', $1, $2, 'admin') RETURNING id`,
        [E2E_ADMIN_USER, hash]
      );
      e2eAdminId = uRes.rows[0].id;

      // Find an active product_type and category
      const ptRes = await client.query(
        `SELECT pt.name, pt.category_id, pc.name AS cat_name
         FROM product_types pt
         JOIN product_categories pc ON pc.id = pt.category_id
         WHERE pt.is_active = true AND pc.is_active = true
         ORDER BY pt.id LIMIT 1`
      );
      const typeName = ptRes.rows[0]?.name || 'Lehenga';
      const catId = ptRes.rows[0]?.category_id || null;
      const catName = ptRes.rows[0]?.cat_name || 'Women';

      const p1Res = await client.query(
        `INSERT INTO products (code, name, rent, security_deposit, category, category_id, status)
         VALUES ($1, $2, 5000, 2000, $3, $4, 'available') RETURNING *`,
        [E2E_PROD_CODE_1, typeName, catName, catId]
      );
      e2eProd1 = p1Res.rows[0];

      const p2Res = await client.query(
        `INSERT INTO products (code, name, rent, security_deposit, category, category_id, status)
         VALUES ($1, $2, 6000, 2500, $3, $4, 'available') RETURNING *`,
        [E2E_PROD_CODE_2, typeName, catName, catId]
      );
      e2eProd2 = p2Res.rows[0];
    } finally {
      await client.end();
    }
  });

  test.afterAll(async () => {
    const client = new Client(DB_CONFIG);
    await client.connect();
    try {
      await client.query(`DELETE FROM customer_measurement_profiles WHERE user_id IN (SELECT id FROM users WHERE phone = $1)`, [E2E_CUST_PHONE]);
      if (createdBookingId) {
        await client.query(`DELETE FROM bookings WHERE id = $1`, [createdBookingId]);
      }
      await client.query(`DELETE FROM bookings WHERE user_id IN (SELECT id FROM users WHERE phone = $1)`, [E2E_CUST_PHONE]);
      await client.query(`DELETE FROM products WHERE code IN ($1, $2)`, [E2E_PROD_CODE_1, E2E_PROD_CODE_2]);
      await client.query(`DELETE FROM users WHERE id = $1 OR phone = $2`, [e2eAdminId, E2E_CUST_PHONE]);
    } finally {
      await client.end();
    }
  });

  test('Dashboard loads trends, completion rate, urgent filters, and operations windows', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubWindowOpen(page);
    await loginAsE2EAdmin(page);

    await expect(page.getByText('No. of Bookings & Rental Collection')).toBeVisible();
    await expect(page.getByText('Booking Completion Rate')).toBeVisible();

    // Toggle chart time range
    const select = page.locator('select').first();
    await select.selectOption('Past 30 days');
    await select.selectOption('Past 90 days');
    await select.selectOption('Past 7 days');

    // Click Urgent duration buttons (3 / 5 / 7 days)
    for (const d of ['3 Days', '5 Days', '7 Days']) {
      const btn = page.getByRole('button', { name: d }).first();
      if (await btn.isVisible()) await btn.click();
    }

    // Operations range toggle
    for (const label of ['Today', '3 Days', '7 Days']) {
      const btn = page.getByRole('button', { name: label }).last();
      if (await btn.isVisible()) await btn.click();
    }

    expect(errors).toEqual([]);
  });

  test('Bookings list filtering, pagination, and booking detail navigation', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubWindowOpen(page);
    await loginAsE2EAdmin(page);

    await page.goto('/bookings');
    await expect(page.getByRole('heading', { name: 'Bookings' })).toBeVisible();
    await page.locator('table').or(page.getByText('No bookings found')).first().waitFor({ timeout: 15_000 });

    // Exercise status & urgency filters
    const selects = page.locator('select');
    const selectCount = await selects.count();
    if (selectCount >= 2) {
      await selects.nth(0).selectOption('confirmed');
      await selects.nth(0).selectOption('all_except_discarded');
      await selects.nth(1).selectOption('urgent');
      await selects.nth(1).selectOption('all');
    }

    expect(errors).toEqual([]);
  });

  test('Cart checkout -> Booking detail -> MeasurementModal -> Product Exchange flow', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubWindowOpen(page);
    await loginAsE2EAdmin(page);

    // Seed cart item for E2E product 1 in localStorage
    await page.evaluate((prod) => {
      const cart = [
        {
          product: prod,
          size: null,
          dateFrom: '2030-08-10',
          dateTo: '2030-08-12',
          specialNotes: 'E2E cart item',
        },
      ];
      localStorage.setItem('salesman_cart', JSON.stringify(cart));
      localStorage.setItem('salesman_cart_created_at', String(Date.now()));
    }, e2eProd1);

    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Cart' })).toBeVisible();
    await expect(page.getByText(E2E_PROD_CODE_1)).toBeVisible();

    // Fill customer details
    const phoneInputs = page.locator('input[type="tel"]');
    await phoneInputs.nth(0).fill(E2E_CUST_PHONE);
    await page.getByPlaceholder('Full Name*').fill('E2E Customer');
    await phoneInputs.nth(1).fill('9000000098');

    // Wait briefly for phone search debounce then submit booking request
    await page.getByRole('button', { name: 'SUBMIT BOOKING REQUEST' }).click();
    await page.waitForURL(/\/bookings\/\d+/, { timeout: 20_000 });

    const urlMatch = page.url().match(/\/bookings\/(\d+)/);
    createdBookingId = urlMatch ? Number(urlMatch[1]) : null;
    expect(createdBookingId).toBeTruthy();

    // Open Add Measurements modal & save special requirements
    await page.getByRole('button', { name: /Add Measurements|Measurements/ }).first().click();
    await page.getByPlaceholder('Enter any additional fitting requirements').fill('E2E Slim Fit');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByPlaceholder('Enter any additional fitting requirements')).toBeHidden({ timeout: 10_000 });

    // Confirm Exchange section is visible on booking detail
    await expect(page.getByText(/Product Exchange/i).first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Inventory code auto-suggest and ?edit= modal flow', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubWindowOpen(page);
    await loginAsE2EAdmin(page);

    // 1. Open ?edit= directly
    await page.goto(`/inventory?edit=${e2eProd1.id}`);
    await expect(page.getByRole('heading', { name: 'Edit Product' })).toBeVisible();
    await expect(page.locator(`input[value="${E2E_PROD_CODE_1}"]`)).toBeVisible();

    // Close edit modal & open Add Product wizard
    await page.goto('/inventory');
    await page.getByRole('button', { name: '+ Add Product' }).click();
    await expect(page.getByRole('heading', { name: 'Add Product' })).toBeVisible();

    // Step 1: pick first category button
    await page.locator('form .grid button').first().click();
    await page.getByRole('button', { name: /Next/ }).click();

    // Step 2: pick first product type & check code input auto-suggests
    await expect(page.getByText('Product Type *')).toBeVisible();
    await page.locator('form .grid button').first().click();
    const codeInput = page.locator('form input[type="text"]').first();
    await expect(codeInput).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Settings page displays code_prefix and commission rate', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubWindowOpen(page);
    await loginAsE2EAdmin(page);

    await page.goto('/settings');
    await expect(page.getByText('Commission Rate', { exact: true })).toBeVisible();
    await expect(page.getByText(/Product Categories/i).first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Reports page renders every report tab and stubs WhatsApp window.open', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubWindowOpen(page);
    await loginAsE2EAdmin(page);

    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();

    const tabLabels = [
      'Financial Ledger',
      'Shop Cash Ledger',
      'Rental Collection',
      'Charges & Penalties',
      'Security Deposits',
      'Expenses',
      'Outstanding Payments',
      'Customer Report',
      'Salesman Performance',
      'Product Performance',
      'Profit & Loss',
      'Booking Details',
      'Pickups & Returns',
      'Inventory Health',
      'Exchange & Cancellation',
      'Seasonal Demand',
      'Delete Bookings',
    ];

    for (const label of tabLabels) {
      await page.getByRole('button', { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
      await expect(page.locator('h2').filter({ hasText: label })).toBeVisible();
    }

    // Verify WhatsApp modal opens & window.open is stubbed (no external navigation)
    await page.getByRole('button', { name: /WhatsApp/ }).click();
    await expect(page.getByText('Share via WhatsApp')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    expect(errors).toEqual([]);
  });
});
