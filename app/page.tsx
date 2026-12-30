import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'The Safety Alchemist | Inspection & Loss-Control Software',
  description:
    'Find the hazard. Prove it got fixed. The Safety Alchemist turns field audits, policy reviews, and captive scorecards into polished reports and a 7-year compliance record, then follows every finding until it is closed.',
  keywords: [
    'inspection software',
    'loss-control software',
    'EHS inspection software',
    'captive loss control platform',
    'SIG pool safety software',
    'Cal/OSHA inspection checklist',
    'H-2A housing inspection',
    'corrective action tracking',
    '7-year compliance record',
  ],
  alternates: { canonical: 'https://safetyalchemist.com/' },
  openGraph: {
    title: 'The Safety Alchemist — Find the hazard. Prove it got fixed.',
    description:
      'Turn field audits, policy reviews, and captive scorecards into polished reports and a 7-year compliance record. Admin, viewer, and client portal seats are always free.',
    url: 'https://safetyalchemist.com/',
    siteName: 'The Safety Alchemist',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'The Safety Alchemist | Inspection & Loss-Control Software',
    description:
      'Find the hazard. Prove it got fixed. 21 ready-to-use audit forms, 56+6 jurisdictions, 7-year tamper-proof records, and $0 admin/viewer/client portal seats.',
  },
};

const COMPARISON_ROWS: [string, string, string, string][] = [
  ['Regulations cited per jurisdiction', 'Look them up yourself', 'Rarely', 'Built in'],
  ['Client confirms fixes', 'Email back-and-forth', 'Usually not', 'Secure link, inspector sign-off'],
  ['Long-term record', 'Scattered files', 'Editable entries', '7-year tamper-proof record'],
  ['Captive and pool scorecards', 'Manual spreadsheets', 'Not supported', 'Built in'],
  ['Your branding on reports', 'Template by template', 'Limited', 'Your logo and colors'],
];

const FAQS: { q: string; a: string; open?: boolean }[] = [
  {
    q: 'Can I try it before I pay?',
    a: "Yes. Open the live demo with no sign-up, then create your account when you're ready.",
    open: true,
  },
  {
    q: 'Can I use my own forms?',
    a: 'Yes. Start from the 21 ready-made forms or build your own with the form builder.',
  },
  {
    q: 'Which states does it cover?',
    a: "Regulation references cover 56 state and territory jurisdictions plus federal sources, matched to each site's address.",
  },
  {
    q: 'Does it replace my safety professional?',
    a: "No. The Safety Alchemist is software your own team uses to run its inspection program. It doesn't perform inspections or certify compliance, and every regulation it cites carries a disclaimer and a verified-on date.",
  },
];

export default function PublicLandingPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: 'The Safety Alchemist',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Inspection & Loss-Control Compliance Software',
        operatingSystem: 'Web, iOS, iPadOS, Android (PWA)',
        url: 'https://safetyalchemist.com',
        description:
          'Turn field audits, policy reviews, and captive scorecards into polished reports and a 7-year compliance record, then follow every finding until it is closed.',
        offers: {
          '@type': 'Offer',
          price: '79.00',
          priceCurrency: 'USD',
          priceSpecification: {
            '@type': 'UnitPriceSpecification',
            price: '79.00',
            priceCurrency: 'USD',
            unitText: 'per inspector per month (admin, viewer, and client portal seats are always free)',
          },
        },
        publisher: {
          '@type': 'Organization',
          name: 'The Task Alchemist, LLC',
          url: 'https://thetaskalchemist.com',
        },
      },
      {
        '@type': 'Organization',
        name: 'The Task Alchemist, LLC',
        url: 'https://thetaskalchemist.com',
        brand: {
          '@type': 'Brand',
          name: 'The Safety Alchemist',
          logo: 'https://safetyalchemist.com/brand/logo.png',
        },
      },
      {
        '@type': 'FAQPage',
        mainEntity: FAQS.map(f => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ],
  };

  return (
    <div className="lp-root">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Header */}
      <header style={{ background: '#12322A', position: 'sticky', top: 0, zIndex: 40, borderBottom: '1px solid rgba(255,255,255,.08)' }}>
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
            <a href="#how" className="lp-nav-link">How it works</a>
            <a href="#who" className="lp-nav-link">Who it&apos;s for</a>
            <a href="#pricing" className="lp-nav-link">Pricing</a>
            <a href="#faq" className="lp-nav-link">FAQ</a>
            <Link href="/portal" className="lp-nav-link">Client Portal</Link>
            <Link href="/login" className="lp-nav-link">Sign in</Link>
            <Link href="/login#demo" className="lp-btn lp-btn-gold" style={{ minHeight: 44, padding: '0 20px' }}>
              Try the demo
            </Link>
          </nav>
        </div>
      </header>

      <main style={{ flex: 1 }}>
        {/* Hero */}
        <section style={{ background: '#12322A', color: '#F4F1EA' }}>
          <div
            className="lp-wrap"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 56,
              paddingTop: 72,
              paddingBottom: 96,
            }}
          >
            <div style={{ flex: '999 1 500px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>
              <div className="lp-eb" style={{ color: '#D89A3E' }}>
                Inspection &amp; loss-control software
              </div>
              <h1
                style={{
                  margin: 0,
                  fontFamily: 'var(--fh)',
                  fontWeight: 800,
                  fontSize: 'clamp(38px, 4.8vw, 62px)',
                  lineHeight: 1.05,
                  color: '#F4F1EA',
                }}
              >
                Find the hazard. Prove it got fixed.
              </h1>
              <p style={{ margin: 0, fontSize: 19, lineHeight: 1.6, color: '#CFE0D8', maxWidth: 600 }}>
                The Safety Alchemist turns field audits, policy reviews, and captive scorecards into polished reports
                and a 7-year compliance record, then follows every finding until it&apos;s closed.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, paddingTop: 6 }}>
                <Link href="/login#demo" className="lp-btn lp-btn-gold">
                  Try the live demo
                </Link>
                <Link href="/signup" className="lp-btn lp-btn-outline-light">
                  Create your account
                </Link>
              </div>
              <p style={{ margin: 0, fontSize: 14, color: '#A9C4B8' }}>
                No sign-up needed for the demo. Admin, viewer, and client portal seats are always free.
              </p>
            </div>

            {/* Hero Interactive Inspection Preview Card */}
            <div style={{ flex: '1 1 390px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  width: '100%',
                  background: '#1B4337',
                  borderRadius: 14,
                  border: '1px solid #2D5A4B',
                  padding: 18,
                  boxShadow: '0 18px 40px rgba(0, 0, 0, 0.24)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
                aria-label="Preview of an active safety inspection in The Safety Alchemist"
              >
                {/* Preview top bar */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingBottom: 10,
                    borderBottom: '1px solid rgba(207,224,216,.18)',
                  }}
                >
                  <div>
                    <div style={{ fontFamily: 'var(--fh)', fontWeight: 700, fontSize: 13.5, color: '#F4F1EA' }}>
                      AGF · Agricultural Field Audit
                    </div>
                    <div style={{ fontSize: 12, color: '#A9C4B8' }}>Salinas Cold Storage · CA</div>
                  </div>
                  <span
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#D89A3E',
                      background: 'rgba(216,154,62,.14)',
                      border: '1px solid rgba(216,154,62,.35)',
                      borderRadius: 6,
                      padding: '4px 8px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    18 / 22 items
                  </span>
                </div>

                {/* Progress bar */}
                <div style={{ height: 5, background: 'rgba(244,241,234,.14)', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ width: '82%', height: '100%', background: '#D89A3E', borderRadius: 999 }} />
                </div>

                {/* Safe row */}
                <div
                  style={{
                    background: 'rgba(11, 32, 25, 0.42)',
                    border: '1px solid rgba(207,224,216,.14)',
                    borderRadius: 9,
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: 12.5, color: '#E8F0EC', lineHeight: 1.4 }}>
                    Shade &amp; potable water stationed within 1/4 mile of harvest crew
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '.06em',
                      padding: '3px 8px',
                      borderRadius: 5,
                      background: '#1F4A3A',
                      color: '#E8F0EC',
                      border: '1px solid #3D7A62',
                      flex: 'none',
                    }}
                  >
                    SAFE
                  </span>
                </div>

                {/* Highlighted Unsafe Finding Card */}
                <div
                  style={{
                    background: '#F7F4EE',
                    color: '#1E2A26',
                    borderRadius: 10,
                    padding: 14,
                    borderLeft: '4px solid #D89A3E',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: '.06em',
                        padding: '3px 8px',
                        borderRadius: 5,
                        background: '#9E4F42',
                        color: '#FFFFFF',
                      }}
                    >
                      UNSAFE
                    </span>
                    <span
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 10,
                        fontWeight: 600,
                        padding: '3px 8px',
                        borderRadius: 5,
                        background: '#EEF3F0',
                        color: '#12322A',
                        border: '1px solid #DCE6E0',
                      }}
                    >
                      Cal/OSHA Title 8 §4070(a)
                    </span>
                    <span
                      style={{
                        marginLeft: 'auto',
                        fontFamily: 'var(--mono)',
                        fontSize: 10,
                        fontWeight: 700,
                        color: '#8A5A14',
                      }}
                    >
                      Due 14d
                    </span>
                  </div>
                  <div style={{ fontFamily: 'var(--fh)', fontWeight: 700, fontSize: 14.5, color: '#12322A', lineHeight: 1.3 }}>
                    Conveyor #2 V-belt drive missing pinch-point guard
                  </div>
                  <div style={{ fontSize: 12, color: '#44504B', lineHeight: 1.45 }}>
                    Reinstall enclosed metal guard and verify interlock before next shift starts.
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 2 }}>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        background: '#FFFFFF',
                        border: '1px solid #E4DED2',
                        borderRadius: 6,
                        padding: '3px 8px',
                        color: '#1E2A26',
                      }}
                    >
                      2 annotated photos
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        background: '#FBF2E3',
                        border: '1px solid #E8C98D',
                        borderRadius: 6,
                        padding: '3px 8px',
                        color: '#855A20',
                      }}
                    >
                      Open · Assigned
                    </span>
                  </div>
                </div>

                {/* Second Safe row */}
                <div
                  style={{
                    background: 'rgba(11, 32, 25, 0.42)',
                    border: '1px solid rgba(207,224,216,.14)',
                    borderRadius: 9,
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: 12.5, color: '#E8F0EC', lineHeight: 1.4 }}>
                    Class ABC extinguisher mounted, unobstructed &amp; current tag
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--mono)',
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '.06em',
                      padding: '3px 8px',
                      borderRadius: 5,
                      background: '#1F4A3A',
                      color: '#E8F0EC',
                      border: '1px solid #3D7A62',
                      flex: 'none',
                    }}
                  >
                    SAFE
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {['Phone & tablet', 'Works offline', 'Your branding'].map(label => (
                  <span
                    key={label}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 999,
                      background: '#1B4337',
                      color: '#E8F0EC',
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* At a Glance */}
        <section aria-label="At a glance" style={{ background: '#FFFFFF', borderBottom: '1px solid #E4DED2' }}>
          <div
            className="lp-wrap"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 24,
              paddingTop: 36,
              paddingBottom: 36,
            }}
          >
            {[
              ['21', 'ready-to-use audit forms and policy reviews'],
              ['56 + 6', 'state and territory jurisdictions, plus federal sources'],
              ['7 years', 'of tamper-proof inspection records'],
              ['$0', 'for admin, viewer, and client portal seats'],
            ].map(([value, label]) => (
              <div key={value}>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 34, color: '#12322A' }}>
                  {value}
                </div>
                <div style={{ fontSize: 14, color: '#44504B', lineHeight: 1.4, marginTop: 2 }}>{label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Sound Familiar? */}
        <section style={{ padding: '96px 0 64px' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>Sound familiar?</div>
              <h2 className="lp-h2">The inspection takes an hour. The paperwork takes the rest of the week.</h2>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24 }}>
              <div style={{ borderTop: '4px solid #12322A', paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 className="lp-ct">Reports built by hand</h3>
                <p className="lp-cp">
                  Photos in one place, notes in another, a Word template to stitch it all together after every visit.
                </p>
              </div>
              <div style={{ borderTop: '4px solid #D89A3E', paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 className="lp-ct">Findings that disappear</h3>
                <p className="lp-cp">
                  A hazard gets written up, the report gets emailed, and nobody can say whether it was ever fixed.
                </p>
              </div>
              <div style={{ borderTop: '4px solid #4B2454', paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h3 className="lp-ct">Records you can&apos;t defend</h3>
                <p className="lp-cp">
                  When a carrier, auditor, or claim asks what you found and when, the answer is buried in an inbox.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how" style={{ background: '#FFFFFF', padding: '96px 0' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>How it works</div>
              <h2 className="lp-h2">Inspect. Report. Close the loop.</h2>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 28 }}>
              {/* 01 · INSPECT */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    width: '100%',
                    minHeight: 220,
                    background: '#EEF3F0',
                    borderRadius: 12,
                    border: '1px solid #DCE6E0',
                    padding: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      background: '#FFFFFF',
                      borderRadius: 10,
                      border: '1px solid #E4DED2',
                      padding: 14,
                      boxShadow: '0 6px 18px rgba(18,50,42,.08)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontFamily: 'var(--mono)', color: '#5C6863' }}>
                      <span>ITEM 14 · GUARDING</span>
                      <span style={{ color: '#8A5A14', fontWeight: 700 }}>CA SITE</span>
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, fontFamily: 'var(--fh)', color: '#12322A', lineHeight: 1.3 }}>
                      Belt &amp; pulley nip points enclosed?
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                      <span style={{ textAlign: 'center', padding: '6px 0', borderRadius: 6, border: '1px solid #E4DED2', fontSize: 11.5, color: '#44504B' }}>
                        Safe
                      </span>
                      <span style={{ textAlign: 'center', padding: '6px 0', borderRadius: 6, background: '#9E4F42', color: '#FFFFFF', fontSize: 11.5, fontWeight: 700 }}>
                        Unsafe ✓
                      </span>
                      <span style={{ textAlign: 'center', padding: '6px 0', borderRadius: 6, border: '1px solid #E4DED2', fontSize: 11.5, color: '#44504B' }}>
                        N/A
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 10, background: '#EEF3F0', color: '#12322A', padding: '3px 7px', borderRadius: 5 }}>
                        29 CFR 1910.212 / §4070
                      </span>
                      <span style={{ fontSize: 11, color: '#855A20', background: '#FBF2E3', padding: '3px 7px', borderRadius: 5, fontWeight: 600 }}>
                        Due in 14 days
                      </span>
                    </div>
                  </div>
                </div>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 15, color: '#8A5A14' }}>
                  01 · INSPECT
                </div>
                <h3 className="lp-ct">Walk the site on your phone</h3>
                <p className="lp-cp">
                  Mark each item Safe, Unsafe, or N/A. Every Unsafe captures annotated photos, a recommendation, a due
                  date, and the regulation for that site&apos;s jurisdiction.
                </p>
              </div>

              {/* 02 · REPORT */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    width: '100%',
                    minHeight: 220,
                    background: '#EEF3F0',
                    borderRadius: 12,
                    border: '1px solid #DCE6E0',
                    padding: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      background: '#FFFFFF',
                      borderRadius: 10,
                      border: '1px solid #E4DED2',
                      overflow: 'hidden',
                      boxShadow: '0 6px 18px rgba(18,50,42,.08)',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <div
                      style={{
                        background: '#12322A',
                        color: '#F4F1EA',
                        padding: '10px 14px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        borderBottom: '3px solid #D89A3E',
                      }}
                    >
                      <span style={{ fontFamily: 'var(--fh)', fontWeight: 700, fontSize: 12 }}>
                        YOUR BRAND · PDF REPORT
                      </span>
                      <span style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 14, color: '#D89A3E' }}>
                        94 / 100
                      </span>
                    </div>
                    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {['Client', 'Carrier', 'Board'].map((tab, idx) => (
                          <span
                            key={tab}
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              padding: '3px 8px',
                              borderRadius: 5,
                              background: idx === 0 ? '#EEF3F0' : 'transparent',
                              color: idx === 0 ? '#12322A' : '#5C6863',
                              border: `1px solid ${idx === 0 ? '#12322A' : '#E4DED2'}`,
                            }}
                          >
                            {tab}
                          </span>
                        ))}
                      </div>
                      <div style={{ borderTop: '1px solid #E4DED2', paddingTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: '#1E2A26' }}>#1 Conveyor guard missing</span>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, padding: '2px 6px', borderRadius: 4, background: '#9E4F42', color: '#fff', fontWeight: 700 }}>
                          OPEN
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 12, color: '#44504B' }}>#2 Exit signage lit &amp; clear</span>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, padding: '2px 6px', borderRadius: 4, background: '#1F4A3A', color: '#fff', fontWeight: 700 }}>
                          PASS
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 15, color: '#8A5A14' }}>
                  02 · REPORT
                </div>
                <h3 className="lp-ct">Leave with the report done</h3>
                <p className="lp-cp">
                  Polished, branded PDFs are ready when you finish, with scores and findings organized for the client,
                  the carrier, and your own file.
                </p>
              </div>

              {/* 03 · CLOSE THE LOOP */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    width: '100%',
                    minHeight: 220,
                    background: '#EEF3F0',
                    borderRadius: 12,
                    border: '1px solid #DCE6E0',
                    padding: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      background: '#FFFFFF',
                      borderRadius: 10,
                      border: '1px solid #E4DED2',
                      padding: 14,
                      boxShadow: '0 6px 18px rgba(18,50,42,.08)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, fontWeight: 700, color: '#1F4A3A' }}>
                        SECURE LINK · NO PASSWORD
                      </span>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#1F4A3A' }} />
                    </div>
                    <div
                      style={{
                        background: '#F7F4EE',
                        border: '1px solid #E4DED2',
                        borderRadius: 8,
                        padding: '9px 11px',
                        fontSize: 12.5,
                        color: '#1E2A26',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <span style={{ fontWeight: 700, fontFamily: 'var(--fh)', fontSize: 12.5, color: '#12322A' }}>
                        Guard installed — photo attached
                      </span>
                      <span style={{ fontSize: 11.5, color: '#5C6863' }}>
                        Submitted by site manager · 2 days early
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: '#44504B' }}>Verified by inspector</span>
                      <span
                        style={{
                          fontFamily: 'var(--mono)',
                          fontSize: 10,
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: 5,
                          background: '#1F4A3A',
                          color: '#FFFFFF',
                        }}
                      >
                        CLOSED ✓
                      </span>
                    </div>
                  </div>
                </div>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 15, color: '#8A5A14' }}>
                  03 · CLOSE THE LOOP
                </div>
                <h3 className="lp-ct">Track every fix to the finish</h3>
                <p className="lp-cp">
                  Clients get one secure link, no password needed, to confirm each fix with a photo. Nothing closes
                  until your inspector signs off.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Who It's For */}
        <section id="who" style={{ padding: '96px 0' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>Who it&apos;s for</div>
              <h2 className="lp-h2">Built for the teams who answer for safety.</h2>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
              {[
                ['Safety consultancies', "Run every client's audits, reports, and follow-ups from one console, under your own brand."],
                ['Captives & SIG pools', 'Score members consistently and see loss-control progress across the whole pool.'],
                ['Agriculture & H-2A employers', 'Keep field, housing, and transport inspections organized across every crew and site.'],
                ['Multi-site operators', 'Construction, fleet, warehouse, and hospitality teams with one standard across every location.'],
              ].map(([title, copy]) => (
                <div
                  key={title}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: 12,
                    border: '1px solid #E4DED2',
                    padding: 28,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <h3 className="lp-ct">{title}</h3>
                  <p className="lp-cp">{copy}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Why Switch */}
        <section style={{ background: '#FFFFFF', padding: '96px 0' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>Why switch</div>
              <h2 className="lp-h2">More than a checklist app.</h2>
            </div>
            <div style={{ overflowX: 'auto', border: '1px solid #E4DED2', borderRadius: 12 }}>
              <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#F7F4EE' }}>
                    <th className="lp-th" style={{ color: '#44504B' }}>&nbsp;</th>
                    <th className="lp-th" style={{ color: '#44504B' }}>Word, Excel &amp; PDF</th>
                    <th className="lp-th" style={{ color: '#44504B' }}>Generic checklist apps</th>
                    <th className="lp-th" style={{ background: '#12322A', color: '#F4F1EA' }}>The Safety Alchemist</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_ROWS.map(([feature, manual, generic, ours]) => (
                    <tr key={feature}>
                      <td className="lp-td" style={{ fontWeight: 600, color: '#12322A' }}>{feature}</td>
                      <td className="lp-td" style={{ color: '#44504B' }}>{manual}</td>
                      <td className="lp-td" style={{ color: '#44504B' }}>{generic}</td>
                      <td className="lp-td" style={{ background: '#EEF3F0', fontWeight: 600, color: '#12322A' }}>
                        {ours}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" style={{ padding: '96px 0' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>Pricing</div>
              <h2 className="lp-h2">Pay for inspectors. Everyone else is free.</h2>
              <p className="lp-cp">Admins, viewers, and your clients&apos; portal access never cost a seat — and Enterprise includes 2 Owner seats free.</p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24 }}>
              {/* Solo */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E4DED2',
                  borderRadius: 14,
                  padding: 36,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                <h3 className="lp-ct">Solo</h3>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 40, color: '#12322A' }}>
                  $79
                  <span style={{ fontSize: 16, fontWeight: 600, color: '#44504B' }}> /inspector/month</span>
                </div>
                <p className="lp-cp">For independent consultants and single-site safety leads.</p>
                <Link href="/signup?plan=solo" className="lp-btn lp-btn-outline-dark" style={{ marginTop: 'auto' }}>
                  Get started
                </Link>
              </div>

              {/* Multi-Inspector */}
              <div
                style={{
                  background: '#12322A',
                  color: '#F4F1EA',
                  borderRadius: 14,
                  padding: 36,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  borderTop: '6px solid #D89A3E',
                  boxShadow: '0 14px 30px rgba(18,50,42,.18)',
                }}
              >
                <div className="lp-eb" style={{ color: '#D89A3E', fontSize: 13 }}>Most popular</div>
                <h3 className="lp-ct" style={{ color: '#F4F1EA' }}>Multi-Inspector</h3>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 40, color: '#D89A3E' }}>
                  $69
                  <span style={{ fontSize: 16, fontWeight: 600, color: '#CFE0D8' }}> /inspector/month</span>
                </div>
                <p className="lp-cp" style={{ color: '#CFE0D8' }}>
                  For teams of 2–9 inspectors sharing clients, forms, and reports.
                </p>
                <Link href="/signup?plan=professional" className="lp-btn lp-btn-gold" style={{ marginTop: 'auto' }}>
                  Get started
                </Link>
              </div>

              {/* Enterprise */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E4DED2',
                  borderRadius: 14,
                  padding: 36,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                <div className="lp-eb" style={{ color: '#1F4A3A', fontSize: 13 }}>2 Owner seats included free</div>
                <h3 className="lp-ct">Enterprise, Captive &amp; SIG</h3>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 800, fontSize: 40, color: '#12322A' }}>
                  Custom
                </div>
                <p className="lp-cp">
                  For 10+ field seats, pools, and white-label programs. Includes <strong>2 Workspace Owner seats FREE ($0)</strong> with full inspection, QC, and billing authority — plus unlimited $0 admin, viewer, and client portal seats.
                </p>
                <Link href="/signup?plan=enterprise" className="lp-btn lp-btn-outline-dark" style={{ marginTop: 'auto' }}>
                  Talk to us
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Built by Safety People */}
        <section style={{ background: '#FFFFFF', padding: '88px 0' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'center' }}>
            <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
              <div
                style={{
                  flex: '1 1 150px',
                  background: '#EEF3F0',
                  border: '1px solid #DCE6E0',
                  borderRadius: 12,
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 10,
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: '50%',
                    background: '#12322A',
                    color: '#D89A3E',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: 'var(--fh)',
                    fontWeight: 800,
                    fontSize: 24,
                    letterSpacing: '.02em',
                  }}
                >
                  LT
                </div>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 700, fontSize: 16, color: '#12322A' }}>
                  Lindsey Turner
                </div>
                <div style={{ fontSize: 12.5, color: '#44504B', lineHeight: 1.4 }}>
                  Co-Founder · Admin &amp; Safety
                  <span style={{ display: 'block', fontSize: 11.5, color: '#5C6863', marginTop: 2 }}>
                    22+ yrs · 200+ companies/yr
                  </span>
                </div>
              </div>

              <div
                style={{
                  flex: '1 1 150px',
                  background: '#EEF3F0',
                  border: '1px solid #DCE6E0',
                  borderRadius: 12,
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 10,
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: '50%',
                    background: '#4B2454',
                    color: '#F4F1EA',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: 'var(--fh)',
                    fontWeight: 800,
                    fontSize: 24,
                    letterSpacing: '.02em',
                  }}
                >
                  ET
                </div>
                <div style={{ fontFamily: 'var(--fh)', fontWeight: 700, fontSize: 16, color: '#12322A' }}>
                  Eric Turner
                </div>
                <div style={{ fontSize: 12.5, color: '#44504B', lineHeight: 1.4 }}>
                  Co-Founder &amp; CTO
                  <span style={{ display: 'block', fontSize: 11.5, color: '#5C6863', marginTop: 2 }}>
                    Platform &amp; Security
                  </span>
                </div>
              </div>
            </div>

            <div style={{ flex: '999 1 460px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>Built by safety people</div>
              <h2 className="lp-h2">Designed by someone who&apos;s done the paperwork.</h2>
              <p className="lp-cp">
                The Safety Alchemist comes from The Task Alchemist, LLC. Co-founder Lindsey Turner spent 12+ years in
                workplace safety and risk management, producing training and compliance documentation for 200+ companies
                a year across 27 industries. Co-founder and CTO Eric Turner builds the platform.
              </p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="lp-faq" style={{ padding: '96px 0' }}>
          <div className="lp-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 28, maxWidth: 900 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="lp-eb" style={{ color: '#8A5A14' }}>FAQ</div>
              <h2 className="lp-h2">Questions before you try it.</h2>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {FAQS.map(faq => (
                <details key={faq.q} open={faq.open}>
                  <summary>{faq.q}</summary>
                  <p className="lp-cp" style={{ marginBottom: 20 }}>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section id="start" style={{ background: '#12322A', color: '#F4F1EA', padding: '96px 0' }}>
          <div
            className="lp-wrap"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 20,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--fh)',
                fontWeight: 800,
                fontSize: 'clamp(30px, 3.6vw, 46px)',
                lineHeight: 1.1,
                maxWidth: 820,
                color: '#F4F1EA',
              }}
            >
              See your next inspection done before you leave the site.
            </h2>
            <p style={{ margin: 0, fontSize: 18, color: '#CFE0D8' }}>
              Try the live demo. No sign-up, no credit card.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 14, paddingTop: 6 }}>
              <Link href="/login#demo" className="lp-btn lp-btn-gold">
                Try the live demo
              </Link>
              <Link href="/signup" className="lp-btn lp-btn-outline-light">
                Create your account
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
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
