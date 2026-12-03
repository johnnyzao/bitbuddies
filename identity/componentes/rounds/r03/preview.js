(() => {
  const root = document.documentElement;
  const themeButtons = document.querySelectorAll('[data-theme-value]');
  themeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const value = button.dataset.themeValue || 'dia';
      root.dataset.theme = value;
      themeButtons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    });
  });

  // Identity R03 PopupShell behavior (entrance 230ms, exit 125ms, focus return).
  class PopupShell {
    constructor(el, modal = true, onClose = null) {
      this.el = el;
      this.modal = modal;
      this.onClose = onClose;
      this.motion = null;
      this.opener = null;

      el.addEventListener('cancel', (event) => {
        event.preventDefault();
        this.close();
      });

      if (modal) {
        const outside = (event) => {
          if (event.target !== el) return false;
          const rect = el.getBoundingClientRect();
          return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
        };
        let startedOutside = false;
        el.addEventListener('pointerdown', (event) => { startedOutside = outside(event); });
        el.addEventListener('click', (event) => {
          if (startedOutside && outside(event)) this.close();
          startedOutside = false;
        });
      }
    }

    show(opener) {
      if (this.el.open) return;
      this.opener = opener || document.activeElement;
      if (this.modal) this.el.showModal();
      else this.el.show();
      const motion = this.play([
        { transform: 'translateY(8px) scale(.98)', opacity: 0 },
        { offset: 0.72, transform: 'translateY(-1px) scale(1)', opacity: 1 },
        { transform: 'translateY(0) scale(1)', opacity: 1 },
      ], 230);
      motion.finished.then(() => {
        if (this.motion === motion) this.reset();
      }, () => {});
    }

    close() {
      if (!this.el.open || this.el.dataset.closing) return;
      const { transform, opacity } = getComputedStyle(this.el);
      this.el.dataset.closing = 'true';
      const motion = this.play([
        { transform, opacity },
        { transform: 'translateY(4px) scale(.98)', opacity: 0 },
      ], 125);
      motion.finished.then(() => {
        if (this.motion !== motion) return;
        this.reset();
        this.el.close();
        if (this.onClose) this.onClose();
        if (this.opener && typeof this.opener.focus === 'function') this.opener.focus();
      }, () => {});
    }

    play(frames, duration) {
      if (this.motion) this.motion.cancel();
      this.motion = this.el.animate(frames, { duration, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
      return this.motion;
    }

    reset() {
      if (this.motion) this.motion.cancel();
      this.motion = null;
      delete this.el.dataset.closing;
    }
  }

  const shells = new Map();
  document.querySelectorAll('dialog.bb-popup').forEach((dialog) => {
    const isLapse = dialog.id === 'dialog-lapse';
    const shell = new PopupShell(dialog, !isLapse, isLapse ? () => {
      lapseToggle.setAttribute('aria-expanded', 'false');
      lapseToggle.textContent = 'Abrir Reprodução';
    } : null);
    shells.set(dialog.id, shell);
    dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => shell.close());
    });
  });

  document.querySelectorAll('[data-open-dialog]').forEach((button) => {
    button.addEventListener('click', () => {
      const shell = shells.get(button.dataset.openDialog);
      if (shell) shell.show(button);
    });
  });

  // First Escape clears history search filter; second closes the dialog.
  const historySearch = document.getElementById('history-search');
  const historyItems = Array.from(document.querySelectorAll('#history-list li'));
  const filterHistory = () => {
    const q = historySearch.value.trim().toLowerCase();
    historyItems.forEach((item) => {
      item.hidden = q.length > 0 && !item.textContent.toLowerCase().includes(q);
    });
  };
  historySearch.addEventListener('input', filterHistory);
  historySearch.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && historySearch.value) {
      event.preventDefault();
      event.stopPropagation();
      historySearch.value = '';
      filterHistory();
    }
  });

  // Non-modal Replay bar toggle
  const lapseToggle = document.getElementById('toggle-lapse');
  const lapseBack = document.getElementById('lapse-back');
  const lapseShell = shells.get('dialog-lapse');
  lapseToggle.addEventListener('click', () => {
    if (lapseShell.el.open) {
      lapseShell.close();
    } else {
      lapseShell.show(lapseToggle);
      lapseToggle.setAttribute('aria-expanded', 'true');
      lapseToggle.textContent = 'Fechar Reprodução';
    }
  });
  lapseBack.addEventListener('click', () => lapseShell.close());

  // Floating room rename popover (R03 + R02)
  const roomNameEl = document.getElementById('current-room-name');
  const renameInput = document.getElementById('rename-input');
  const renameHint = document.getElementById('rename-hint');
  const renameApply = document.getElementById('rename-apply');
  const renameError = document.getElementById('rename-error');
  let savedName = roomNameEl.textContent.trim();

  const clearRenameError = () => {
    renameInput.removeAttribute('aria-invalid');
    renameHint.classList.remove('is-error');
    renameHint.textContent = 'Enter guarda · Esc repõe o nome atual.';
  };

  const commitRename = () => {
    const next = renameInput.value.trim();
    if (!next) {
      renameInput.setAttribute('aria-invalid', 'true');
      renameHint.classList.add('is-error');
      renameHint.textContent = 'Escreve um nome ou prime Esc para cancelar.';
      renameInput.focus();
      return;
    }
    savedName = next;
    roomNameEl.textContent = savedName;
    clearRenameError();
    renameHint.textContent = `Guardado como «${savedName}».`;
  };

  renameInput.addEventListener('input', clearRenameError);
  renameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitRename();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      renameInput.value = savedName;
      clearRenameError();
    }
  });
  renameApply.addEventListener('click', commitRename);
  renameError.addEventListener('click', () => {
    renameInput.setAttribute('aria-invalid', 'true');
    renameHint.classList.add('is-error');
    renameHint.textContent = 'O servidor não respondeu · tenta novamente.';
    renameInput.focus();
  });
})();
