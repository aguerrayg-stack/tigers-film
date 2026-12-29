import Link from "next/link";
import NewGameForm from "@/components/NewGameForm";

export const metadata = { title: "Add a game" };

export default async function NewGame({ searchParams }: PageProps<"/games/new">) {
  const start = (await searchParams).kind === "scouting" ? "scouting" : "game";
  return (
    <div className="mx-auto max-w-lg card">
      <h1 className="mb-4 text-xl font-bold">Add a game</h1>
      <NewGameForm key={start} start={start} />
      <p className="mt-4 border-t border-line pt-4 text-sm">Have stats for several games? <Link href="/import" className="font-semibold text-accent hover:underline">Import them together</Link></p>
    </div>
  );
}
