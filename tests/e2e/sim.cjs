/* A simulated ncSender for the Tiling window: serves plugin/config.html inside a page shaped
   like an ncSender dialog and answers the HTTP API the window uses. It keeps a file store,
   the loaded program, the plugin's settings and the machine's work offset. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const THEME = `
:root { --color-surface:#1c222d; --color-surface-muted:#222a37; --color-border:#343d4d;
  --color-text-primary:#e6ecf2; --color-text-secondary:#94a3b8; --color-accent:#4090f7;
  --color-success:#43a047; --color-danger:#e53935; }
html,body { margin:0; min-height:100%; background:#090b0f; font-family:-apple-system,'Segoe UI',sans-serif; }
.app-bar { height:44px; background:#1c222d; border-bottom:1px solid #343d4d; color:#94a3b8; display:flex; align-items:center; padding:0 16px; font-size:14px; }
.app-bar b { color:#e6e9ef; margin-right:18px; }
/* ncSender's own plugin dialog (PluginDialog.vue): its rules, with their strength, are part of what the window has to live with */
:root { --gap-sm:8px; --gap-md:16px; --radius-small:6px; }
.plugin-dialog-backdrop[data-v] { position:fixed; inset:0; background:rgba(0,0,0,.5); display:flex; justify-content:center; align-items:center; z-index:99; }
.plugin-dialog-container[data-v] { background:var(--color-surface); border-radius:16px; box-shadow:0 25px 50px -12px rgba(0,0,0,.25),0 0 0 1px rgba(255,255,255,.1); width:auto; min-width:320px; max-height:85vh; display:flex; flex-direction:column; overflow:hidden; }
.plugin-dialog[data-v] { display:flex; flex-direction:column; height:100%; overflow:hidden; }
.plugin-dialog-header[data-v] { display:flex; justify-content:space-between; align-items:center; padding:var(--gap-md); border-bottom:1px solid var(--color-border); flex-shrink:0; }
.plugin-dialog-content[data-v] { flex:1; overflow-y:auto; display:flex; flex-direction:column; color:var(--color-text-primary); }
.plugin-dialog-content[data-v] h1,.plugin-dialog-content[data-v] h2,.plugin-dialog-content[data-v] h3,.plugin-dialog-content[data-v] h4,.plugin-dialog-content[data-v] h5,.plugin-dialog-content[data-v] h6 { margin-top:0; color:var(--color-text-primary); }
.plugin-dialog-content[data-v] p { margin:var(--gap-sm) 0; line-height:1.5; }
.plugin-dialog-content[data-v] button { background:var(--color-accent); color:white; border:none; padding:var(--gap-sm) var(--gap-md); border-radius:var(--radius-small); cursor:pointer; font-weight:500; transition:opacity .2s ease; }
.plugin-dialog-content[data-v] button:hover { opacity:.9; }`;

class Sender {
  constructor(o) {
    o = o || {};
    this.files = Object.assign({}, o.files);          // path -> text
    this.job = null;                                   // { filename, status, isTemporary, sourceFile }
    this.current = '';
    this.settings = o.settings === undefined ? { wholeParts: false } : o.whole || !o.settings || typeof o.settings !== 'object' ? o.settings : Object.assign({ wholeParts: false }, o.settings);   // most checks are about tiles split at their edges
    this.fw = Object.assign({ 22: '11', 23: '0', 32: '0', 130: '855', 131: '1250', 132: '120' }, o.fw);
    this.status = 'Idle';
    this.mpos = [-600, -900, -20];
    this.wco = [-840, -1240, -60];
    this.commands = []; this.saves = []; this.loads = []; this.puts = [];
    this.update = { hasUpdate: false, currentVersion: '0.1.0', latestVersion: '0.1.0', releaseNotes: '' };
    this.fail = {};                                    // name -> true: that call answers 500
    this.closed = 0;
    this.workspace = 'G54'; this.inch = false;         // what the controller has active now
    this.reply = null;                                 // an answer to the next command in place of success
    this.frozen = false;                               // ncSender does not show a new offset
    this.saveMs = 0;
    this.units = o.units || 'metric'; this.tools = o.tools || [];
    this.jog = !!o.jog;                                // ncSender's own jog elements are there
  }
  loadStored(p) { this.current = this.files[p]; this.job = { filename: path.posix.basename(p), status: null, isTemporary: false, sourceFile: p }; }
  loadTemp(name, text, source) { this.current = text; this.job = { filename: name, status: null, isTemporary: true, sourceFile: source || null }; }
  state() {
    const w = this.mpos.map((v, i) => v - this.wco[i]);
    return { machineState: { status: this.status, MPos: this.mpos.join(','), WCO: this.wco.join(','), WPos: w.join(','), workspace: this.workspace }, jobLoaded: this.job };
  }
  command(cmd) {
    this.commands.push(cmd);
    if (this.reply) return this.reply;                 // ncSender answers 200 for a refused command too
    if (/G21/.test(cmd)) this.inch = false;
    const w = /G5[4-9]/.exec(cmd); if (w) this.workspace = w[0];
    const m = /G10 L20 P(\d) X(-?[\d.]+) Y(-?[\d.]+)$/.exec(cmd);
    const u = this.inch ? 25.4 : 1;
    if (m && !this.frozen && (m[1] === '0' || 53 + Number(m[1]) === Number(this.workspace.slice(1)))) { this.wco[0] = this.mpos[0] - parseFloat(m[2]) * u; this.wco[1] = this.mpos[1] - parseFloat(m[3]) * u; }
    return { status: 'success' };
  }
  page() {
    const html = fs.readFileSync(path.join(ROOT, 'plugin', 'config.html'), 'utf8');
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + THEME +
      '</style></head><body><div class="app-bar"><b>ncSender</b> Machine &nbsp;&middot;&nbsp; Plugins</div><div class="plugin-dialog-backdrop" data-v><div class="plugin-dialog-container" data-v><div class="plugin-dialog" data-v><div class="plugin-dialog-header" data-v><h3>Tiling</h3><button>&times;</button></div><div class="plugin-dialog-content" data-v>' +
      (this.jog ? '<script>["nc-step-control","nc-jog-control"].forEach(function(n){customElements.define(n,class extends HTMLElement{connectedCallback(){this.textContent=n;}});});</scr' + 'ipt>' : '') +
      html.replace(/__SERVER_PORT__/g, '0') + '</div></div></div></div><script>window.__closed=0;window.addEventListener("message",function(e){if(e.data&&e.data.type==="close-plugin-dialog")window.__closed++;});</scr' + 'ipt></body></html>';
  }
  listen() {
    const srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      const json = (obj, code) => { const b = JSON.stringify(obj); res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(b); };
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let data = {};
        try { data = body ? JSON.parse(body) : {}; } catch (e) { data = {}; }
        if (req.method === 'GET') {
          if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(this.page()); }
          else if (p === '/api/server-state') { this.fail.state ? json({ error: 'down' }, 500) : json(this.state()); }
          else if (p === '/api/firmware') { this.fail.firmware ? json({ error: 'not connected' }, 500) : json({ settings: Object.fromEntries(Object.entries(this.fw).filter((e) => e[1] != null).map(([k, v]) => [k, { value: v }])) }); }
          else if (p === '/api/settings') this.fail.settings ? json({ error: 'x' }, 500) : json({ unitsPreference: this.units });
          else if (p === '/api/tools') this.fail.tools ? json({ error: 'x' }, 500) : json(this.tools);
          else if (p.endsWith('/check-update')) json(this.update);
          else if (p.endsWith('/settings') && p.startsWith('/api/plugins/')) json(this.settings);
          else if (p === '/api/gcode-files/current/download') { if (!this.job) { res.writeHead(404); res.end('No file loaded'); } else { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(this.current); } }
          else if (p === '/api/gcode-files/file') { const f = this.files[url.searchParams.get('path')]; f === undefined ? json('File not found', 404) : json({ content: f }); }
          else json({ error: 'not found' }, 404);
        } else if (req.method === 'POST') {
          if (p === '/api/send-command') json(this.command(data.command || ''));
          else if (p === '/api/gcode-files/file/save') {
            if (this.fail.save) return json({ error: 'disk full' }, 500);
            setTimeout(() => { this.files[data.path] = data.content; this.saves.push(data.path); json({ success: true }); }, this.saveMs);
          } else if (p === '/api/gcode-files/load') {
            if (this.files[data.path] === undefined) return json({ error: 'File not found: ' + data.path }, 404);
            this.loads.push(data.path); this.loadStored(data.path); json({ success: true });
          } else if (p.endsWith('/update')) json({ success: true });
          else json({ error: 'not found' }, 404);
        } else if (req.method === 'PUT') {
          this.puts.push(data); this.settings = data; json({ success: true });
        } else json({ error: 'not found' }, 404);
      });
    });
    return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => { this.server = srv; this.url = 'http://127.0.0.1:' + srv.address().port + '/'; resolve(this); }));
  }
  stop() { if (this.server) this.server.close(); }
}
module.exports = { Sender };
