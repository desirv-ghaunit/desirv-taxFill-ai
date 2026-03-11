import { initializeApp, getApp, getApps } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: (import.meta as any).env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: (import.meta as any).env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  projectId: (import.meta as any).env.VITE_FIREBASE_PROJECT_ID?.trim(),
  storageBucket: (import.meta as any).env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
  messagingSenderId: (import.meta as any).env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
  appId: (import.meta as any).env.VITE_FIREBASE_APP_ID?.trim(),
  measurementId: (import.meta as any).env.VITE_FIREBASE_MEASUREMENT_ID?.trim(),
};

// Check if the config is valid and not just placeholders
// Firebase API keys typically start with 'AIza'
const isConfigValid = 
  typeof firebaseConfig.apiKey === 'string' && 
  firebaseConfig.apiKey.startsWith('AIza') &&
  firebaseConfig.apiKey.length > 20 &&
  !firebaseConfig.apiKey.includes("YOUR_") &&
  !firebaseConfig.apiKey.includes("VITE_");

// Log missing config in development
if (!isConfigValid) {
  console.warn("Firebase configuration is missing or invalid. Authentication will be disabled. Please set VITE_FIREBASE_API_KEY (should start with AIza).");
}

let auth: ReturnType<typeof getAuth> | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (isConfigValid) {
  try {
    const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
    auth = getAuth(app);
    googleProvider = new GoogleAuthProvider();
  } catch (error) {
    console.error("Error initializing Firebase:", error);
  }
}

export { auth, googleProvider, isConfigValid };
