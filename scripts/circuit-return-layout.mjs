import assert from 'node:assert/strict';

export async function verifyReturnLayout(browser, origin, { verifyDoor = false, setup } = {}) {
  const page = await browser.newPage({ locale: 'pt-PT' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await setup?.(page);
    const snapshot = await fetch(`${origin}/api/snapshot`, { signal: AbortSignal.timeout(8000) });
    assert.ok(snapshot.ok);
    const event = `event: snapshot\ndata: ${JSON.stringify(await snapshot.json())}\n\n`;
    // Keep repeated office navigations independent of the live SSE reconnect window.
    await page.route(`${origin}/api/stream`, route => route.fulfill({ contentType: 'text/event-stream', body: event }));
    let signedIn = false;
    let signOuts = 0;
    await page.route(origin + '/api/circuit/account', async route => {
      switch (route.request().postDataJSON().action) {
        case 'status': return route.fulfill({ json: signedIn
          ? { state: 'signed_in', profile: { name: 'Aurora', id: 'profile-test' } }
          : { state: 'signed_out' } });
        case 'logout':
          if (++signOuts === 1) return route.fulfill({ status: 503, json: { state: 'unavailable' } });
          signedIn = false;
          return route.fulfill({ json: { state: 'signed_out' } });
        case 'google_available': return route.fulfill({ json: { enabled: false } });
        default: throw new Error('Unexpected account action');
      }
    });
    const tools = page.getByRole('button', { name: 'Mais ferramentas', exact: true });
    const profile = page.getByRole('button', { name: 'Menu de perfil', exact: true });
    const enter = page.getByRole('button', { name: 'Entrar no Circuit', exact: true });
    const back = page.getByRole('button', { name: 'Voltar ao Circuit', exact: true });
    const logout = page.getByRole('button', { name: 'Terminar sessão', exact: true });
    const menu = page.locator('#office-tools');
    const selectStatus = () => page.waitForResponse(r => r.url().endsWith('/api/circuit/account') && r.request().postDataJSON()?.action === 'status');
    const toolbar = () => page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = selector => {
        const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      };
      const journal = document.querySelector('.ui-feed').getBoundingClientRect();
      return {
        // Live journal entries can change the panel's height independently of the toolbar.
        stable: [...['.ui-topbar__left', '.on-call-camera', '.on-call-usage', '.on-call-launches'].map(box),
          [journal.x, journal.bottom, journal.width].map(Math.round)],
        anchor: box('.on-call-menu__trigger'),
      };
    });
    for (const width of [360, 431, 700, 701, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      signedIn = false;
      await Promise.all([selectStatus(), page.goto(origin + '/')]);
      await enter.waitFor();
      assert.equal(await tools.getAttribute('aria-expanded'), 'false');
      assert.equal(await menu.locator('.on-call-circuit-entry').count(), 0);
      assert.equal(await enter.locator('svg').getAttribute('data-bitbuddies-control'), 'circuitEnter');
      const entry = await enter.boundingBox();
      assert.equal(await logout.count(), 0);
      const guest = await toolbar();
      assert.ok(guest.anchor[0] + guest.anchor[2] < entry.x, `Tools to the left of the Circuit at ${width}px`);
      assert.ok(entry.x + entry.width <= width);

      signedIn = true;
      await Promise.all([selectStatus(), page.goto(origin + '/')]);
      await profile.waitFor();
      assert.equal(await tools.count(), 0);
      assert.equal(await page.locator('.ui-topbar__right > .on-call-circuit-return').count(), 0);
      const member = await toolbar();
      // Quotas can arrive from the live office between captures and move the
      // camera into a second row.
      if (member.stable[2][2] === guest.stable[2][2]) {
        assert.deepEqual(member.stable, guest.stable, `Stable office chrome at ${width}px`);
      }
      assert.equal(member.anchor[0], Math.round(entry.x), `The portrait occupies the right slot at ${width}px`);
      assert.equal(member.anchor[2], member.anchor[3], 'The profile button is round');
      await profile.click();
      assert.equal(await menu.locator('.on-call-profile__name').textContent(), 'Aurora');
      assert.ok(await back.isVisible());
      assert.equal(await menu.locator('.on-call-tool:visible').last().getAttribute('aria-label'), 'Terminar sessão');
      assert.equal(await enter.count(), 0);
      assert.ok(await menu.evaluate(panel => panel.getBoundingClientRect().left >= 0 && panel.getBoundingClientRect().right <= innerWidth));
      await page.keyboard.press('Escape');
      assert.equal(await profile.getAttribute('aria-expanded'), 'false');
      assert.ok(await profile.evaluate(el => document.activeElement === el));
    }

    await page.goto(origin + '/');
    await profile.waitFor();
    assert.equal(await back.count(), 0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frames = await profile.locator('.on-call-profile__frames').evaluate(track => ({
      count: track.childElementCount,
      grid: track.firstElementChild.getAttribute('viewBox'),
      running: track.getAnimations()[0]?.playState,
    }));
    assert.deepEqual(frames, { count: 4, grid: '0 0 16 16', running: 'running' });

    await profile.click();
    await logout.click();
    await page.getByText('Não foi possível terminar sessão no Circuit. Tenta novamente.', { exact: true }).waitFor({ state: 'attached' });
    assert.ok(await logout.isEnabled());
    await Promise.all([
      page.waitForEvent('framenavigated', frame => frame === page.mainFrame() && frame.url() === origin + '/'),
      logout.click(),
    ]);
    assert.equal(signOuts, 2);
    await tools.click();
    assert.ok(await enter.isVisible());
    assert.equal(await logout.count(), 0);
    const settings = menu.getByRole('button', { name: 'Definições', exact: true });
    await settings.click();
    await page.locator('#ui-settings').waitFor({ state: 'visible' });

    for (const mode of ['login', 'register', 'google']) {
      await page.goto(`${origin}/circuit/${mode}/?view=app`);
      const office = page.getByRole('link', { name: 'Voltar ao escritório', exact: true });
      assert.equal(await office.getAttribute('href'), '/');
      await Promise.all([page.waitForURL(origin + '/'), office.click()]);
      await tools.waitFor();
    }

    if (verifyDoor) {
      signedIn = true;
      await page.goto(origin + '/?from=circuit');
      const destination = new URL('/circuit/?from=office', origin).href;
      await page.route(destination, route => route.fulfill({ contentType: 'text/html', body: '<title>Circuit</title>' }));
      await profile.click();
      await back.locator('svg').evaluate(svg => {
        const frames = [];
        new MutationObserver(() => {
          frames.push(svg.dataset.bitbuddiesFrame ?? 'rest');
          sessionStorage.setItem('test-circuit-return-frames', frames.join(','));
        }).observe(svg, { attributes: true, attributeFilter: ['data-bitbuddies-frame'] });
      });
      await back.press('Enter');
      await page.waitForURL(destination);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('test-circuit-return-frames')), '0,1,2,3,rest');
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
