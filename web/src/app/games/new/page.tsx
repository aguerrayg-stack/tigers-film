import NewGameForm from "@/components/NewGameForm";

export const metadata = { title: "Add a game" };

export default function NewGame() {
  return (
    <div className="mx-auto max-w-lg card">
      <h1 className="mb-4 text-xl font-bold">Add a game</h1>
      <NewGameForm />
    </div>
  );
}
