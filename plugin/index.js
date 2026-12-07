import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const resolveServerPort = (pluginSettings = {}, appSettings = {}) => {
  const appPort = Number.parseInt(appSettings?.senderPort, 10);
  if (Number.isFinite(appPort)) {
    return appPort;
  }
  const pluginPort = Number.parseInt(pluginSettings?.port, 10);
  if (Number.isFinite(pluginPort)) {
    return pluginPort;
  }
  return 8090;
};

// No logging through the plugin context here: it has crashed the
// packaged ncSender app in other plugins. console.log is safe.
export async function onLoad(ctx) {

  ctx.registerToolMenu('Tiling', async () => {
    const storedSettings = ctx.getSettings() || {};
    const appSettings = ctx.getAppSettings() || {};
    const serverPort = resolveServerPort(storedSettings, appSettings);

    let html = readFileSync(join(__dirname, 'config.html'), 'utf-8');
    html = html.replace(/__SERVER_PORT__/g, String(serverPort));

    ctx.showDialog('Tiling', html, { closable: true, width: '960px' });
  }, { clientOnly: true, icon: 'icon.png' });
}

export function onUnload() {
  console.log('[PLUGIN:community.tiling] Tiling plugin unloaded');
}
