import GameView from "./GameView";

export default async function GamePage({ params, searchParams }: PageProps<"/games/[id]">) {
  return <GameView id={(await params).id} sp={await searchParams} under="games" />;
}
