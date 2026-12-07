import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignaturePad } from './SignaturePad';

describe('SignaturePad', () => {
  let fillRectSpy: ReturnType<typeof vi.fn>;
  let lineToSpy: ReturnType<typeof vi.fn>;
  let strokeSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fillRectSpy = vi.fn();
    lineToSpy = vi.fn();
    strokeSpy = vi.fn();

    const mockContext = {
      setTransform: vi.fn(),
      fillStyle: '',
      fillRect: fillRectSpy,
      lineWidth: 0,
      lineCap: 'round',
      lineJoin: 'round',
      strokeStyle: '',
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: lineToSpy,
      stroke: strokeSpy,
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockContext);

    let strokeCounter = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
      strokeCounter += 1;
      return `data:image/png;base64,stroke-${strokeCounter}`;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves canvas across consecutive strokes when parent reflects value and clears on button click', () => {
    const onChangeSpy = vi.fn();

    function ControlledPad() {
      const [value, setValue] = useState<string | null>(null);
      return (
        <SignaturePad
          value={value}
          onChange={(next) => {
            onChangeSpy(next);
            setValue(next);
          }}
        />
      );
    }

    const { container } = render(<ControlledPad />);
    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(fillRectSpy).toHaveBeenCalledTimes(1);

    // First stroke (including short dot on pointerDown)
    fireEvent.pointerDown(canvas!, { pointerId: 1, clientX: 20, clientY: 30 });
    fireEvent.pointerMove(canvas!, { pointerId: 1, clientX: 50, clientY: 60 });
    fireEvent.pointerUp(canvas!, { pointerId: 1, clientX: 50, clientY: 60 });

    expect(onChangeSpy).toHaveBeenNthCalledWith(1, 'data:image/png;base64,stroke-1');
    expect(fillRectSpy).toHaveBeenCalledTimes(1);
    expect(lineToSpy).toHaveBeenCalled();
    expect(strokeSpy).toHaveBeenCalled();

    // Second consecutive stroke must NOT clear or reinitialize the canvas
    fireEvent.pointerDown(canvas!, { pointerId: 1, clientX: 80, clientY: 90 });
    fireEvent.pointerUp(canvas!, { pointerId: 1, clientX: 80, clientY: 90 });

    expect(onChangeSpy).toHaveBeenNthCalledWith(2, 'data:image/png;base64,stroke-2');
    expect(fillRectSpy).toHaveBeenCalledTimes(1);

    // Clicking "Limpar assinatura" clears canvas and emits null
    fireEvent.click(screen.getByRole('button', { name: /limpar assinatura/i }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(null);
    expect(fillRectSpy).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText(/assine aqui com o dedo, caneta ou mouse/i)
    ).toBeInTheDocument();
  });

  it('blocks drawing and clearing when disabled={true}', () => {
    const onChangeSpy = vi.fn();

    const { container } = render(
      <SignaturePad
        value="data:image/png;base64,initial"
        onChange={onChangeSpy}
        disabled={true}
      />
    );
    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(canvas?.parentElement).toHaveClass('opacity-60', 'pointer-events-none');

    const clearBtn = screen.getByRole('button', { name: /limpar assinatura/i });
    expect(clearBtn).toBeDisabled();

    fireEvent.pointerDown(canvas!, { pointerId: 1, clientX: 20, clientY: 30 });
    fireEvent.pointerMove(canvas!, { pointerId: 1, clientX: 50, clientY: 60 });
    fireEvent.pointerUp(canvas!, { pointerId: 1, clientX: 50, clientY: 60 });
    fireEvent.click(clearBtn);

    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(lineToSpy).not.toHaveBeenCalled();
  });

  it('sets img.crossOrigin = "anonymous" before src for https:// signature URLs', () => {
    const events: string[] = [];
    let assignedCrossOrigin: string | null = null;
    const OriginalImage = globalThis.Image;

    class MockImage {
      private _crossOrigin: string | null = null;
      private _src = '';
      onload: (() => void) | null = null;

      get crossOrigin() {
        return this._crossOrigin;
      }
      set crossOrigin(val: string | null) {
        this._crossOrigin = val;
        assignedCrossOrigin = val;
        events.push(`crossOrigin:${val}`);
      }
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        events.push(`src:${val}`);
      }
    }

    vi.stubGlobal('Image', MockImage);
    try {
      const signedUrl = 'https://example.supabase.co/storage/v1/object/sign/custody/sig.png';
      render(<SignaturePad value={signedUrl} onChange={vi.fn()} />);

      expect(assignedCrossOrigin).toBe('anonymous');
      expect(events).toEqual(['crossOrigin:anonymous', `src:${signedUrl}`]);
    } finally {
      vi.stubGlobal('Image', OriginalImage);
    }
  });
});
