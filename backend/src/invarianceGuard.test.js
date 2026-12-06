const { runInvarianceChecks } = require('../scripts/checkInvarianceGuard');

describe('Refactoring Invariance Guard (automated check)', () => {
  test('enforces frozen goldenCharacterization contract, Layer 3 route isolation, unique migrations, and disabled SMTP', () => {
    const summary = runInvarianceChecks();
    expect(summary.routeFilesChecked).toBeGreaterThan(20);
    expect(summary.migrationPrefixesChecked).toBeGreaterThan(0);
  });
});
