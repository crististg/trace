import AgentsWord from "@/components/AgentsWord";
import HeroDrawing from "@/components/HeroDrawing";

export default function Home() {
  return (
    <div className="font-sans">
      <section className="hero">
        <div className="hero-copy">
          <h1 className="hero-title">
            Is your app ready for <AgentsWord />?
          </h1>
          <p className="hero-fact">TRACE runs an agent through your product and scores what it could finish.</p>
          <a className="header-cta" href="/sign-up">
            Start a test
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zm4.28 10.28a.75.75 0 000-1.06l-3-3a.75.75 0 10-1.06 1.06l1.72 1.72H8.25a.75.75 0 000 1.5h5.69l-1.72 1.72a.75.75 0 101.06 1.06l3-3z"
                clipRule="evenodd"
              />
            </svg>
          </a>
        </div>
        <HeroDrawing />
      </section>
      <section className="story">
        <div className="story-inner">
          <h2>
            <img className="story-mark" src="/marks/stroke.png" alt="" width={872} height={679} />
            Find where agents stuck on your app
          </h2>
          <div className="story-art" />
        </div>
      </section>
    </div>
  );
}
