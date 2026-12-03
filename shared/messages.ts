import { caption, type ActivityDescription } from './activity-caption';
import { maskSecrets } from './activity-redaction';
import { tr } from './i18n';

export const MESSAGE_MAX = 20_000;
export const MESSAGE_TOOL = 'BitBuddiesMessage';

/** A feed receipt describes delivery or queueing, not whether the agent read the text. */
export function describeMessage(body: string): ActivityDescription & { tool: string } {
  const event = caption('communicate', '✉️', tr("Message via BitBuddies"));
  const excerpt = maskSecrets(body).trim();
  const detail = excerpt.length > 300 ? excerpt.slice(0, 299) + '…' : excerpt;
  return { ...event, tool: MESSAGE_TOOL, ...(detail && { detail }) };
}
