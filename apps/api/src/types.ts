export type User = { id: string; email: string; passwordHash: string; createdAt: string };
export type Chunk = { id: string; documentId: string; userId: string; text: string; page?: number; embedding?: number[]; terms: string[] };
export type DocumentRecord = { id: string; userId: string; filename: string; mimeType: string; size: number; storageName: string; createdAt: string; chunkCount: number };
export type Source = { chunkId: string; documentId: string; filename: string; page?: number; excerpt: string };
export type Message = { id: string; role: "user" | "assistant"; content: string; sources?: Source[]; createdAt: string };
export type Chat = { id: string; userId: string; title: string; messages: Message[]; createdAt: string; updatedAt: string };
export type DB = { users: User[]; documents: DocumentRecord[]; chunks: Chunk[]; chats: Chat[] };
