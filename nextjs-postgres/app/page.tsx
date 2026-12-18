import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";

// Render on every request: the database is only reachable at runtime.
export const dynamic = "force-dynamic";

type Note = { id: number; body: string; created_at: Date };

async function addNote(formData: FormData) {
  "use server";
  const body = String(formData.get("body") ?? "").trim().slice(0, 500);
  if (body) {
    await db().query("INSERT INTO notes (body) VALUES ($1)", [body]);
  }
  revalidatePath("/");
}

export default async function Home() {
  const { rows: notes } = await db().query<Note>(
    "SELECT id, body, created_at FROM notes ORDER BY id DESC LIMIT 50",
  );

  return (
    <main>
      <h1>Notes</h1>
      <form action={addNote}>
        <input name="body" placeholder="Write a note" maxLength={500} required />
        <button type="submit">Add</button>
      </form>
      {notes.length === 0 ? (
        <p>No notes yet.</p>
      ) : (
        <ul>
          {notes.map((note) => (
            <li key={note.id}>
              {note.body}
              <time dateTime={note.created_at.toISOString()}>
                {note.created_at.toISOString().slice(0, 16).replace("T", " ")}
              </time>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
