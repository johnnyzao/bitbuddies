import { caption, type ActivityDescription } from './activity-caption';
import { maskSecrets } from './activity-redaction';
import { tr } from './i18n';

export const MESSAGE_MAX = 20_000;
export const MESSAGE_TOOL = 'BitBuddiesMessage';
export const MESSAGE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

export interface MessageImage {
  mime: typeof MESSAGE_IMAGE_TYPES[number];
  data: string;
}

export interface MessageSettings {
  model?: string;
  effort?: string;
}

export function messageError(reason: string): string {
  switch (reason) {
    case "The office restarted. Check the original conversation before sending again.": return tr("The office restarted. Check the original conversation before sending again.");
    case "BitBuddies is preparing an update and did not start this request. Ask the person before submitting it again.": return tr("BitBuddies is preparing an update and did not start this request. Ask the person before submitting it again.");
    case "The Codex helper lost track of the request. Check the session before resuming.": return tr("The Codex helper lost track of the request. Check the session before resuming.");
    case 'Wait for an empty Claude Code prompt before sending images.': return tr("Wait for an empty Claude Code prompt before sending images.");
    case 'Could not attach the images to this Claude Code session.': return tr("Could not attach the images to this Claude Code session.");
    case 'Claude Code did not confirm the image message. Check the conversation before resending.': return tr("Claude Code did not confirm the image message. Check the conversation before resending.");
    case 'Wait for the current Antigravity turn to finish before attaching images.': return tr("Wait for the current Antigravity turn to finish before attaching images.");
    case 'Wait for the Antigravity terminal turn to finish, or restart Antigravity CLI to load the BitBuddies hook.': return tr("Wait for the Antigravity terminal turn to finish, or restart Antigravity CLI to load the BitBuddies hook.");
    case 'Wait for the current Codex turn to finish before sending images or changing model.': return tr("Wait for the current Codex turn to finish before sending images or changing model.");
    case 'The selected team is unavailable for this session.': return tr('The selected team is unavailable for this session.');
    default: return reason;
  }
}

/** A feed receipt describes delivery or queueing, not whether the agent read the text. */
export function describeMessage(body: string): ActivityDescription & { tool: string } {
  const event = caption('communicate', '✉️', tr("Message via BitBuddies"));
  const excerpt = maskSecrets(body).trim();
  const detail = excerpt.length > 300 ? excerpt.slice(0, 299) + '…' : excerpt;
  return { ...event, tool: MESSAGE_TOOL, ...(detail && { detail }) };
}
