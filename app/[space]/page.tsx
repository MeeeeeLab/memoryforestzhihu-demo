import { notFound } from "next/navigation";
import Navigation from "../navigation";

const spaces = {
  forest: { title: "公共森林", hash: "" },
  "my-forest": { title: "我的森林", hash: "#my-forest" },
} as const;

type Space = keyof typeof spaces;
type PageProps = { params: Promise<{ space: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(spaces).map((space) => ({ space }));
}

export async function generateMetadata({ params }: PageProps) {
  const { space } = await params;
  if (!Object.hasOwn(spaces, space)) notFound();
  return { title: spaces[space as Space].title };
}

export default async function ForestPage({ params }: PageProps) {
  const { space } = await params;
  if (!Object.hasOwn(spaces, space)) notFound();
  const { title, hash } = spaces[space as Space];

  return (
    <>
      <Navigation active={space === "forest" ? "/forest" : "/my-forest"} />
      <main className="forest-stage" aria-label={title}>
        <iframe key={space} className="forest-frame" title={title} src={`/forest-preview/index.html${hash}`} />
      </main>
    </>
  );
}
