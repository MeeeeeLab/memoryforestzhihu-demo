import Link from "next/link";
import Navigation from "./navigation";
import ForestAtmosphere from "./forest-atmosphere";
import { getPresetForest } from "../prototype/memory-forest-v0.1/src/scripts/demo-data";
import "./home.css";

const features = [
  { tree: "t1", image: "well" },
  { tree: "t2", image: "harvest" },
  { tree: "t4", image: "bus" },
] as const;

export default function HomePage() {
  const { stories } = getPresetForest();
  return (
    <div className="forest-home">
      <Navigation active="/" />
      <main>
        <section className="woodland-hero" aria-labelledby="forest-title">
          <ForestAtmosphere />
          <div className="woodland-copy">
            <p className="woodland-imprint" lang="en">Memory Forest</p>
            <h1 id="forest-title" tabIndex={-1}>让回忆，<br />在林间生长。</h1>
            <p className="woodland-intro">每棵树里，都藏着一段往事。<br />循着微光，读一段与你相遇的回忆。</p>
            <Link className="woodland-entry" href="/forest">走进公共森林 <span aria-hidden="true">↗</span></Link>
          </div>
        </section>

        <section className="woodland-stories" aria-labelledby="featured-title">
          <h2 id="featured-title">精选回忆</h2>
          <div className="woodland-grid">
            {features.map(({ tree, image }) => {
              const story = stories[tree];
              return (
                <details className="woodland-story" name="selected-memory" key={tree}>
                  <summary>
                    <span className="woodland-thumbnail">
                      <img src={`/home/${image}.svg`} alt="" width="600" height="328" loading="lazy" />
                      <span className="woodland-season">{story.season}</span>
                    </span>
                    <span className="woodland-story-heading">
                      <span>{story.title}</span>
                      <span className="woodland-toggle" aria-hidden="true" />
                    </span>
                    <span className="woodland-excerpt">{story.body[0]}</span>
                  </summary>
                  <div className="woodland-prose">
                    {story.body.slice(1).map((paragraph: string) => <p key={paragraph}>{paragraph}</p>)}
                  </div>
                </details>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
