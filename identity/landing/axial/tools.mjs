function easeBetween(progress, start, end) {
  const t = Math.min(1, Math.max(0, (progress - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function prepareTitle(title) {
  const label = title.textContent.trim();
  const words = label.split(/\s+/);
  const count = Array.from(words.join('')).length;
  const fragment = document.createDocumentFragment();
  let index = 0;

  for (const word of words) {
    const group = document.createElement('span');
    group.className = 'tools-word';
    group.setAttribute('aria-hidden', 'true');
    for (const character of word) {
      const glyph = document.createElement('span');
      const offset = (2 * index) / Math.max(1, count - 1) - 1;
      glyph.className = 'tools-glyph';
      glyph.textContent = character;
      glyph.style.setProperty('--glyph-x', (offset * 2.2).toFixed(3) + 'em');
      glyph.style.setProperty('--glyph-y', (.24 + offset * offset * .5).toFixed(3) + 'em');
      glyph.style.setProperty('--glyph-turn', (offset * 225 + 20).toFixed(1) + 'deg');
      group.append(glyph);
      index++;
    }
    if (fragment.childNodes.length) fragment.append(' ');
    fragment.append(group);
  }

  title.setAttribute('aria-label', label);
  title.replaceChildren(fragment);
}

// All layers follow the same scroll position in both directions.
export function prepareToolsChapter(section) {
  const title = section.querySelector('.tools-title');
  const cards = [...section.querySelectorAll('.tools-card')];
  let lastProgress;

  return function update(progress) {
    if (!section.closest('.story[data-travel]')) {
      lastProgress = undefined;
      return;
    }
    if (!section.hasAttribute('data-tools-motion')) {
      prepareTitle(title);
      section.setAttribute('data-tools-motion', '');
    }
    const position = Math.max(0, Math.min(1, progress));
    if (position === lastProgress) return;
    lastProgress = position;

    section.style.setProperty('--tools-veil', easeBetween(position, 0, .27).toFixed(4));
    section.style.setProperty('--tools-signal', (.52 * easeBetween(position, .12, .64)).toFixed(4));
    title.style.setProperty('--ink-flight', (1 - easeBetween(position, .055, .38)).toFixed(4));
    section.style.setProperty('--tools-lead', easeBetween(position, .23, .42).toFixed(4));
    section.style.setProperty('--tools-footer', easeBetween(position, .77, .94).toFixed(4));
    section.style.setProperty('--tools-controls', position >= .88 ? 'auto' : 'none');

    cards.forEach((card, index) => {
      const slot = index % 6;
      const distance = Math.abs(slot - 2.5) / 2.5;
      const start = index < 6 ? .29 + distance * .07 : .46 + slot * .023;
      const duration = index < 6 ? .32 : .28;
      const flight = 1 - easeBetween(position, start, start + duration);
      card.style.setProperty('--tool-flight', flight.toFixed(4));
    });
  };
}
