/** Capture test-only ERP screens through a headless Chrome DevTools connection. */
const fs = require('node:fs');
const path = require('node:path');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const sessionDir = process.argv[2];
  const base = process.argv[3];
  const outputDir = process.argv[4];
  if (!sessionDir || !base || !outputDir) throw new Error('Usage: node capture-review-screens.js SESSION_DIR BASE_URL OUTPUT_DIR');
  const credentials = JSON.parse(fs.readFileSync(path.join(sessionDir, 'credentials.json'), 'utf8'));
  fs.mkdirSync(outputDir, { recursive: true });
  const response = await fetch(`http://127.0.0.1:9224/json/new?${encodeURIComponent(base)}`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Chrome target creation failed: ${response.status}`);
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let serial = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const navigate = async (route) => {
    await call('Page.navigate', { url: new URL(route, base).href });
    await delay(2600);
    await evaluate('window.scrollTo(0, 0)');
    await delay(100);
  };
  const screenshot = async (name) => {
    const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(outputDir, `${name}.png`), Buffer.from(result.data, 'base64'));
    const state = await evaluate('({url: location.pathname, width: innerWidth, overflowX: document.documentElement.scrollWidth > innerWidth + 1, text: document.body.innerText.slice(0, 100)})');
    console.log(`${name}: ${state.url} ${state.width}px overflowX=${state.overflowX} ${state.text.replace(/\s+/g, ' ').slice(0, 55)}`);
  };

  try {
    await call('Page.enable');
    await call('Runtime.enable');
    await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigate('/login');
    await screenshot('login-desktop');
    const login = await evaluate(`(async () => {
      const response = await fetch('/api/auth/login', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(${JSON.stringify(credentials)}) });
      if (!response.ok) return { status: response.status };
      const stationsResponse = await fetch('/api/stations');
      if (!stationsResponse.ok) return { status: stationsResponse.status };
      const stations = await stationsResponse.json();
      if (stations.length) localStorage.setItem('pumperp.station', JSON.stringify(stations[0]));
      return { status: 200, stationCount: stations.length };
    })()`);
    if (login.status !== 200 || login.stationCount !== 1) throw new Error(`Browser demo login failed (${login.status}, stations=${login.stationCount})`);
    await navigate('/businesses');
    await screenshot('business-hub-desktop');
    const addBusinessOpened = await evaluate(`(() => { const button = [...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === 'Add business'); button?.click(); return !!button; })()`);
    if (!addBusinessOpened) throw new Error('Add business action is missing');
    await delay(350);
    await screenshot('business-onboarding-type-desktop');
    await evaluate(`[...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === 'Continue')?.click()`);
    await delay(250);
    const linkedFields = await evaluate(`[...document.querySelectorAll('label[for]')].filter((label) => document.getElementById(label.htmlFor)).length`);
    if (linkedFields < 3) throw new Error('Business onboarding fields are not linked to their labels');
    await screenshot('business-onboarding-details-desktop');
    await evaluate(`[...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === 'Continue')?.click()`);
    await delay(150);
    const validation = await evaluate(`document.querySelector('[role="alert"]')?.textContent || ''`);
    if (!validation.includes('business name')) throw new Error('Business onboarding did not explain the missing name');
    await evaluate(`document.querySelector('input[placeholder^="e.g. Al-Madina"]')?.focus()`);
    await call('Input.insertText', { text: 'Review Only Business' });
    await evaluate(`[...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === 'Continue')?.click()`);
    await delay(250);
    const reviewReady = await evaluate(`document.body.innerText.includes('Review your business') && document.body.innerText.includes('Review Only Business')`);
    if (!reviewReady) throw new Error('Business onboarding review step did not show entered details');
    await screenshot('business-onboarding-review-desktop');
    await evaluate(`document.querySelector('button[aria-label="Close"]')?.click()`);
    await delay(200);
    const comparisonOpened = await evaluate(`(() => { const button = [...document.querySelectorAll('button')].find((element) => element.textContent?.includes('Compare books')); button?.click(); return !!button; })()`);
    if (!comparisonOpened) throw new Error('Business comparison action is missing');
    await delay(3200);
    const comparison = await evaluate(`({ rows: document.querySelectorAll('table tbody tr').length, text: document.querySelector('table')?.innerText || '' })`);
    if (comparison.rows !== 7 || comparison.text.includes('Loading...') || comparison.text.includes('Unavailable')) throw new Error(`Business comparison did not load all seven company books (${comparison.rows} rows)`);
    await screenshot('business-comparison-desktop');
    const businessRoutes = await evaluate(`(async () => {
      const response = await fetch('/api/organizations/hub');
      if (!response.ok) return [];
      return (await response.json()).filter((business) => ['AUTO_PARTS','ASPHALT_PLANT','CONTRACTOR'].includes(business.businessType)).map((business) => ({ id: business.id, type: business.businessType }));
    })()`);
    for (const business of businessRoutes) {
      await navigate(`/businesses/${business.id}`);
      await screenshot(`${business.type.toLowerCase().replace('_', '-')}-desktop`);
      const shell = await evaluate(`({ navigation: !!document.querySelector('nav[aria-label="Business modules"]'), switcher: !!document.querySelector('button[aria-label="Switch business"]'), search: document.body.innerText.includes('Find a module'), profile: !!document.querySelector('button[aria-label="Profile menu"]') })`);
      if (!shell.navigation || !shell.switcher || !shell.search || !shell.profile) throw new Error(`${business.type} shared shell controls are incomplete: ${JSON.stringify(shell)}`);
      if (business.type === 'AUTO_PARTS') {
        await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Wholesale order')?.click()`);
        await delay(200);
        const orderForm = await evaluate(`document.body.innerText.includes('New wholesale order') && !!document.querySelector('input[aria-label="Unit rate"]')`);
        if (!orderForm) throw new Error('Auto parts wholesale order form did not open');
        await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Cancel')?.click()`);
      }
      if (business.type === 'CONTRACTOR') {
        await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Update progress'))?.click()`);
        await delay(200);
        const progressForm = await evaluate(`document.body.innerText.includes('Completion %') && !!document.querySelector('input[type="number"][max="100"]')`);
        if (!progressForm) throw new Error('Contractor progress form did not open');
        await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Cancel')?.click()`);
      }
    }
    await navigate('/');
    await screenshot('pump-dashboard-desktop');
    const desktopRobot = await evaluate(`(() => { const button = document.querySelector('button[aria-label="Open Northstar AI"]'); const rect = button?.getBoundingClientRect(); return { image: !!button?.querySelector('img[src*="northstar-robot"]'), width: rect?.width, height: rect?.height, tooltip: button?.querySelector('[role="tooltip"]')?.textContent?.trim(), right: rect ? innerWidth - rect.right : null, bottom: rect ? innerHeight - rect.bottom : null }; })()`);
    if (!desktopRobot.image || desktopRobot.width !== 76 || desktopRobot.height !== 76 || desktopRobot.tooltip !== 'Ask Northstar AI' || Math.abs(desktopRobot.right - 24) > 1 || Math.abs(desktopRobot.bottom - 24) > 1) throw new Error(`Desktop robot launcher is incorrect: ${JSON.stringify(desktopRobot)}`);
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const reducedMotion = await evaluate(`getComputedStyle(document.querySelector('.northstar-robot-float')).animationName`);
    if (reducedMotion !== 'none') throw new Error('Robot animation does not respect reduced motion');
    await call('Emulation.setEmulatedMedia', { features: [] });
    for (const [name, route] of [
      ['meter-reading-desktop', '/meter-reading'],
      ['tank-dips-desktop', '/tank-dips'],
      ['credit-sales-desktop', '/credit-sales'],
      ['purchases-desktop', '/purchases'],
      ['customer-ledgers-desktop', '/khata'],
      ['denomination-desktop', '/denomination'],
      ['day-close-desktop', '/day-close'],
      ['reports-desktop', '/reports'],
    ]) { await navigate(route); await screenshot(name); }
    for (const [width, height, name] of [
      [1920, 1080, 'pump-dashboard-1920'],
      [1024, 768, 'pump-dashboard-1024'],
      [768, 900, 'pump-dashboard-768'],
      [390, 844, 'pump-dashboard-mobile'],
    ]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1024 });
      await navigate('/');
      await screenshot(name);
      if (width === 390) {
        const quickNav = await evaluate(`({ links: document.querySelectorAll('nav[aria-label="Mobile quick navigation"] a').length, visible: !!document.querySelector('nav[aria-label="Mobile quick navigation"]') })`);
        if (!quickNav.visible || quickNav.links < 3) throw new Error('Mobile quick navigation did not render permitted actions');
      }
    }
    const robotLauncher = await evaluate(`(() => { const button = document.querySelector('button[aria-label="Open Northstar AI"]'); const image = button?.querySelector('img[src*="northstar-robot"]'); const rect = button?.getBoundingClientRect(); return { image: !!image, width: rect?.width, height: rect?.height, right: rect ? innerWidth - rect.right : null, bottom: rect ? innerHeight - rect.bottom : null }; })()`);
    if (!robotLauncher.image || robotLauncher.width !== 60 || robotLauncher.height !== 60 || Math.abs(robotLauncher.right - 24) > 1 || Math.abs(robotLauncher.bottom - 24) > 1) throw new Error(`Mobile robot launcher is misplaced: ${JSON.stringify(robotLauncher)}`);
    await evaluate(`document.querySelector('button[aria-label="Open Northstar AI"]')?.click()`);
    await delay(350);
    const assistantOpen = await evaluate(`!!document.querySelector('[role="dialog"][aria-label="Northstar AI assistant"]')`);
    if (!assistantOpen) throw new Error('Mobile AI navigation did not open the assistant');
    const headerAvatar = await evaluate(`!!document.querySelector('[role="dialog"][aria-label="Northstar AI assistant"] img[src*="northstar-robot"]')`);
    if (!headerAvatar) throw new Error('Chat header is missing the robot avatar');
    await screenshot('mobile-assistant');
    await evaluate(`document.querySelector('[aria-label="Close assistant"]')?.click()`);
    await evaluate(`document.querySelector('button[aria-label="Open Northstar AI"]')?.focus()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await delay(350);
    const keyboardOpened = await evaluate(`({ open: !!document.querySelector('[role="dialog"][aria-label="Northstar AI assistant"]'), focused: document.activeElement?.getAttribute('aria-label') })`);
    if (!keyboardOpened.open || keyboardOpened.focused !== 'Message the ERP assistant') throw new Error(`Keyboard Enter did not open and focus the assistant: ${JSON.stringify(keyboardOpened)}`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await delay(100);
    const keyboardClosed = await evaluate(`({ closed: !document.querySelector('[role="dialog"][aria-label="Northstar AI assistant"]'), focused: document.activeElement?.getAttribute('aria-label') })`);
    if (!keyboardClosed.closed || keyboardClosed.focused !== 'Open Northstar AI') throw new Error(`Keyboard Escape did not close the assistant and restore launcher focus: ${JSON.stringify(keyboardClosed)}`);
    await navigate('/businesses');
    await screenshot('business-hub-mobile');
    await navigate('/');
    await evaluate(`document.querySelector('[aria-label="Open menu"]')?.click()`);
    await delay(350);
    const assistantHidden = await evaluate(`(() => { const button = [...document.querySelectorAll('[aria-label="Open Northstar AI"]')].find((element) => !element.closest('nav')); return !button || getComputedStyle(button).display === 'none' || getComputedStyle(button.parentElement).display === 'none'; })()`);
    if (!assistantHidden) throw new Error('Assistant overlaps the mobile navigation drawer');
    await screenshot('mobile-navigation');
  } finally {
    socket.close();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
