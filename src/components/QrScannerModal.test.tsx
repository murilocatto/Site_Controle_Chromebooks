import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QrScannerModal } from './QrScannerModal';

const startSpy = vi.fn();
const stopSpy = vi.fn();
const clearSpy = vi.fn();
let scanningState = false;

vi.mock('html5-qrcode', () => ({
  Html5Qrcode: class MockHtml5Qrcode {
    get isScanning() {
      return scanningState;
    }
    start(...args: unknown[]) {
      return startSpy(...args);
    }
    stop() {
      scanningState = false;
      return stopSpy();
    }
    clear() {
      return clearSpy();
    }
  },
}));

describe('QrScannerModal', () => {
  beforeEach(() => {
    startSpy.mockReset();
    stopSpy.mockReset();
    clearSpy.mockReset();
    scanningState = false;
    stopSpy.mockResolvedValue(undefined);
  });

  it('does not restart the camera when parent passes fresh inline callbacks on re-render', async () => {
    startSpy.mockImplementation(async () => {
      scanningState = true;
    });

    const { rerender, unmount } = render(
      <QrScannerModal open={true} onClose={() => {}} onDetected={() => {}} />
    );

    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledTimes(1);
    });

    // Re-render with brand-new callback function references
    rerender(<QrScannerModal open={true} onClose={() => {}} onDetected={() => {}} />);
    await Promise.resolve();

    expect(startSpy).toHaveBeenCalledTimes(1);
    unmount();
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('stops the camera stream if closed before start() finishes resolving', async () => {
    let resolveStart!: () => void;
    startSpy.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveStart = () => {
            scanningState = true;
            resolve();
          };
        })
    );

    const { rerender } = render(
      <QrScannerModal open={true} onClose={() => {}} onDetected={() => {}} />
    );
    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledTimes(1);
    });

    // Close before camera start() resolves
    rerender(<QrScannerModal open={false} onClose={() => {}} onDetected={() => {}} />);
    expect(stopSpy).not.toHaveBeenCalled();

    // Now start() resolves late — modal must immediately stop the leaked stream
    resolveStart();
    await new Promise((r) => setTimeout(r, 0));

    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('blocks invalid manual code submission and accepts free alphanumeric or prefixed codes', async () => {
    const user = userEvent.setup();
    startSpy.mockResolvedValue(undefined);
    const onDetected = vi.fn();
    const onClose = vi.fn();

    render(<QrScannerModal open={true} onClose={onClose} onDetected={onDetected} />);

    const input = screen.getByPlaceholderText(/Digite o código do equipamento/i);
    await user.type(input, '-5');
    await user.click(screen.getByRole('button', { name: /^usar$/i }));

    expect(onDetected).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(/Código inválido/i)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'NXH8YAL001');
    await user.click(screen.getByRole('button', { name: /^usar$/i }));

    expect(onDetected).toHaveBeenCalledWith('NXH8YAL001');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.clear(input);
    await user.type(input, 'CB-LAB1');
    await user.click(screen.getByRole('button', { name: /^usar$/i }));

    expect(onDetected).toHaveBeenCalledWith('CB-LAB1');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
