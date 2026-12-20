import { create } from "zustand";

// The rendered node owns the bitmap, current quote and cancellation controller.
// Only share live handles, never serialize previews or duplicate the paid action.
export interface MockupPreview {
  url?: string;
  error?: string;
  busy: boolean;
  refining: boolean;
  exportImage: () => void;
  refine: () => void;
  stop: () => void;
}
export const useMockupPreviews = create<Map<number, MockupPreview>>(() => new Map());
export function registerMockupPreview(id: number, preview: MockupPreview) {
  useMockupPreviews.setState((prev) => new Map(prev).set(id, preview), true);
  return () => {
    if (useMockupPreviews.getState().get(id) === preview) {
      const next = new Map(useMockupPreviews.getState());
      next.delete(id);
      useMockupPreviews.setState(next, true);
    }
  };
}
