'use strict';
// Read-only Portal of Power testing over HID and USB. Only ready, activate and query ID block 1.
// ID facts: github.com/Texthead1/Skylander-IDs README blob c1ef44a2ae88568dcd15976896ca692d6bd6e21a.
window.P2WSkylanders = (() => {
  const portal = { vendorId: 0x1430, productId: 0x0150 };
  const hex = n => n.toString(16).toUpperCase().padStart(4, '0');

  const xbox360 = { vendorId: 0x1430, productId: 0x1f17 };
  const xboxOne = [0x09aa, 0x09ab].map(productId => ({ vendorId: 0x1430, productId }));
  // Xbox One GIP report format (experimental): github.com/arkeyan-forge/forge
  // docs/runtime/host/portal.md. Only the portal client on a known device.
  function oneTransport(device) {
    const iface = device.configuration.interfaces.find(({ alternate: a }) =>
      a.interfaceClass === 0xff && a.interfaceSubclass === 0x47 && a.interfaceProtocol === 0xd0);
    const endpoint = direction => iface?.alternate.endpoints.find(e =>
      e.direction === direction && e.type === 'interrupt' && e.packetSize >= 34);
    const input = endpoint('in'), output = endpoint('out');
    if (!input || !output) throw Error('interface');
    let sequence = 0;
    async function frame(type, flags, payload, seq = (sequence = sequence % 255 + 1)) {
      const bytes = new Uint8Array([type, flags, seq, payload.length, ...payload]);
      const result = await device.transferOut(output.endpointNumber, bytes);
      if (result.status !== 'ok' || result.bytesWritten !== bytes.length) throw Error('transfer');
    }
    const powerOn = () => frame(5, 0x20, [0]);
    return {
      interfaceNumber: iface.interfaceNumber, input, powerOn,
      send(command) {
        const payload = new Uint8Array(30);
        payload.set(command);
        return frame(0x21, 0, payload);
      },
      async unwrap(data) {
        if (data.byteLength < 4) return;
        const type = data.getUint8(0), flags = data.getUint8(1), seq = data.getUint8(2);
        // Only single-packet client zero. GIP may pad the length with a zero byte.
        if (flags & 0xcf) return;
        let length = data.getUint8(3), offset = 4;
        if (length & 128) {
          if (data.byteLength < 5 || data.getUint8(4) !== 0) return;
          length &= 127;
          offset++;
        }
        if (offset + length > data.byteLength) return;
        if (flags & 0x10) await frame(1, 0x20, [0, type, flags & 0x20, length, 0, 0, 0, 0, 0], seq);
        if (type === 2 && (flags & 0x20)) await powerOn();
        if (type === 0x21 && !(flags & 0x20) && length <= 30)
          return new DataView(data.buffer, data.byteOffset + offset, length);
      }
    };
  }

  // Ready report IDs from Texthead1/Skylanders-Portal-IDs. The store's
  // Xbox 360 Traptanium also returned 02 1A on physical hardware.
  const early = 'Best for single-piece characters. SWAP Force pairs may miss a half. No trap slot.';
  const swap = 'Single-piece characters and assembled SWAP Force pairs. Use a portal with a slot for traps.';
  const full = 'All six character generations, SWAP Force pairs, traps in the slot, vehicles and Creation Crystals. Test one at a time.';
  function portalInfo(bytes, xbox) {
    const code = (bytes[1] << 8) | bytes[2];
    switch (code) {
      case 0x0128: case 0x0129: case 0x012c: return ["Spyro's Adventure", early];
      case 0x0134: return ["Spyro's Adventure / Giants", early];
      case 0x0202: return ['SWAP Force', 'This 3DS model normally uses infrared. Browser scanning requires a USB data connection.'];
      case 0x0227: if (xbox === 'One') return ['Traptanium · Trap Team', full]; break;
      case 0x0214:
        if (xbox === 'One' && bytes[3] === 3 && bytes[4] === 2) return ['SuperChargers', full];
        break;
      case 0x013c: case 0x0148: return ['Giants', early];
      case 0x013d: return ['Giants / Battlegrounds', early];
      case 0x0140: return ['Battlegrounds', early];
      case 0x0203: return ['SWAP Force', swap];
      case 0x0218: case 0x021b: return ['Traptanium · Trap Team', full];
      case 0x021a: if (xbox === '360') return ['Traptanium · Trap Team', full]; break;
      case 0x020a:
        if (bytes[3] === 3 && bytes[4] === 2) return ['SuperChargers', full];
        if (bytes[3] === 5 && bytes[4] === 8) return ['Imaginators', swap];
    }
    return ['Model unconfirmed', 'Check the underside label and the figure guide below.'];
  }

  function identify(bytes, names) {
    if (bytes.length < 19 || bytes[0] !== 0x51 || ![0x10, 0x20].includes(bytes[1] & 0xf0) || bytes[2] !== 1
        || bytes.slice(3, 19).every(x => x === 0) || bytes.slice(3, 19).every(x => x === 255)) return null;
    const character = bytes[3] | (bytes[4] << 8);
    const variant = bytes[15] | (bytes[16] << 8);
    const key = character + ':' + variant;
    const name = names[key] || '';
    const half = character >= 1000 && character <= 1015 ? 'Bottom' :
      character >= 2000 && character <= 2015 ? 'Top' : '';
    return { character, variant, name, half, key };
  }

  // Share the catalog handoff across readers. A name lookup alone never
  // counts as a scan. Only show a reader for a line with a supported adapter.
  const series = {
    skylanders: { name: 'Skylanders', example: 'Trigger Happy', reader: 'skyPanel' },
    infinity: { name: 'Disney Infinity', example: 'Jack Sparrow' },
    amiibo: { name: 'amiibo', example: 'Link' },
    dimensions: { name: 'LEGO Dimensions', example: 'Gandalf' }
  };

  function mount(search) {
    const el = id => document.getElementById(id);
    const button = el('skyConnect'), results = el('skyResults');
    const selector = el('toySeries'), input = el('toyName');
    function lookup(view, line, name) {
      const term = name.trim().replace(/\s+/g, ' ');
      if (!term) return;
      const prefix = series[line].name;
      search(view, term.toLowerCase().startsWith(prefix.toLowerCase() + ' ') ? term : prefix + ' ' + term);
    }
    function selectSeries() {
      disconnect();
      const selected = series[selector.value];
      input.value = '';
      input.placeholder = 'e.g. ' + selected.example;
      for (const line of Object.values(series)) {
        if (line.reader) el(line.reader).hidden = line !== selected;
      }
      el('toyHint').textContent = selected.reader ? 'Search by name or test a Skylander below.' :
        selected.name + ' supports name lookup only. Check the figure and variant before pricing.';
    }
    selector.addEventListener('change', selectSeries);
    el('toyForm').addEventListener('submit', event => {
      event.preventDefault();
      lookup(event.submitter?.value === 'floor' ? 'floor' : 'trade', selector.value, input.value);
    });
    const hid = navigator.hid, usb = navigator.usb;
    const connections = [
      { button, filters: [portal], api: hid },
      { button: el('skyXbox'), xbox: '360', filters: [xbox360], api: usb },
      { button: el('skyOne'), xbox: 'One', filters: xboxOne, api: usb }
    ];
    function controls(active) {
      for (const option of connections) {
        option.button.disabled = !option.api || !!active && option !== active;
        option.button.textContent = option === active ? 'Disconnect' : option.label;
      }
    }
    function showModel(session, bytes) {
      const [name, guide] = portalInfo(bytes || [], session.xbox);
      const handheld = bytes && (bytes[1] === 1 && bytes[2] === 0x34 || bytes[1] === 2 && bytes[2] === 2);
      const family = session.xbox ? 'Xbox ' + session.xbox : handheld ? 'Nintendo 3DS' :
        bytes && name !== 'Model unconfirmed' ? 'Wii / Wii U / PS3 / PS4 USB' : 'Standard USB';
      el('skyModelName').textContent = family + ' · ' + name + (bytes ? ' · ID ' + hex(bytes[1] * 256 + bytes[2]) : '');
      el('skyCompatibility').textContent = guide;
      el('skyModel').hidden = false;
    }
    let current, names;
    function status(state, label, title, detail) {
      el('skyReader').dataset.state = state;
      el('skyState').textContent = label;
      el('skyTitle').textContent = title;
      el('skyDetail').textContent = detail;
    }
    function disconnect() {
      const old = current;
      current = null;
      if (!old) return;
      clearTimeout(old.watch);
      clearTimeout(old.readyTimer);
      clearInterval(old.health);
      clearTimeout(old.debounce);
      for (const tag of old.tags.values()) clearTimeout(tag.timer);
      if (old.device) {
        if (!old.xbox) old.device.removeEventListener('inputreport', old.report);
        if (old.device.opened) old.device.close().catch(() => {});
      }
      results.replaceChildren();
      el('skyModel').hidden = true;
      controls();
      status('', 'Disconnected', 'Connect your Portal of Power', 'Read-only testing. No figure data is changed.');
    }

    function showTag(title, note, query) {
      const row = document.createElement('div'), info = document.createElement('div');
      row.className = 'panel';
      info.className = 'sky-info';
      const heading = document.createElement('h2'), meta = document.createElement('p');
      heading.textContent = title;
      meta.textContent = note;
      meta.className = 'muted';
      info.append(heading, meta);
      row.append(info);
      if (query) {
        const actions = document.createElement('div');
        actions.className = 'toolbar';
        for (const [view, label] of [['trade','Search Trade-In'], ['floor','Search Floor Pricing']]) {
          const action = document.createElement('button');
          action.type = 'button';
          action.className = view === 'trade' ? 'btn' : 'btn primary';
          action.textContent = label;
          action.addEventListener('click', () => lookup(view, 'skylanders', query));
          actions.append(action);
        }
        row.append(actions);
      }
      results.append(row);
    }

    function render(session) {
      const tags = [...session.tags.values()];
      results.replaceChildren();
      if (!tags.length) {
        status('ok', 'Portal connected', 'Place a figure on the portal', 'Keep the figure still until the test finishes.');
        return;
      }
      const figures = tags.map(tag => tag.figure).filter(Boolean);
      const missing = tags.some(tag => tag.failed);
      const waiting = tags.some(tag => !tag.figure && !tag.failed);
      const unknown = figures.some(f => !f.name);
      const top = figures.find(f => f.half === 'Top'), bottom = figures.find(f => f.half === 'Bottom');
      const pair = top && bottom && figures.length === 2;
      const partial = (top || bottom) && !pair;
      const matched = pair && top.character - bottom.character === 1000 && top.variant === bottom.variant;
      if (waiting) status('busy', 'Figure detected', 'Checking the figure ID…', 'Leave the figure on the portal.');
      else if (missing) status('warn', 'Detected only', 'Could not confirm the figure ID',
        'Lift and replace the figure. If a known working figure also fails, this portal may only support detection in your browser.');
      else if (unknown) status('warn', 'ID read twice', 'Variant not in the catalog', 'Check the figure manually before pricing.');
      else if (partial) status('warn', 'SWAP Force', 'Check both halves', 'Place just one assembled figure on the portal.');
      else if (pair && !matched) status('warn', 'Both IDs read', 'Different SWAP Force halves', 'Check the combination before pricing.');
      else status('ok', 'Read successful', pair ? 'Both halves identified' : figures.length === 1 ? 'Figure identified' : 'Multiple figures identified',
        'Check the physical variant before pricing. Lift the figure to test the next one.');

      if (matched && !unknown && !missing && !waiting) {
        const suffix = top.name.match(/ \(.+\)$/)?.[0] || '';
        const base = bottom.name.replace(/^(Dark|Legendary|Nitro|Enchanted|Jade|Quickdraw) /, '');
        const name = (suffix ? top.name.slice(0, -suffix.length) : top.name) + ' ' + base;
        showTag(name, 'Top and bottom match · SWAP Force', name);
        return;
      }
      for (const f of figures) {
        const info = 'ID ' + f.character + ' · Variant ' + hex(f.variant);
        showTag((f.half ? f.half + ' · ' : '') + (f.name || 'Unknown figure'), info, !f.half && f.name);
      }
    }

    function start(session) {
      const device = session.device;
      const send = (...command) => {
        if (session.one) return session.one.send(command).catch(() => usbError(session));
        if (session.xbox) {
          // Xbox 360 interface 0, interrupt OUT 02 and IN 81. Only R, A and Q.
          const frame = new Uint8Array(20);
          frame.set([0x0b, 0x14, ...command]);
          return device.transferOut(2, frame).then(result => {
            if (result.status !== 'ok' || result.bytesWritten !== frame.length) usbError(session);
          }).catch(() => usbError(session));
        }
        const report = new Uint8Array(32);
        report.set(command);
        return device.sendReport(0, report);
      };
      function query(tag) {
        tag.attempts++;
        const prefix = tag.alternate ? 0x20 : 0x10;
        tag.timer = setTimeout(() => {
          if (tag.attempts === 1) { tag.alternate = true; query(tag); return; }
          tag.failed = true;
          render(session);
        }, 1500);
        send(0x51, prefix | tag.slot, 1).catch(() => {});
      }
      function reconcile(mask) {
        if (current !== session) return;
        for (let slot = 0; slot < 16; slot++) {
          const present = mask & (1 << (slot * 2));
          const existing = session.tags.get(slot);
          if (present && !existing) {
            const tag = { slot, attempts: 0 };
            session.tags.set(slot, tag);
            query(tag);
          } else if (!present && existing) {
            clearTimeout(existing.timer);
            session.tags.delete(slot);
          }
        }
        render(session);
      }
      session.report = event => {
        if (current !== session) return;
        const data = event.data;
        if (data.byteLength >= 3 && data.getUint8(0) === 0x52) {
          showModel(session, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
          if (session.xbox) activate();
          return;
        }
        if (data.byteLength < 5 || (session.xbox && !session.active)) return;
        if (data.getUint8(0) === 0x53) {
          session.lastReport = Date.now();
          const mask = data.getUint32(1, true) & 0x55555555;
          if (mask === session.mask) return;
          // A fast replacement can reuse a slot during the debounce interval.
          for (const [slot, tag] of session.tags) {
            if (!(mask & (1 << (slot * 2)))) {
              clearTimeout(tag.timer);
              session.tags.delete(slot);
            }
          }
          clearTimeout(session.watch);
          clearTimeout(session.debounce);
          session.mask = mask;
          session.debounce = setTimeout(() => reconcile(mask), 100);
        } else if (data.getUint8(0) === 0x51) {
          const slot = data.getUint8(1) & 15, tag = session.tags.get(slot);
          if (!tag || tag.failed || tag.figure || !(session.mask & (1 << (slot * 2)))) return;
          const figure = identify(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), names);
          if (!figure) return;
          clearTimeout(tag.timer);
          if (!tag.first) { tag.first = figure.key; query(tag); return; }
          if (tag.first !== figure.key) tag.failed = true;
          else tag.figure = figure;
          render(session);
        }
      };
      showModel(session);
      if (!session.xbox) device.addEventListener('inputreport', session.report);
      status('busy', 'USB connected', 'Waiting for the portal…', 'Keep this tab open.');
      session.watch = setTimeout(() => {
        status('warn', 'No portal response', 'No status reports received', 'Close other portal apps and reconnect. This USB model may not support direct browser access.');
      }, 3500);
      // Never leave a successful test on screen if the portal stops responding.
      session.health = setInterval(() => {
        if (current !== session || !session.lastReport || Date.now() - session.lastReport < 3500) return;
        disconnect();
        status('warn', 'Signal lost', 'Reconnect the portal', 'No recent status reports. Test the figure again after reconnecting.');
      }, 1000);
      function activate() {
        if (current !== session || session.active) return;
        clearTimeout(session.readyTimer);
        session.active = true;
        send(0x41, 1).catch(() => {});
      }
      // An immediate Activate can swallow the Xbox 360 Ready reply. Wait for
      // the model, but still start reading if this revision never sends it.
      if (session.xbox) {
        readXbox(session);
        if (current !== session) return;
        const ready = () => {
          if (current !== session) return;
          session.readyTimer = setTimeout(activate, 650);
          send(0x52);
        };
        if (session.one) session.one.powerOn().then(ready).catch(() => usbError(session));
        else ready();
      } else send(0x52).catch(() => {}).then(activate);
    }

    function usbError(session) {
      if (current !== session) return;
      disconnect();
      status('warn', 'Portal unavailable', 'Reconnect the Xbox ' + session.xbox + ' portal', 'Close other portal apps, then unplug and reconnect the portal. Check that Windows is using WinUSB.');
    }

    async function readXbox(session) {
      try {
        while (current === session) {
          const input = session.one?.input;
          const { status: state, data } = await session.device.transferIn(input?.endpointNumber ?? 1, input?.packetSize ?? 32);
          if (current !== session) return;
          if (state !== 'ok' || !data) return usbError(session);
          if (session.one) {
            const report = await session.one.unwrap(data);
            if (report) session.report({ data: report });
            continue;
          }
          if (data.byteLength < 5 || data.getUint8(0) !== 11 || data.getUint8(1) !== 20) continue;
          session.report({ data: new DataView(data.buffer, data.byteOffset + 2, data.byteLength - 2) });
        }
      } catch { usbError(session); }
    }

    async function connect(option) {
      const { xbox, filters } = option;
      if (current) return disconnect();
      const session = current = { tags: new Map(), xbox };
      controls(option);
      status('busy', 'Connecting', 'Choose your portal', 'Select the USB Portal of Power in the browser window.');
      try {
        const device = xbox ? await usb.requestDevice({ filters })
          : (await hid.requestDevice({ filters }))[0];
        if (session !== current) return;
        if (!device) { disconnect(); return; }
        if (!filters.some(f => device.vendorId === f.vendorId && device.productId === f.productId)) throw Error();
        session.selected = true;
        if (!names) {
          const response = await fetch('skylander-ids.json?v=20261212', { signal: AbortSignal.timeout(7000) });
          if (!response.ok) throw Error('catalog');
          names = await response.json();
        }
        if (session !== current) return;
        await device.open();
        if (session !== current) { if (current?.device !== device) await device.close(); return; }
        session.device = device;
        if (xbox) {
          if (!device.configuration) await device.selectConfiguration(1);
          if (current !== session) return;
          if (xbox === 'One') session.one = oneTransport(device);
          await device.claimInterface(session.one?.interfaceNumber ?? 0);
          if (current !== session) return;
        }
        start(session);
      } catch (error) {
        if (session !== current) return;
        disconnect();
        if (!session.selected && error.name === 'NotFoundError') return;
        if (error.message === 'interface') return status('warn', 'Unsupported connection', 'Xbox One interface unavailable',
          'The selected portal does not expose the expected USB endpoints. Try a different portal.');
        if (!names && (error.message === 'catalog' || error.name === 'TimeoutError'))
          status('warn', 'Catalog unavailable', 'Could not load figure names', 'Check your connection and retry.');
        else if (xbox) status('warn', 'Connection unavailable', 'Could not open Xbox ' + xbox + ' portal', 'Check WinUSB on this PC, close other portal apps and reconnect. Allow USB access when prompted.');
        else status('warn', 'Connection unavailable', 'Could not open the portal', 'Close other portal apps and try again. Allow browser access when prompted.');
      }
    }

    for (const option of connections) {
      option.label = option.button.textContent;
      if (option.api) option.button.addEventListener('click', () => connect(option));
    }
    controls();
    selectSeries();
    if (!hid && !usb) {
      status('warn', 'Browser unsupported', 'Open this page in desktop Chrome or Edge', 'This browser does not offer USB HID access.');
    } else {
      const unplug = event => { if (event.device === current?.device) disconnect(); };
      hid?.addEventListener('disconnect', unplug);
      usb?.addEventListener('disconnect', unplug);
      window.addEventListener('pagehide', disconnect);
    }
    return { disconnect };
  }
  return { mount };
})();
