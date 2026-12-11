import { getCircuitPlayerAppearance, sanitizeCircuitAppearance, serializeWireAppearance,
  serializeWireWardrobe, WARDROBE_SLOT_COUNT, type WardrobeSlot } from '../../bitbuddies-frontend/src/art/character/circuit-player';
import { WardrobeModal } from '../../bitbuddies-frontend/src/ui/wardrobe-modal';
import pt from '../../shared/locales/pt-PT.json' with { type: 'json' };
import { registerDictionary, setLocale } from '../../shared/i18n';

type Profile = { appearance?: unknown; wardrobe?: unknown };
type Save = (payload: { appearance: ReturnType<typeof serializeWireAppearance>;
  wardrobe: ReturnType<typeof serializeWireWardrobe> }) => Promise<void>;

function parseOutfits(value: unknown): (WardrobeSlot | null)[] {
  const slots = Array.isArray(value) ? value : [];
  return Array.from({ length: WARDROBE_SLOT_COUNT }, (_, index) => {
    const slot = slots[index];
    if (!slot || typeof slot.name !== 'string') return null;
    const appearance = sanitizeCircuitAppearance(slot.appearance);
    return appearance ? { name: slot.name, appearance } : null;
  });
}

function open(profile: Profile, save: Save): void {
  registerDictionary('pt-PT', pt);
  setLocale('pt-PT');
  const appearance = sanitizeCircuitAppearance(profile.appearance) ?? getCircuitPlayerAppearance();
  const wardrobe = new WardrobeModal(undefined, {
    id: 'circuit-wardrobe', title: 'Vestuário',
    read: () => appearance, outfits: () => parseOutfits(profile.wardrobe),
    apply: (next, outfits) => save({ appearance: serializeWireAppearance(next), wardrobe: serializeWireWardrobe(outfits) }),
  });
  wardrobe.el.addEventListener('close', () => wardrobe.el.remove(), { once: true });
  document.body.append(wardrobe.el);
  wardrobe.show();
}

Object.assign(window, { CircuitWardrobe: { open } });
