import { initializeApp } from "firebase/app";
import { getAuth, setPersistence, browserLocalPersistence } from "firebase/auth";

// Firebase web config is not a secret: it only identifies which Firebase
// project to talk to. Actual access control happens server-side, where the
// backend verifies each ID token against this same project.
const firebaseConfig = {
  apiKey: "AIzaSyBWWE0vyjEH6dPSycWm1jo7sQ5_TzVnd7U",
  authDomain: "tbone-kamah-official.firebaseapp.com",
  projectId: "tbone-kamah-official",
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
setPersistence(auth, browserLocalPersistence);
