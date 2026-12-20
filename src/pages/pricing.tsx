const plans: {
  name: string;
  note: string;
  price?: string;
  spec?: string;
  featured?: boolean;
  features: string[];
}[] = [
  {
    name: "Free",
    note: "Try TRACE without a subscription.",
    spec: "Pay as you go",
    features: [
      "Run a test when you need one",
      "Pay for each run",
      "AX index for that run",
      "The trace of what the agent did",
    ],
  },
  {
    name: "Pro",
    note: "For ongoing tests on your product.",
    price: "20",
    featured: true,
    features: [
      "Web and local runs",
      "Small, medium, and large models",
      "A regression check after a change",
      "Compare with other apps",
    ],
  },
  {
    name: "Team",
    note: "For a group on the same products.",
    price: "100",
    features: [
      "Shared projects and results",
      "Everything in Pro",
      "Runs the team can read together",
      "Comparisons across the group's apps",
    ],
  },
];

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3.5 8.2 6.4 11 12.5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Pricing() {
  return (
    <div className="font-sans">
      <main className="pricing">
        <h1>Pricing</h1>
        <div className="pricing-grid">
          {plans.map((plan) => (
            <article key={plan.name} className={plan.featured ? "plan is-featured" : "plan"}>
              <div className="plan-head">
                <h2>{plan.name}</h2>
                {plan.featured ? <span className="plan-badge">Popular</span> : null}
              </div>
              <p className="plan-note">{plan.note}</p>
              {plan.price ? (
                <p className="plan-price">
                  ${plan.price}
                  <span> /month</span>
                </p>
              ) : (
                <p className="plan-spec">{plan.spec}</p>
              )}
              <ul>
                {plan.features.map((feature) => (
                  <li key={feature}>
                    <Check />
                    {feature}
                  </li>
                ))}
              </ul>
              <a className="plan-cta" href="/sign-up">
                Start a test <span aria-hidden="true">→</span>
              </a>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
