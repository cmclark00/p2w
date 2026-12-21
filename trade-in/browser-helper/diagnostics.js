'use strict';
// Extension-private IndexedDB survives worker restarts. One transaction per
// operation keeps simultaneous worker writes and popup clears serialized.
function ebayLog(event, clear = false) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('p2w-ebay-diagnostics', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('log');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('log', 'readwrite');
        const store = tx.objectStore('log');
        const read = store.get('events');
        let rows;
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(rows);
        read.onsuccess = () => {
          const cutoff = Date.now() - 7 * 86400000;
          rows = clear ? [] : (read.result || []).filter(r => r.end >= cutoff);
          if (event) rows.push(event);
          rows = rows.sort((a, b) => a.end - b.end).slice(-500);
          if (clear || event || rows.length !== read.result?.length) store.put(rows, 'events');
        };
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

// Called once per owned tab. Never pass page data or wait on storage.
function recordEbayRead(kind, start, outcome) {
  ebayLog({ kind, start, end: Date.now(), outcome }).catch(() => {});
}

function ebayIncidents(rows) {
  const incidents = [], pending = new Map();
  for (const [i, row] of rows.entries()) {
    const current = pending.get(row.kind);
    if (row.outcome === 'error') {
      if (current) { current.errors++; continue; }
      const prior = rows.slice(0, i).filter(r => r.end >= row.end - 3600000);
      const searches = prior.filter(r => r.kind === 'search').length;
      const incident = { kind: row.kind, first: row.end, errors: 1, searches, items: prior.length - searches };
      pending.set(row.kind, incident);
      incidents.push(incident);
    } else if (current && row.outcome === 'read' && row.start >= current.first) {
      current.next = row.end;
      pending.delete(row.kind);
    }
  }
  return incidents.reverse();
}
