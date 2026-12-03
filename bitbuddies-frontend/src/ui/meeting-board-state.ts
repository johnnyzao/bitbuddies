export const meetingColors = ['amarelo', 'verde', 'azul', 'rosa'] as const;
export const planeWidth = 682;
export const paperWidth = 192;
export const GENERAL_SECTION_ID = 'general';
export type MeetingNote = {
  id: string;
  title: string;
  text: string;
  color: typeof meetingColors[number];
  x: number;
  y: number;
};
export type MeetingSection = { id: string; name: string; notes: MeetingNote[] };
export type MeetingBoardState = { sections: MeetingSection[]; activeId: string };

export function initialMeetingBoard(name: string, notes: MeetingNote[] = []): MeetingBoardState {
  return { sections: [{ id: GENERAL_SECTION_ID, name, notes }], activeId: GENERAL_SECTION_ID };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isNoteArray(value: unknown): value is MeetingNote[] {
  return Array.isArray(value) && value.every(n => isRecord(n) && typeof n.id === 'string'
    && typeof n.title === 'string' && typeof n.text === 'string' && meetingColors.some(color => color === n.color)
    && typeof n.x === 'number' && Number.isFinite(n.x) && n.x >= 0 && n.x <= planeWidth - paperWidth
    && typeof n.y === 'number' && Number.isFinite(n.y) && n.y >= 0);
}

export function decodeMeetingBoard(value: unknown, initialName: string): MeetingBoardState | null {
  if (isNoteArray(value)) return initialMeetingBoard(initialName, value);
  if (!isRecord(value) || !Array.isArray(value.sections)) return null;
  const sections: unknown[] = value.sections;
  if (!sections.every((section): section is MeetingSection => isRecord(section)
    && typeof section.id === 'string' && typeof section.name === 'string' && isNoteArray(section.notes))) return null;
  const withGeneral = sections.some(section => section.id === GENERAL_SECTION_ID)
    ? sections : [{ id: GENERAL_SECTION_ID, name: initialName, notes: [] }, ...sections];
  return {
    sections: withGeneral,
    activeId: withGeneral.find(section => section.id === value.activeId)?.id ?? GENERAL_SECTION_ID,
  };
}

export function removeMeetingSection(state: MeetingBoardState, id: string): MeetingBoardState {
  if (id === GENERAL_SECTION_ID) return state;
  const sections = state.sections.filter(section => section.id !== id);
  return {
    sections,
    activeId: state.activeId === id ? GENERAL_SECTION_ID : state.activeId,
  };
}
