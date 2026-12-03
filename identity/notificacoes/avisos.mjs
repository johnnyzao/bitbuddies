export const LIFETIME = { info: 5_000, success: 6_000, warn: 9_000, alert: Infinity };
export const EXIT_MS = 280;
const REPEAT_WINDOW = 20_000;
const MIN_AFTER_HOVER = 1_500;
const MAX_ACTIVE = 4;

export function timeLeft(notice, at) {
  return notice.pausedFor ?? Math.max(0, notice.deadline - at);
}

function expire(notices, at) {
  for (const notice of notices) {
    if (notice.dismissedAt === null && notice.deadline <= at) {
      notice.dismissedAt = notice.deadline;
    }
  }
}

function push(notices, { sample, at }, id) {
  const active = notices.filter(notice => notice.dismissedAt === null);
  const { level, agent, message } = sample;
  const duplicate = active.find(notice =>
    notice.level === level && notice.agent === agent && notice.message === message &&
    at - notice.lastAt < REPEAT_WINDOW);

  if (duplicate) {
    duplicate.repeats += 1;
    duplicate.lastAt = at;
    duplicate.deadline = at + LIFETIME[level];
    duplicate.pausedFor = null;
    return;
  }

  if (level === 'alert' && agent) {
    for (const notice of active) {
      if (notice.level === 'alert' && notice.agent === agent) notice.dismissedAt = at;
    }
  }

  const remaining = active.filter(notice => notice.dismissedAt === null);
  if (remaining.length >= MAX_ACTIVE) {
    const oldest = remaining.find(notice => notice.level !== 'alert') ??
      (level === 'alert' ? remaining[0] : null);
    if (!oldest) return;
    oldest.dismissedAt = at;
  }

  notices.push({
    ...sample,
    id,
    lastAt: at,
    deadline: at + LIFETIME[level],
    pausedFor: null,
    repeats: 1,
    dismissedAt: null,
  });
}

// Reconstituting the same instant from the events allows you to back down and repeat the previous.
export function noticesAt(events, at) {
  const queue = createNoticeQueue();
  for (const event of events) {
    if (event.at > at) break;
    queue.dispatch(event);
  }
  return queue.visible(at);
}

export function createNoticeQueue() {
  let notices = [];
  let nextId = 0;

  function visible(at) {
    expire(notices, at);
    notices = notices.filter(notice => notice.dismissedAt === null || at - notice.dismissedAt < EXIT_MS);
    return notices;
  }

  function dispatch(event) {
    visible(event.at);
    const id = nextId++;
    if (event.type === 'push') {
      push(notices, event, id);
      return;
    }

    if (event.type === 'resolve') {
      for (const notice of notices) {
        if (notice.dismissedAt === null && notice.level === 'alert' && notice.agent === event.agent) {
          notice.dismissedAt = event.at;
        }
      }
      return;
    }

    const notice = notices.find(notice => notice.id === event.id && notice.dismissedAt === null);
    if (!notice) return;

    if (event.type === 'close') {
      notice.dismissedAt = event.at;
    } else if (event.type === 'pause' && Number.isFinite(notice.deadline)) {
      notice.pausedFor = Math.max(MIN_AFTER_HOVER, timeLeft(notice, event.at));
      notice.deadline = Infinity;
    } else if (event.type === 'resume' && notice.pausedFor !== null) {
      notice.deadline = event.at + notice.pausedFor;
      notice.pausedFor = null;
    }
  }

  return { dispatch, visible };
}
