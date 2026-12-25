// The worker of the offline page: Python and the service run here, away from drawing and touch. See offline.js.
importScripts('offline_host.js');
let host = null;
onmessage = async ({ data: m }) => {
  if (m.start) {
    try {
      host = await startOfflineHost({ pyodide: m.start, begin: m.begin, dear: m.dear, load: async (src) => importScripts(src), say: (kind, text) => postMessage({ kind, text }), onState: (state) => postMessage({ state }) });
      postMessage({ ready: true });
    } catch (e) {
      postMessage({ failed: String((e && e.message) || e) });
    }
    return;
  }
  try { const answer = await host.request(...m.what); postMessage({ id: m.id, answer }, [answer.body.buffer]); } catch (e) { postMessage({ id: m.id, error: String((e && e.message) || e) }); }
};
