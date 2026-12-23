import { CodeXml } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import AgentsWord from "@/components/AgentsWord";
import HeroDrawing from "@/components/HeroDrawing";

const previewAlt = "TRACE shows a readiness score of 56 and flags issues with the sitemap and agent instructions.";

function StartTestLink() {
  return (
    <Link className="header-cta" href="/sign-up">
      Start a test
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zm4.28 10.28a.75.75 0 000-1.06l-3-3a.75.75 0 10-1.06 1.06l1.72 1.72H8.25a.75.75 0 000 1.5h5.69l-1.72 1.72a.75.75 0 101.06 1.06l3-3z"
          clipRule="evenodd"
        />
      </svg>
    </Link>
  );
}

export default function Home() {
  return (
    <main className="font-sans">
      <section className="hero">
        <div className="hero-copy">
          <h1 className="hero-title">
            Is your app ready for <AgentsWord />?
          </h1>
          <p className="hero-fact">TRACE runs an agent through your product and scores what it could finish.</p>
          <StartTestLink />
        </div>
        <HeroDrawing />
      </section>
      <div className="story">
        <section className="story-inner" id="how-it-works">
          <div>
            <h2>
              <Image className="story-mark" src="/marks/stroke.png" alt="" width={872} height={679} unoptimized />
              Where agents get stuck
            </h2>
            <p>
              Connect a GitHub repository and run a readiness test. TRACE checks your sitemap and
              agent instructions, then shows you which files need attention.
            </p>
          </div>
          <Image
            className="story-art dark:hidden"
            src="/project-overview.webp"
            alt={previewAlt}
            width={2940}
            height={1668}
            unoptimized
          />
          <Image
            className="story-art hidden dark:block"
            src="/project-overview-dark.webp"
            alt={previewAlt}
            width={2940}
            height={1668}
            unoptimized
          />
        </section>
        <section className="closing-cta" aria-labelledby="closing-title">
          <div className="grid-layer" aria-hidden="true" />
          <h2 id="closing-title">Test your app with agents<span>.</span></h2>
          <div className="closing-actions">
            <Link className="sdk-link" href="/docs">
              <CodeXml size={18} aria-hidden="true" /> Explore the SDK
            </Link>
            <StartTestLink />
          </div>
          <Image className="closing-ring" src="/marks/ring.png" alt="" width={561} height={561} unoptimized />
        </section>
      </div>
    </main>
  );
}
