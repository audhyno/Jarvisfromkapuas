import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  BLUEPRINT_LIMITS,
  ConversationThread,
  IntelligenceModeType,
  StoredChatMessage,
  sanitizeConversationTitle,
  sanitizeFirestoreDocId,
  sanitizeMessageText,
  sanitizePreviewSnippet,
} from './utils/marketAndAssistantLogic';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export { onAuthStateChanged, signInWithPopup, signOut };
export type { User };

function toEpochMs(value: unknown, fallbackMs: number): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return fallbackMs;
}

/**
 * Creates or idempotently saves a conversation document in Firestore adhering strictly to firebase-blueprint.json
 */
export async function createCloudConversation(
  user: User,
  thread: ConversationThread
): Promise<void> {
  const convId = sanitizeFirestoreDocId(thread.id);
  const path = `conversations/${convId}`;
  try {
    await setDoc(doc(db, 'conversations', convId), {
      ownerId: user.uid,
      title: sanitizeConversationTitle(thread.title),
      lastMessagePreview: sanitizePreviewSnippet(thread.lastMessagePreview),
      mode: thread.mode,
      messageCount: Math.max(0, Math.min(10000, Math.floor(thread.messageCount))),
      pinned: Boolean(thread.pinned),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Updates metadata on an existing conversation document in Firestore
 */
export async function updateCloudConversationMeta(
  threadId: string,
  updates: {
    title: string;
    lastMessagePreview: string;
    mode: IntelligenceModeType;
    messageCount: number;
    pinned: boolean;
  }
): Promise<void> {
  const convId = sanitizeFirestoreDocId(threadId);
  const path = `conversations/${convId}`;
  try {
    await updateDoc(doc(db, 'conversations', convId), {
      title: sanitizeConversationTitle(updates.title),
      lastMessagePreview: sanitizePreviewSnippet(updates.lastMessagePreview),
      mode: updates.mode,
      messageCount: Math.max(0, Math.min(10000, Math.floor(updates.messageCount))),
      pinned: Boolean(updates.pinned),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Appends or updates a single message in `/conversations/{conversationId}/messages/{messageId}`
 */
export async function saveCloudChatMessage(
  user: User,
  conversationId: string,
  msg: StoredChatMessage
): Promise<void> {
  const convId = sanitizeFirestoreDocId(conversationId);
  const msgId = sanitizeFirestoreDocId(msg.id);
  const path = `conversations/${convId}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      ownerId: user.uid,
      conversationId: convId,
      role: msg.role === 'user' ? 'user' : 'model',
      text: sanitizeMessageText(msg.text),
      timestampLabel: String(msg.timestamp || 'Live WIB').slice(
        0,
        BLUEPRINT_LIMITS.TIMESTAMP_LABEL_MAX_LEN
      ),
      modelUsed: String(msg.modelUsed || '').slice(
        0,
        BLUEPRINT_LIMITS.MODEL_USED_MAX_LEN
      ),
      mode:
        msg.mode === 'thinking' || msg.mode === 'fast' || msg.mode === 'live'
          ? msg.mode
          : 'search',
      notice: String(msg.notice || '').slice(0, BLUEPRINT_LIMITS.NOTICE_MAX_LEN),
      sequence: Math.max(0, Math.floor(msg.sequence || Date.now())),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Loads all messages for a specific conversation owned by the current user.
 * Uses a single-field filter on the subcollection and sorts in memory to avoid composite index errors.
 */
export async function fetchCloudConversationMessages(
  user: User,
  conversationId: string
): Promise<StoredChatMessage[]> {
  const convId = sanitizeFirestoreDocId(conversationId);
  const path = `conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', convId, 'messages'),
      where('ownerId', '==', user.uid)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          role: (d.role === 'user' ? 'user' : 'model') as 'user' | 'model',
          text: String(d.text || ''),
          timestamp: String(d.timestampLabel || 'Live WIB'),
          sequence: typeof d.sequence === 'number' ? d.sequence : Date.now(),
          modelUsed: d.modelUsed ? String(d.modelUsed) : undefined,
          mode: d.mode || 'search',
          notice: d.notice ? String(d.notice) : undefined,
        };
      })
      .sort((a, b) => a.sequence - b.sequence);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Deletes a conversation and its messages from Firestore
 */
export async function deleteCloudConversation(
  user: User,
  conversationId: string
): Promise<void> {
  const convId = sanitizeFirestoreDocId(conversationId);
  const messagesPath = `conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', convId, 'messages'),
      where('ownerId', '==', user.uid)
    );
    const snap = await getDocs(q);
    for (const msgDoc of snap.docs) {
      await deleteDoc(doc(db, 'conversations', convId, 'messages', msgDoc.id));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, messagesPath);
  }

  const convPath = `conversations/${convId}`;
  try {
    await deleteDoc(doc(db, 'conversations', convId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convPath);
  }
}

/**
 * Subscribes to the user's conversation threads in real time
 */
export function subscribeToUserConversations(
  user: User,
  onUpdate: (
    cloudThreadsMeta: Array<Omit<ConversationThread, 'messages'>>
  ) => void
): () => void {
  const path = 'conversations';
  const q = query(
    collection(db, 'conversations'),
    where('ownerId', '==', user.uid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const now = Date.now();
      const threads = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const mode: IntelligenceModeType =
          d.mode === 'thinking' || d.mode === 'fast' ? d.mode : 'search';
        return {
          id: docSnap.id,
          title: String(d.title || 'Percakapan J.A.R.V.I.S.'),
          lastMessagePreview: String(d.lastMessagePreview || ''),
          mode,
          messageCount: typeof d.messageCount === 'number' ? d.messageCount : 1,
          pinned: Boolean(d.pinned),
          createdAtMs: toEpochMs(d.createdAt, now),
          updatedAtMs: toEpochMs(d.updatedAt, now),
        };
      });
      onUpdate(threads);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
