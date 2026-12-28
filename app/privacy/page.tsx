import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy | The Safety Alchemist',
  description:
    'Privacy Policy for The Safety Alchemist, a product of The Task Alchemist, LLC, covering workspace data, inspection records, magic-link portals, and security controls.',
  alternates: { canonical: 'https://safetyalchemist.com/privacy' },
};

const SECTIONS = [
  {
    heading: '1. Who We Are',
    body: [
      'The Safety Alchemist is a safety inspection and loss-control software platform operated by The Task Alchemist, LLC ("we," "us," or "our"). This Privacy Policy explains how we collect, use, store, and safeguard information when you visit safetyalchemist.com or use our web console, field application, or client portal.',
    ],
  },
  {
    heading: '2. Information We Collect',
    body: [
      'Account & Workspace Information: Name, work email address, organization name, role, optional custom domain, white-label branding preferences, and billing contact metadata.',
      'Inspection & Compliance Records: Field audit responses, corrective-action recommendations, annotated photos, voice dictation memos, site addresses, jurisdiction codes, contact confirmation records, and written policy reviews created or uploaded by your team or invited client contacts.',
      'Authentication & Security Logs: Encrypted session identifiers, hashed passwords, MFA configuration metadata, single-use SHA-256 hashed magic-link tokens for client portal access, and immutable audit logs recording key security and compliance actions.',
    ],
  },
  {
    heading: '3. How We Use Information',
    body: [
      'We process account and inspection data strictly to operate, maintain, and secure the platform on your behalf—generating branded reports, routing corrective-action follow-ups via passwordless magic links, matching regulatory references to each site’s jurisdiction, and enforcing least-privilege access controls across isolated customer workspaces.',
      'We do not sell your personal information or inspection records, and we do not use one customer’s confidential inspection data to train models for other customers.',
    ],
  },
  {
    heading: '4. AI Features & Tenant-Configured Routing',
    body: [
      'Optional AI-assisted workflows (such as email intake parsing, Quick Capture photo pairing, or voice-to-report drafting) send only the content needed to fulfill your team’s request to the AI provider configured for your workspace. Tenant API keys stored in the platform are encrypted at rest with AES-256-GCM.',
    ],
  },
  {
    heading: '5. 7-Year Record Retention & Data Protection',
    body: [
      'To help teams maintain defensible safety and loss-control histories, submitted inspection answers, verified regulatory citations, and audit logs are preserved under database-enforced immutability controls designed for 7-year retention. Access to member client portals relies on time-limited, cryptographically hashed tokens rather than predictable URLs.',
    ],
  },
  {
    heading: '6. Cookies & Local Storage',
    body: [
      'We use HTTP-only cookies strictly necessary for authentication, workspace isolation, and portal sessions. The browser may also store non-sensitive interface preferences such as text size scaling in local storage. We do not use third-party advertising trackers.',
    ],
  },
  {
    heading: '7. Your Rights & Contact',
    body: [
      'Workspace owners and authorized contacts may request access, export, correction, or account closure subject to applicable retention requirements and immutable audit-trail obligations. For privacy questions, please reach out to The Task Alchemist, LLC via https://thetaskalchemist.com.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="lp-root">
      <header style={{ background: '#12322A', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
        <div
          className="lp-wrap"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            paddingTop: 14,
            paddingBottom: 14,
          }}
        >
          <Link href="/" className="brand-logo-pill" aria-label="The Safety Alchemist Home">
            <img src="/brand/logo.png" alt="The Safety Alchemist" />
          </Link>
          <nav
            aria-label="Main"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '12px 24px',
              fontFamily: 'var(--fh)',
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            <Link href="/" className="lp-nav-link">Home</Link>
            <Link href="/portal" className="lp-nav-link">Client Portal</Link>
            <Link href="/login" className="lp-nav-link">Sign in</Link>
            <Link href="/login#demo" className="lp-btn lp-btn-gold" style={{ minHeight: 42, padding: '0 18px' }}>
              Try the demo
            </Link>
          </nav>
        </div>
      </header>

      <main style={{ flex: 1, padding: '64px 0 88px' }}>
        <div className="lp-wrap" style={{ maxWidth: 860 }}>
          <div style={{ marginBottom: 28 }}>
            <div className="lp-eb" style={{ color: '#8A5A14', marginBottom: 10 }}>Legal</div>
            <h1 className="lp-h2" style={{ fontSize: 'clamp(30px, 3.6vw, 44px)' }}>Privacy Policy</h1>
            <p className="lp-cp" style={{ marginTop: 10, fontSize: 15 }}>
              Effective date: December 27, 2026 · The Task Alchemist, LLC
            </p>
          </div>

          <article
            style={{
              background: '#FFFFFF',
              border: '1px solid #E4DED2',
              borderRadius: 14,
              padding: '32px 36px',
              display: 'flex',
              flexDirection: 'column',
              gap: 26,
            }}
          >
            {SECTIONS.map(section => (
              <section key={section.heading} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 className="lp-ct" style={{ fontSize: 19 }}>{section.heading}</h2>
                {section.body.map((paragraph, i) => (
                  <p key={i} className="lp-cp" style={{ fontSize: 15.5 }}>{paragraph}</p>
                ))}
              </section>
            ))}
          </article>
        </div>
      </main>

      <footer style={{ background: '#0B2019', color: '#A9C4B8', padding: '40px 0' }}>
        <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 16, fontSize: 13, lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>
            The Safety Alchemist is a product of The Task Alchemist, LLC. It supports your team&apos;s own inspection
            program and does not replace guidance from a licensed safety professional.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
            <span>© 2026 The Task Alchemist, LLC</span>
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Link href="/portal" className="lp-footer-link">Client Portal</Link>
              <span>·</span>
              <Link href="/login" className="lp-footer-link">Sign In</Link>
              <span>·</span>
              <Link href="/privacy" className="lp-footer-link">Privacy</Link>
              <span>·</span>
              <Link href="/terms" className="lp-footer-link">Terms of Service</Link>
              <span>·</span>
              <a href="https://thetaskalchemist.com" target="_blank" rel="noopener noreferrer" className="lp-footer-link">
                thetaskalchemist.com
              </a>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
