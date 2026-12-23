import Link from "next/link";
import { ArrowUp, ArrowUpRight } from "lucide-react";
import { CookiePreferencesTrigger } from "./CookieConsent";

type FooterLink = { label: string; href: string };

const product: FooterLink[] = [
  { label: "Overview", href: "/" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Pricing", href: "/pricing" },
];

const resources: FooterLink[] = [
  { label: "MCP docs", href: "https://modelcontextprotocol.io/docs/getting-started/intro" },
  { label: "AGENTS.md", href: "https://agents.md/" },
  { label: "Sitemap protocol", href: "https://www.sitemaps.org/protocol.html" },
];

function LinkGroup({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div>
      <h2>{title}</h2>
      <ul>
        {links.map(({ label, href }) => (
          <li key={href}>
            {href.startsWith("https://") ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {label}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            ) : (
              <Link href={href}>{label}</Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function MarketingFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <nav className="footer-directory" aria-label="Footer">
          <Link href="/" className="footer-logo" aria-label="TRACE home">trace</Link>
          <LinkGroup title="Product" links={product} />
          <LinkGroup title="Resources" links={resources} />
          <div className="footer-contact">
            <h2>Contact</h2>
            <a href="mailto:contact@traceax.dev">contact@traceax.dev</a>
          </div>
        </nav>
        <div className="footer-utilities">
          <small>© TRACE</small>
          <CookiePreferencesTrigger />
          <a href="#top">Back to top <ArrowUp size={15} aria-hidden="true" /></a>
        </div>
      </div>
    </footer>
  );
}
