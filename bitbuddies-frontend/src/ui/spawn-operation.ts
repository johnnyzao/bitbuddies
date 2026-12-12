import { tr } from '../../../shared/i18n';

export type HostLaunchReply = {
  id: string;
  status: 'queued' | 'sent' | 'uncertain' | 'opened' | 'failed';
  error?: string;
  how?: 'cli' | 'app';
  note?: string;
  jobId?: string;
};

export function hostLaunchPending(status: HostLaunchReply['status']): boolean {
  return status === 'queued' || status === 'sent' || status === 'uncertain';
}

export const unconfirmedLaunch = () => tr('Session start unconfirmed. Checking for the original conversation…');

type LaunchRequest = { folder: string; prompt: string; files: readonly File[] };

export function claudeLaunchError(reason: string): string {
  switch (reason) {
    case 'claude workspace not trusted':
      return tr('Claude Code does not trust this folder yet. Open Claude Code in that folder on the office computer and confirm that you trust it.');
    case 'claude background launch not confirmed':
      return tr('Claude Code did not confirm that the session started in the background.');
    case 'Claude Code CLI unavailable':
      return tr('The Claude Code command-line tool is not available on the office computer.');
    case 'claude office host helper unavailable':
      return tr('The helper on the office computer does not support starting Claude Code without opening the desktop app. Update the helper and try again.');
    default: return reason;
  }
}
type Progress =
  | { phase: 'upload'; done: number; total: number }
  | { phase: 'start' };

type LaunchChannel = {
  clock: () => number;
  pause: (ms: number) => Promise<void>;
  canStart: () => boolean;
  upload: (file: File) => Promise<string>;
  open: (folder: string, prompt: string, attachments: string[]) => Promise<HostLaunchReply>;
  status: (id: string) => Promise<HostLaunchReply>;
};

export class SpawnOperation {
  private running = false;
  get busy(): boolean { return this.running; }

  constructor(private readonly io: LaunchChannel) {}

  begin(input: LaunchRequest, report: (progress: Progress) => void): Promise<HostLaunchReply> | undefined {
    if (this.running || !this.io.canStart()) return;
    this.running = true;
    return this.run(input, report).finally(() => { this.running = false; });
  }

  private async run({ folder, prompt, files }: LaunchRequest, report: (progress: Progress) => void) {
    const attachments: string[] = [];
    for (const file of files) {
      this.requireAccess();
      report({ phase: 'upload', done: attachments.length + 1, total: files.length });
      attachments.push(await this.io.upload(file));
    }
    this.requireAccess();
    report({ phase: 'start' });
    let reply = await this.io.open(folder, prompt, attachments);
    const until = this.io.clock() + 90_000;
    while (hostLaunchPending(reply.status) && this.io.clock() < until) {
      await this.io.pause(700);
      this.requireAccess();
      reply = await this.io.status(reply.id);
    }
    return reply;
  }

  private requireAccess(): void {
    if (!this.io.canStart()) throw new Error(tr("Starting new agents is disabled."));
  }
}

export function spawnRequest<T>(path = '', payload?: object): Promise<T> {
  return launchRequest<T>('/api/spawn', path, payload);
}

/** Starts or follows an Antigravity session over ACP. */
export type AntigravityReply = Omit<HostLaunchReply, 'how' | 'note'> & { agentId?: string };
export function antigravityRequest<T = AntigravityReply>(path = '', payload?: object): Promise<T> {
  return launchRequest<T>('/api/antigravity/sessions', path, payload);
}

async function launchRequest<T>(base: string, path: string, payload?: object): Promise<T> {
  let response: Response;
  try {
    const request: RequestInit = { credentials: 'same-origin', cache: 'no-store',
      signal: AbortSignal.timeout(payload ? 30_000 : 5_000) };
    if (payload) {
      request.method = 'POST';
      request.headers = { 'Content-Type': 'application/json' };
      request.body = JSON.stringify(payload);
    }
    response = await fetch(base + path, request);
  } catch {
    throw new Error(tr("BitBuddies didn't respond"));
  }
  const body = await response.json().catch(() => undefined) as T & { error?: string } | undefined;
  if (!response.ok) throw new Error(body?.error || tr("error {0}", [response.status]));
  return body ?? ({} as T);
}

function readBlob(file: File): Promise<string> {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      const data = typeof reader.result === 'string' ? reader.result : '';
      const separator = data.indexOf(',');
      if (separator >= 0) ok(data.slice(separator + 1));
      else fail(new Error(tr("couldn't read the file")));
    });
    reader.addEventListener('error', () => fail(new Error(tr("couldn't read the file"))));
    reader.readAsDataURL(file);
  });
}

export function createSpawnOperation(canStart: () => boolean): SpawnOperation {
  return new SpawnOperation({
    clock: () => Date.now(),
    pause: ms => new Promise(resolve => setTimeout(resolve, ms)),
    canStart,
    upload: async file => {
      const body = { name: file.name, type: file.type, data: await readBlob(file) };
      if (!canStart()) throw new Error(tr("Starting new agents is disabled."));
      return (await spawnRequest<{ id: string }>('/attachments', body)).id;
    },
    open: (folder, prompt, attachments) => spawnRequest('', {
      folder, prompt, ...(attachments.length ? { attachments } : {}),
    }),
    status: id => spawnRequest('/' + encodeURIComponent(id)),
  });
}
