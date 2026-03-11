import { initializeApp } from "firebase/app";
import { getFirestore, collection, addDoc, serverTimestamp, query, where, getDocs, doc, updateDoc, getDoc } from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

export interface TaxDocumentMetadata {
  fileName: string;
  mimeType: string;
  uploadedAt: any;
  userId: string;
  status: 'pending' | 'processed' | 'error';
  extractedDataId?: string;
}

export interface ExtractedTaxInfo {
  personalInfo: {
    firstName?: string;
    lastName?: string;
    ssn?: string;
    address?: string;
  };
  income: {
    w2?: any[];
    interest1099INT?: any[];
  };
  metadataId: string;
  userId: string;
  processedAt: any;
}

export const firestoreService = {
  /**
   * Store document metadata
   */
  async storeMetadata(metadata: Omit<TaxDocumentMetadata, 'uploadedAt'>) {
    try {
      const docRef = await addDoc(collection(db, "documentMetadata"), {
        ...metadata,
        uploadedAt: serverTimestamp(),
      });
      return docRef.id;
    } catch (error) {
      console.error("Error adding document metadata: ", error);
      throw error;
    }
  },

  /**
   * Store extracted tax information
   */
  async storeExtractedInfo(info: Omit<ExtractedTaxInfo, 'processedAt'>) {
    try {
      const docRef = await addDoc(collection(db, "extractedTaxInfo"), {
        ...info,
        processedAt: serverTimestamp(),
      });
      
      // Update metadata with the extracted data ID
      if (info.metadataId) {
        const metadataRef = doc(db, "documentMetadata", info.metadataId);
        await updateDoc(metadataRef, {
          extractedDataId: docRef.id,
          status: 'processed'
        });
      }
      
      return docRef.id;
    } catch (error) {
      console.error("Error adding extracted tax info: ", error);
      throw error;
    }
  },

  /**
   * Get documents for a user
   */
  async getUserDocuments(userId: string) {
    try {
      const q = query(collection(db, "documentMetadata"), where("userId", "==", userId));
      const querySnapshot = await getDocs(q);
      return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
      console.error("Error getting user documents: ", error);
      throw error;
    }
  },

  /**
   * Get extracted info by metadata ID
   */
  async getExtractedInfoByMetadataId(metadataId: string) {
    try {
      const q = query(collection(db, "extractedTaxInfo"), where("metadataId", "==", metadataId));
      const querySnapshot = await getDocs(q);
      if (querySnapshot.empty) return null;
      const doc = querySnapshot.docs[0];
      return { id: doc.id, ...doc.data() };
    } catch (error) {
      console.error("Error getting extracted info: ", error);
      throw error;
    }
  }
};
