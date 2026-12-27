import Link from "next/link";
import NewGameForm from "@/components/NewGameForm";

export const metadata = { title: "Add a game" };

export default function NewGame() {
  return (
    <div className="mx-auto max-w-lg card">
      <h1 className="mb-4 text-xl font-bold">Add a game</h1>
      <NewGameForm />
      <p className="mt-4 border-t border-line pt-4 text-sm">Have stats for several games? <Link href="/import" className="font-semibold text-accent hover:underline">Import them together</Link></p>
    </div>
  );
}
