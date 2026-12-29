// Everything that talks to Firebase. Same project as eServices (firebase-config.js), same "admins" list.
//   alerts/{IAID}   one document per alert, public to read, admins only to write
//   alerts/{IAID}/audio/{n}  the spoken message, recorded once when the alert was sent (mu-law bytes, in parts)
//   ias/counter     { live, test } the last numbers used, admins only
if (typeof FIREBASE_CONFIG === 'undefined') throw new Error('firebase-config.js did not load');
const V = 'https://www.gstatic.com/firebasejs/10.12.2/';
const [A, F] = await Promise.all([import(V + 'firebase-app.js'), import(V + 'firebase-firestore.js')]);
const app = A.initializeApp(FIREBASE_CONFIG);
const db = F.getFirestore(app);

const toDate = t => t?.toDate ? t.toDate() : (t ? new Date(t) : null);
const shape = d => {
  const x = d.data();
  return { ...x, id: d.id, issuedAt: toDate(x.issuedAt), expiresAt: toDate(x.expiresAt), endedAt: toDate(x.endedAt) };
};
export const isActive = a => a.status === 'active' && (!a.expiresAt || a.expiresAt > new Date());

export async function listAlerts(n = 40) {
  const s = await F.getDocs(F.query(F.collection(db, 'alerts'), F.orderBy('issuedAt', 'desc'), F.limit(n)));
  return s.docs.map(shape);
}
export async function getAlert(id) {
  const d = await F.getDoc(F.doc(db, 'alerts', id));
  return d.exists() ? shape(d) : null;
}

// ---- admin ----
let H, auth;
async function authMod() {
  if (!H) { H = await import(V + 'firebase-auth.js'); auth = H.getAuth(app); }
  return H;
}
export async function onUser(cb) { await authMod(); H.onAuthStateChanged(auth, cb); }
export async function signIn(email, pw) { await authMod(); return H.signInWithEmailAndPassword(auth, email, pw); }
export async function signOut() { await authMod(); return H.signOut(auth); }
export async function isAdmin(uid) { return (await F.getDoc(F.doc(db, 'admins', uid))).exists(); }

export async function peekCounter() {
  const d = await F.getDoc(F.doc(db, 'ias', 'counter'));
  return { live: 0, test: 0, ...(d.exists() ? d.data() : {}) };
}

// build(number) must return the alert document (with .iaid). The number is taken inside a transaction,
// so two admins sending at the same moment can never get the same IAID. parts: the recording, in pieces.
// The alert and its recording are saved together, so an alert never goes out without its recording
export async function sendAlert(test, build, parts = []) {
  return F.runTransaction(db, async tx => {
    const cref = F.doc(db, 'ias', 'counter');
    const c = await tx.get(cref);
    const key = test ? 'test' : 'live';
    const n = ((c.exists() && c.data()[key]) || 0) + 1;
    const a = build(n);
    const aref = F.doc(db, 'alerts', a.iaid);
    if ((await tx.get(aref)).exists()) throw new Error('An alert with IAID ' + a.iaid + ' already exists');
    tx.set(cref, { [key]: n }, { merge: true });
    parts.forEach((bytes, i) => tx.set(F.doc(db, 'alerts', a.iaid, 'audio', String(i)), { i, data: F.Bytes.fromUint8Array(bytes) }));
    tx.set(aref, {
      ...a,
      audioParts: parts.length,
      issuedAt: F.Timestamp.fromDate(a.issuedAt),
      expiresAt: a.expiresAt ? F.Timestamp.fromDate(a.expiresAt) : null,
      status: 'active', endedAt: null,
    });
    return a;
  });
}
export async function endAlert(id) {
  await F.updateDoc(F.doc(db, 'alerts', id), { status: 'ended', endedAt: F.serverTimestamp() });
}
