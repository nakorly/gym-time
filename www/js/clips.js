// Videos filmed during a workout wait here, on the phone, until the workout
// has been saved to the account and the video can be attached to the lift.
// (They are too big for the app's normal storage, so they get a small
// database of their own.)

const DB = 'gymtime-clips';
const STORE = 'clips';

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, work) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const clips = {
  put: (key, blob) => run('readwrite', (store) => store.put(blob, key)),
  get: (key) => run('readonly', (store) => store.get(key)).catch(() => null),
  remove: (key) => run('readwrite', (store) => store.delete(key)).catch(() => {}),
};
