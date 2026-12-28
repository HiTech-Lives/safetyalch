import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms of Service | The Safety Alchemist',
  description:
    'Terms of Service for The Safety Alchemist, a product of The Task Alchemist, LLC, including licensing, data ownership, 7-year archival, and professional safety disclaimers.',
  alternates: { canonical: 'https://safetyalchemist.com/terms' },
};

const SECTIONS = [
  {
    heading: '1. Acceptance of Terms',
    body: [
      'By accessing or using The Safety Alchemist ("Service"), provided by The Task Alchemist, LLC ("we," "us," or "our"), you agree to be bound by these Terms of Service on behalf of yourself and the organization you represent.',
    ],
  },
  {
    heading: '2. No Legal or Licensed Safety Certification Disclaimer',
    body: [
      'The Safety Alchemist is software your own team uses to organize and run its inspection, policy-review, and loss-control program. It does not perform inspections, provide legal advice, certify regulatory compliance, or replace guidance from a licensed safety professional, Certified Safety Professional (CSP), Certified Industrial Hygienist (CIH), or qualified legal counsel.',
      'Regulatory references included in the platform cover 56 US state and territory jurisdictions plus federal sources and carry a disclaimer and verified-on date. Your organization remains solely responsible for confirming current statutory requirements and professional judgment before relying on any report or citation.',
    ],
  },
  {
    heading: '3. Accounts & Per-Inspector Seat Licensing',
    body: [
      'Subscriptions are billed based on active field inspector seats under your selected plan (Solo, Multi-Inspector, or Enterprise, Captive & SIG). Team administrator seats, read-only viewer seats, and invited member client portal access are provided at no additional seat charge.',
      'You are responsible for safeguarding account credentials, configuring appropriate role-based access controls, and ensuring authorized use across your workspace.',
    ],
  },
  {
    heading: '4. Customer Data & White-Label Branding',
    body: [
      'You retain ownership of all inspection records, photos, notes, custom forms, written policy reviews, logos, and client data you submit to the Service ("Customer Data"). You grant The Task Alchemist, LLC a limited license to host, process, display, and transmit Customer Data solely to provide and maintain the Service.',
      'Where white-label features are enabled, you confirm that you have the right to use any logos, domain names, or brand assets uploaded to your workspace.',
    ],
  },
  {
    heading: '5. 7-Year Tamper-Proof Record Archival',
    body: [
      'Submitted inspections, answers, audit logs, and verified regulatory snapshots are locked against retroactive overwrite to support 7-year compliance record integrity. You are responsible for maintaining independent backups of critical exports when required by internal policy or insurer obligations.',
    ],
  },
  {
    heading: '6. Acceptable Use',
    body: [
      'You may not misuse the Service, attempt to bypass workspace isolation or authentication controls, upload malicious scripts or unlawful content, or interfere with the security or availability of the platform.',
    ],
  },
  {
    heading: '7. Limitation of Liability & Contact',
    body: [
      'To the maximum extent permitted by law, the Service is provided "as is" and The Task Alchemist, LLC is not liable for indirect, incidental, consequential, or punitive damages, or for workplace incidents, regulatory citations, fines, or underwriting decisions resulting from your team’s field operations. Questions regarding these Terms may be directed to The Task Alchemist, LLC via https://thetaskalchemist.com.',
    ],
  },
];

export default function TermsPage() {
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
            <h1 className="lp-h2" style={{ fontSize: 'clamp(30px, 3.6vw, 44px)' }}>Terms of Service</h1>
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
