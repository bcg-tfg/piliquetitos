const firebaseConfig = {
  apiKey: "AIzaSyBYVXi_Jc85gSZLob_WInUzGZWORSB5sq0",
  authDomain: "piliquetitos.firebaseapp.com",
  projectId: "piliquetitos",
  storageBucket: "piliquetitos.firebasestorage.app",
  messagingSenderId: "191582806504",
  appId: "1:191582806504:web:ba36d76328c24774b5c45d"
};

let db;
let firebaseReady = false;

window.initFirebase = function() {
  try {
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    firebaseReady = true;
    console.log('[Firebase] Conectado a piliquetitos');
    return true;
  } catch (err) {
    console.error('[Firebase] Error:', err);
    return false;
  }
}

window.saveFirebaseState = async function(dateKey, stops) {
  if (!firebaseReady) return;
  try {
    await db.collection('rutas').doc(dateKey).set({ 
      fecha: dateKey, 
      stops: stops, 
      actualizado: firebase.firestore.FieldValue.serverTimestamp() 
    });
  } catch (err) {
    console.error('[Firebase] Error guardando ruta:', err);
  }
}
