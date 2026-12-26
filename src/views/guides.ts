import { escapeAttr, escapeHtml } from '../utils/html.ts';

export interface GuideDoc {
  slug: string;
  title: string;
  readTime: string;
  summary: string;
  steps: string[];
  checklist: string[];
}

export const GUIDES: GuideDoc[] = [
  {
    slug: '90-second-install',
    title: '90-Second Bubble-Free Skin Installation',
    readTime: '2 min guide',
    summary: 'Apply precision cast vinyl with clean camera alignment and zero trapped air bubbles.',
    steps: [
      'Wipe the backplate and camera island cleanly using the included lint-free microfiber cloth.',
      'Align the skin over the camera cutout first—our 3M air-release adhesive stays repositionable until pressed firmly.',
      'Smooth outward from the center toward the frame rails using even thumb pressure.',
      'Warm corners gently with your palm or 5 seconds of low warm hairdryer air and press edges flush.',
    ],
    checklist: ['Clean dry surface', 'Camera plateau aligned first', 'Air-release channels smoothed outward', 'Edges pressed 15 seconds'],
  },
  {
    slug: 'residue-free-removal',
    title: 'Zero-Residue Peel-Off Before Resale or Upgrade',
    readTime: '1 min guide',
    summary: 'Remove any skin cleanly in seconds to reveal factory-mint metal or glass for top resale value.',
    steps: [
      'Lift one lower corner gently with a fingernail or plastic card—never use a metal blade.',
      'Peel back slowly at a shallow 135-degree angle rather than yanking straight up.',
      'Wipe away any light edge dust with a dry cloth—zero alcohol or solvent needed.',
    ],
    checklist: ['Shallow peel angle', 'Zero sticky glue left behind', 'Mint-condition chassis ready for trade-in'],
  },
  {
    slug: 'surface-care-and-styling',
    title: 'Surface Care, Dust Shielding & Everyday Carry',
    readTime: '2 min guide',
    summary: 'How 0.15mm skins block pocket scratches and dust while maintaining realistic expectations.',
    steps: [
      'Clean matte carbon, topographic, and leather-grain wraps using a slightly damp microfiber cloth.',
      'Keep in mind vinyl skins defend against key swirls, desk grit, and smudges—pair with a bumper if you need drop-impact protection.',
      'Coordinate textures across Phone, MacBook, Charger, Camera, and PlayStation for one cohesive kit.',
    ],
    checklist: ['Microfiber wipe only', 'No harsh acetone cleaners', 'Scratch & dust barrier without case bulk'],
  },
];

export function renderGuidesIndex(): string {
  return `
    <section class="guides-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">ORIGINAL HARDWARE CARE GUIDES</span>
            <h1 class="page-title">Install, Care &amp; Resale Guides</h1>
          </div>
          <a href="/shop" class="btn btn-primary btn-sm">Browse All Skins &rarr;</a>
        </div>

        <div class="guides-grid">
          ${GUIDES.map(
            (g) => `
              <article class="panel-card guide-card">
                <span class="card-badge">${escapeHtml(g.readTime)}</span>
                <h2><a href="/guides/${escapeAttr(g.slug)}">${escapeHtml(g.title)}</a></h2>
                <p>${escapeHtml(g.summary)}</p>
                <a href="/guides/${escapeAttr(g.slug)}" class="link-cyan">Read Guide &rarr;</a>
              </article>
            `,
          ).join('')}
        </div>
      </div>
    </section>
  `;
}

export function renderGuideDetail(slug: string): string | null {
  const guide = GUIDES.find((g) => g.slug === slug);
  if (!guide) return null;

  return `
    <section class="guides-section">
      <div class="container narrow-container">
        <div class="breadcrumb-bar">
          <a href="/guides" class="link-muted">&larr; All Guides</a>
          <span>/</span>
          <strong>${escapeHtml(guide.title)}</strong>
        </div>

        <span class="section-eyebrow">${escapeHtml(guide.readTime)}</span>
        <h1 class="page-title">${escapeHtml(guide.title)}</h1>
        <p class="product-tagline">${escapeHtml(guide.summary)}</p>

        <div class="panel-card">
          <h2>Step-by-Step Instructions</h2>
          <ol class="guide-steps">
            ${guide.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
          </ol>
        </div>

        <div class="panel-card mt-20">
          <h2>Quick Verification Checklist</h2>
          <ul class="protection-points">
            ${guide.checklist.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
          </ul>
          <div class="mt-20">
            <a href="/shop" class="btn btn-primary btn-sm">Shop Compatible Skins &rarr;</a>
            <a href="/support" class="btn btn-outline btn-sm">Ask a Fit Question</a>
          </div>
        </div>
      </div>
    </section>
  `;
}
