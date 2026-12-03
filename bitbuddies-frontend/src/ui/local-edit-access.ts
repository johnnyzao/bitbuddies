import { isDemoId } from '../../../shared/timeline';

interface EditSurface {
  terminal: boolean;
  replaying: boolean;
  mock: boolean;
}

/** Availability only. The server independently authorizes office mutations. */
export function isEditableOfficeTarget(id: string, surface: EditSurface, local: () => boolean): boolean {
  if (surface.replaying || surface.mock) return false;
  return surface.terminal && !isDemoId(id) && local();
}
