import { describe, expect, it } from 'vitest';
import { decodeMeetingBoard, initialMeetingBoard, removeMeetingSection, type MeetingNote } from './meeting-board-state';

const note: MeetingNote = { id: 'existing', title: 'Plan', text: 'Prepare sketch', color: 'azul', x: 45, y: 120 };

describe('data from the meeting table', () => {
  it('migrates existing notes to the General section with the original color and position', () => {
    expect(decodeMeetingBoard([note], 'General')).toEqual({
      activeId: 'general', sections: [{ id: 'general', name: 'General', notes: [note] }],
    });
  });

  it('deletes the notes from the removed section and saves the others', () => {
    const state = initialMeetingBoard('General', [note]);
    state.sections.push({ id: 'new', name: 'Design', notes: [{ ...note, id: 'new-note' }] });
    const next = removeMeetingSection({ ...state, activeId: 'new' }, 'new');
    expect(next).toEqual(initialMeetingBoard('General', [note]));
    expect(decodeMeetingBoard(next, 'General')).toEqual(next);
  });

  it('protects the General section and its notes', () => {
    const state = initialMeetingBoard('General', [note]);
    expect(removeMeetingSection(state, 'general')).toEqual(state);
  });

  it('resets the General section when missing data and keeps the existing selection', () => {
    expect(decodeMeetingBoard({ sections: [], activeId: null }, 'General')).toEqual(initialMeetingBoard('General'));
    const design = { id: 'design', name: 'Design', notes: [note] };
    expect(decodeMeetingBoard({ sections: [design], activeId: design.id }, 'General')).toEqual({
      sections: [...initialMeetingBoard('General').sections, design], activeId: design.id,
    });
  });
});
