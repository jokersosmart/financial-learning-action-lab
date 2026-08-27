import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertResearchNote, InsertUser, researchNotes, users } from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

export const researchWorkspaces = ["scenario", "strategy", "contribution", "advisor", "selection"] as const;
export type ResearchWorkspace = (typeof researchWorkspaces)[number];

type ResearchNotePayload = {
  title: string;
  settingsJson: string;
};

function requireDb<T>(db: T | null): T {
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  return db;
}

export async function listResearchNotes(userId: number, workspace?: ResearchWorkspace) {
  const db = requireDb(await getDb());
  const condition = workspace
    ? and(eq(researchNotes.userId, userId), eq(researchNotes.workspace, workspace))
    : eq(researchNotes.userId, userId);

  return db
    .select({
      id: researchNotes.id,
      workspace: researchNotes.workspace,
      title: researchNotes.title,
      settingsJson: researchNotes.settingsJson,
      createdAt: researchNotes.createdAt,
      updatedAt: researchNotes.updatedAt,
    })
    .from(researchNotes)
    .where(condition)
    .orderBy(desc(researchNotes.updatedAt), desc(researchNotes.id))
    .limit(50);
}

export async function createResearchNote(userId: number, workspace: ResearchWorkspace, payload: ResearchNotePayload) {
  const db = requireDb(await getDb());
  const values: InsertResearchNote = { userId, workspace, ...payload };
  const result = await db.insert(researchNotes).values(values);
  const insertedId = Number(result[0]?.insertId);

  if (!Number.isInteger(insertedId) || insertedId < 1) throw new Error("RESEARCH_NOTE_CREATE_FAILED");
  return getResearchNoteForUser(userId, insertedId);
}

export async function getResearchNoteForUser(userId: number, id: number) {
  const db = requireDb(await getDb());
  const results = await db
    .select({
      id: researchNotes.id,
      workspace: researchNotes.workspace,
      title: researchNotes.title,
      settingsJson: researchNotes.settingsJson,
      createdAt: researchNotes.createdAt,
      updatedAt: researchNotes.updatedAt,
    })
    .from(researchNotes)
    .where(and(eq(researchNotes.id, id), eq(researchNotes.userId, userId)))
    .limit(1);

  return results[0] ?? null;
}

export async function updateResearchNote(userId: number, id: number, payload: ResearchNotePayload) {
  const db = requireDb(await getDb());
  const result = await db
    .update(researchNotes)
    .set(payload)
    .where(and(eq(researchNotes.id, id), eq(researchNotes.userId, userId)));

  if (result[0]?.affectedRows !== 1) return null;
  return getResearchNoteForUser(userId, id);
}

export async function removeResearchNote(userId: number, id: number) {
  const db = requireDb(await getDb());
  const result = await db
    .delete(researchNotes)
    .where(and(eq(researchNotes.id, id), eq(researchNotes.userId, userId)));

  return result[0]?.affectedRows === 1;
}
