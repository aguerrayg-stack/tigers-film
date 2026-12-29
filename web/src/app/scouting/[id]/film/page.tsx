import GameView from "../../../games/[id]/GameView";

export const metadata = { title: "Scouting film" };

export default async function ScoutingFilm({ params, searchParams }: PageProps<"/scouting/[id]/film">) {
  return <GameView id={(await params).id} sp={await searchParams} under="scouting" />;
}
