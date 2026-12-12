import { localDay, pilotCopy, pilotResponse } from './launch.mjs';

export function mountPilot(parent, links) {
  const c = pilotCopy(links);
  if (!c) return;
  const panel = document.createElement('details');
  panel.className = 'pilot';
  // All strings come from the fixed bilingual catalogue. User input stays in form controls.
  panel.innerHTML = `
    <summary>${c.title} · ${c.offer}</summary>
    <p>${c.terms}</p>
    <form>
      <label>${c.stage}
        <select name="stage" required>
          <option value="">—</option>
          ${c.stages.map((label, i) => `<option value="${i}">${label}</option>`).join('')}
        </select>
      </label>
      <label>${c.decision}
        <select name="choice" required>
          <option value="">—</option><option value="yes">${c.yes}</option><option value="no">${c.no}</option>
        </select>
      </label>
      <label hidden>${c.date} <input type="date" name="date" disabled></label>
      <button class="btn-ghost" type="submit">${c.submit}</button>
    </form>
    <div hidden>
      <label>${c.share}<textarea readonly rows="4"></textarea></label>
      <button class="btn-ice" type="button">${c.copy}</button>
      <span role="status"></span>
    </div>`;
  const form = panel.querySelector('form');
  const { choice, date } = form.elements;
  const output = panel.querySelector('div');
  const message = output.querySelector('textarea');
  const status = output.querySelector('[role=status]');
  form.addEventListener('input', () => {
    output.hidden = true;
    message.value = status.textContent = '';
    date.min = localDay();
    date.required = choice.value === 'yes';
    date.disabled = date.parentElement.hidden = !date.required;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    date.min = localDay();
    if (!form.reportValidity()) return;
    const reply = pilotResponse(links, Object.fromEntries(new FormData(form)));
    if (!reply) return;
    message.value = reply;
    output.hidden = false;
    message.focus();
  });
  output.querySelector('button').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(message.value);
      status.textContent = c.copied;
    } catch {
      message.select();
      status.textContent = c.manual;
    }
  });
  parent.after(panel);
}
