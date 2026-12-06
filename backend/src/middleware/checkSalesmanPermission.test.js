/**
 * checkSalesmanPermission.test.js
 *
 * Unit tests for checkSalesmanPermission middleware.
 */

const checkSalesmanPermission = require('./checkSalesmanPermission');
const settingsService = require('../services/settingsService');

function makeRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('checkSalesmanPermission middleware', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('allows admin immediately without checking settings', async () => {
    const spy = jest.spyOn(settingsService, 'getByKey');
    const mw = checkSalesmanPermission('exchange_allowed');
    const next = jest.fn();
    const res = makeRes();

    await mw({ user: { role: 'admin' } }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns 403 for non-salesman / missing role', async () => {
    const mw = checkSalesmanPermission('exchange_allowed');
    const next = jest.fn();
    const res = makeRes();

    await mw({ user: { role: 'customer' } }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ current: 'customer' }));
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 403 for salesman when salesman_permissions setting is missing', async () => {
    jest.spyOn(settingsService, 'getByKey').mockResolvedValueOnce(null);
    const mw = checkSalesmanPermission('exchange_allowed');
    const next = jest.fn();
    const res = makeRes();

    await mw({ user: { role: 'salesman' } }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: "Permission 'exchange_allowed' is not configured. Contact admin.",
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 403 for salesman when permission flag is false', async () => {
    jest.spyOn(settingsService, 'getByKey').mockResolvedValueOnce({
      setting_value: JSON.stringify({ exchange_allowed: false }),
    });
    const mw = checkSalesmanPermission('exchange_allowed');
    const next = jest.fn();
    const res = makeRes();

    await mw({ user: { role: 'salesman' } }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: "Action not allowed. 'exchange_allowed' is disabled by admin.",
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows salesman when permission flag is true', async () => {
    jest.spyOn(settingsService, 'getByKey').mockResolvedValueOnce({
      setting_value: JSON.stringify({ exchange_allowed: true }),
    });
    const mw = checkSalesmanPermission('exchange_allowed');
    const next = jest.fn();
    const res = makeRes();

    await mw({ user: { role: 'salesman' } }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('returns 500 when settingsService throws or JSON is invalid', async () => {
    jest.spyOn(settingsService, 'getByKey').mockRejectedValueOnce(new Error('DB err'));
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const mw = checkSalesmanPermission('exchange_allowed');
    const next = jest.fn();
    const res = makeRes();

    await mw({ user: { role: 'salesman' } }, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to verify permissions.' });
    expect(errSpy).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});

