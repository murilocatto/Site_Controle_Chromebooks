import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhotoCapture } from './PhotoCapture';

describe('PhotoCapture', () => {
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it('stops MediaStream tracks immediately when unmounted before getUserMedia resolves', async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pendingPromise = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    const trackStop = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: trackStop } as unknown as MediaStreamTrack],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(() => pendingPromise),
      },
    });

    const { unmount } = render(<PhotoCapture value={null} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /abrir câmera/i }));

    unmount();
    expect(trackStop).not.toHaveBeenCalled();

    await act(async () => {
      resolveStream(fakeStream);
      await Promise.resolve();
    });

    expect(trackStop).toHaveBeenCalledTimes(1);
  });

  it('shows an alert error and does not call onChange for invalid MIME file', async () => {
    const onChange = vi.fn();
    render(<PhotoCapture value={null} onChange={onChange} />);

    const galleryInput = screen.getByLabelText(/selecionar foto da galeria/i);
    const svgFile = new File(['<svg></svg>'], 'malicious.svg', { type: 'image/svg+xml' });

    fireEvent.change(galleryInput, { target: { files: [svgFile] } });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/jpeg, png ou webp/i);
    expect(onChange).not.toHaveBeenCalled();
  });
});
