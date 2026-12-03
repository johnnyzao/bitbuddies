import { partsKey } from '../../../shared/appearance';
import type { AgentInfo } from '../../../shared/types';

export type AvatarSource = Pick<AgentInfo, 'seed' | 'appearanceSeed' | 'look' | 'kind' | 'parts'>;
type ImageFile = { url: string; width: number; height: number };
type Draw = (options: { seed: number; look: AgentInfo['look']; sub: boolean; scale: number; parts: AgentInfo['parts'] }) => ImageFile;

export class PortraitAtlas {
  private readonly images = new Map<string, ImageFile>();

  constructor(private readonly draw: Draw) {}

  reference(agent: AvatarSource, scale: number) {
    const seed = agent.appearanceSeed ?? agent.seed;
    const sub = agent.kind === 'sub';
    const token = JSON.stringify([seed, agent.look, sub, scale, partsKey(agent.parts)]);
    return {
      token,
      read: (): ImageFile => {
        const found = this.images.get(token);
        if (found) return found;
        const image = this.draw({ seed, look: agent.look, sub, scale, parts: agent.parts });
        this.images.set(token, image);
        return image;
      },
    };
  }
}
