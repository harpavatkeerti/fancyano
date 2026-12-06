/**
 * autoCancelScheduler.test.js
 *
 * Unit tests for autoCancelScheduler.
 */

describe('autoCancelScheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetModules();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it('runs check on startup and every minute, logging cancelled bookings and errors', async () => {
    const mockCheck = jest
      .fn()
      .mockResolvedValueOnce({
        cancelled: [{ id: 101, customer_name: 'Alice' }],
      })
      .mockRejectedValueOnce(new Error('DB transient error'))
      .mockResolvedValue({ cancelled: [] });

    jest.doMock('./autoCancelService', () => ({
      checkAndCancelExpiredBookings: mockCheck,
    }));

    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { startScheduler } = require('./autoCancelScheduler');
    startScheduler();

    // Flush immediate runCheck promise
    await Promise.resolve();
    await Promise.resolve();
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Auto-cancelled 1'));

    // Trigger 1st interval (error branch)
    jest.advanceTimersByTime(60 * 1000);
    await Promise.resolve();
    await Promise.resolve();
    expect(mockCheck).toHaveBeenCalledTimes(2);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('Error checking for expired bookings:'), 'DB transient error');

    // Trigger 2nd interval (0 cancelled branch)
    jest.advanceTimersByTime(60 * 1000);
    await Promise.resolve();
    await Promise.resolve();
    expect(mockCheck).toHaveBeenCalledTimes(3);

    jest.dontMock('./autoCancelService');
  });
});

