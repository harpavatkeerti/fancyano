/**
 * checkInvarianceGuard.js
 *
 * Mechanical enforcement of refactoring ground rules:
 *   1. backend/src/goldenCharacterization.test.js is frozen at PR #1 (60ba0c8) SHA-256.
 *   2. Route handlers (Layer 3, except legacy auth.js) must not import database/connection.
 *   3. No duplicate numeric migration prefixes in backend/src/database/migrations/.
 *   4. backend/.env (if present) keeps SMTP credentials cleared.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '../..');
const BACKEND_DIR = path.resolve(__dirname, '..');
const GOLDEN_PATH = path.join(BACKEND_DIR, 'src/goldenCharacterization.test.js');
const FROZEN_GOLDEN_SHA256 = '7dbe54c6f869c337f181d836eabc253000f601c8e515ae2a5d7a04f15dd29cd7';

const LEGACY_DB_ROUTE_ALLOWLIST = new Set(['auth.js', 'health.js']);
const LEGACY_DUPLICATE_MIGRATIONS = new Map([
  ['011', new Set(['011_add_date_change_charge_type.sql', '011_complaint_notes.sql'])],
  [
    '018',
    new Set([
      '018_fix_rent_column.sql',
      '018_fix_security_deposit.sql',
      '018_products_rent_integer.sql',
      '018_remove_deprecated_fields.sql',
    ]),
  ],
  ['030', new Set(['030_add_vendor_phone_country.sql', '030_backfill_pickup_return_timestamps.sql'])],
]);

function runInvarianceChecks() {
  const failures = [];

  // 1. Frozen golden characterization contract
  if (!fs.existsSync(GOLDEN_PATH)) {
    failures.push('Missing backend/src/goldenCharacterization.test.js');
  } else {
    const content = fs.readFileSync(GOLDEN_PATH);
    const actualHash = crypto.createHash('sha256').update(content).digest('hex');
    if (actualHash !== FROZEN_GOLDEN_SHA256) {
      failures.push(
        `Frozen contract modified: backend/src/goldenCharacterization.test.js SHA-256 is ${actualHash}, expected ${FROZEN_GOLDEN_SHA256}. Keep PR #1 assertions immutable and put new PR tests in separate files.`
      );
    }
  }

  // 2. Layer 3 separation: route files (except allowlisted legacy files) must not import database/connection
  const routesDir = path.join(BACKEND_DIR, 'src/routes');
  const routeFiles = fs.readdirSync(routesDir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));
  for (const file of routeFiles) {
    if (LEGACY_DB_ROUTE_ALLOWLIST.has(file)) continue;
    const src = fs.readFileSync(path.join(routesDir, file), 'utf8');
    if (src.includes('database/connection')) {
      failures.push(`Layer 3 violation: routes/${file} imports database/connection directly`);
    }
  }

  // 3. Unique numeric migration prefixes (blocking any new duplicates, including pre-existing prefixes)
  const migrationsDir = path.join(BACKEND_DIR, 'src/database/migrations');
  const prefixes = new Map();
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'))) {
    const m = file.match(/^(\d+)_/);
    if (!m) continue;
    const prefix = m[1];
    const allowedSet = LEGACY_DUPLICATE_MIGRATIONS.get(prefix);
    if (allowedSet && allowedSet.has(file)) {
      if (!prefixes.has(prefix)) prefixes.set(prefix, file);
      continue;
    }
    if (prefixes.has(prefix)) {
      failures.push(`Duplicate migration prefix ${prefix}_: ${prefixes.get(prefix)} and ${file}`);
    } else {
      prefixes.set(prefix, file);
    }
  }

  // 4. Zero external SMTP side-effects in backend/.env
  const envPath = path.join(BACKEND_DIR, '.env');
  if (fs.existsSync(envPath)) {
    const envText = fs.readFileSync(envPath, 'utf8');
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
      const m = envText.match(new RegExp(`^${key}=(.*)$`, 'm'));
      if (m && m[1].trim() !== '') {
        failures.push(`External side-effect violation: ${key} must remain blank in backend/.env`);
      }
    }
  }

  if (failures.length > 0) {
    throw new Error(`Invariance guard failed:\n - ${failures.join('\n - ')}`);
  }

  return {
    rootDir: ROOT_DIR,
    goldenSha256: FROZEN_GOLDEN_SHA256,
    routeFilesChecked: routeFiles.length,
    migrationPrefixesChecked: prefixes.size,
  };
}

if (require.main === module) {
  const summary = runInvarianceChecks();
  console.log(
    `✅ Invariance guard passed (golden SHA-256 locked, ${summary.routeFilesChecked} routes checked, ${summary.migrationPrefixesChecked} numbered migrations unique, SMTP disabled).`
  );
}

module.exports = { runInvarianceChecks, FROZEN_GOLDEN_SHA256 };
