type DockRow = { kind: 'room'; id: string } | { kind: 'agent'; room: string; id: string };
type Grip = { row: DockRow; node: HTMLElement };
type DropAction = (source: DockRow, target: DockRow, after: boolean) => void;

const markers = ['is-drop-before', 'is-drop-after'] as const;

export function sameDockLane(source: DockRow, target: DockRow): boolean {
  return source.id !== target.id && (source.kind === 'room'
    ? target.kind === 'room'
    : target.kind === 'agent' && source.room === target.room);
}

/** One local drag at a time. Never assume an external data-transfer came from this Dock. */
export class DockDrag {
  private grip?: Grip;
  private marker?: HTMLElement;

  constructor(private readonly onDrop: DropAction) {}

  attach(node: HTMLElement, identify: () => DockRow): void {
    node.draggable = true;
    const after = (pointer: DragEvent) => {
      const { top, height } = node.getBoundingClientRect();
      return pointer.clientY - top > height * 0.5;
    };
    const clear = () => {
      this.marker?.classList.remove(...markers);
      this.marker = undefined;
    };
    node.addEventListener('dragstart', event => {
      clear();
      this.grip?.node.classList.remove('is-dragging');
      const row = identify();
      this.grip = { node, row };
      node.classList.add('is-dragging');
      const transfer = event.dataTransfer;
      if (transfer) {
        transfer.effectAllowed = 'move';
        transfer.setData('text/plain', row.id);
      }
    });
    node.addEventListener('dragend', () => {
      if (this.grip?.node !== node) return;
      clear();
      node.classList.remove('is-dragging');
      this.grip = undefined;
    });
    node.addEventListener('dragover', event => {
      if (!this.grip || !sameDockLane(this.grip.row, identify())) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      clear();
      this.marker = node;
      node.classList.add(markers[Number(after(event))]);
    });
    node.addEventListener('dragleave', () => {
      if (this.marker === node) clear();
    });
    node.addEventListener('drop', event => {
      clear();
      const target = identify();
      const source = this.grip?.row;
      if (!source || !sameDockLane(source, target)) return;
      event.preventDefault();
      this.onDrop(source, target, after(event));
    });
  }
}
