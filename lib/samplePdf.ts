/**
 * Generates a real, standards-compliant multi-page PDF Uint8Array entirely offline
 * in TypeScript so new users can immediately open, read, draw on, highlight, type notes,
 * and test the Whole-Stroke and Partial Erasers before uploading a 2,000-page textbook.
 */

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

interface SamplePageContent {
  kicker: string;
  heading: string;
  paragraphs: string[];
  keyPoints: string[];
  footer: string;
  diagramLabel?: string;
}

export function buildStudyPdfBytes(title: string, pages: SamplePageContent[]): Uint8Array {
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  // 1: Catalog, 2: Pages (placeholders patched later)
  addObj('');
  addObj('');

  // 3: Helvetica, 4: Helvetica-Bold
  const fontRegular = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds: number[] = [];

  pages.forEach((p, idx) => {
    const lines: string[] = [];
    // Soft white paper page background & subtle top rule
    lines.push('0.99 0.995 1.0 rg 0 0 612 792 re f');
    lines.push('0.145 0.388 0.922 rg 54 736 504 2 re f');
    lines.push('0.88 0.91 0.95 RG 0.75 w 54 68 m 558 68 l S');

    // Kicker
    lines.push(`BT /F2 9 Tf 0.145 0.388 0.922 rg 54 714 Td (${escapePdfText(p.kicker)}) Tj ET`);

    // Heading
    lines.push(`BT /F2 22 Tf 0.06 0.09 0.16 rg 54 682 Td (${escapePdfText(p.heading)}) Tj ET`);

    // Body paragraphs
    let y = 640;
    for (const para of p.paragraphs) {
      const wrapped = wrapLine(para, 76);
      for (const line of wrapped) {
        lines.push(`BT /F1 11.5 Tf 0.18 0.23 0.30 rg 54 ${y} Td (${escapePdfText(line)}) Tj ET`);
        y -= 17;
      }
      y -= 10;
    }

    // Optional clean diagram box
    if (p.diagramLabel) {
      const boxTop = y - 8;
      const boxH = 128;
      const boxY = boxTop - boxH;
      lines.push(`0.945 0.96 0.985 rg 54 ${boxY} 504 ${boxH} re f`);
      lines.push(`0.79 0.83 0.89 RG 1 w 54 ${boxY} 504 ${boxH} re S`);

      // Simple geometric cycle / vector diagram
      const cx1 = 152;
      const cx2 = 306;
      const cx3 = 460;
      const cy = boxY + 68;
      lines.push('0.145 0.388 0.922 RG 1.5 w');
      lines.push(`${cx1 + 48} ${cy} m ${cx2 - 48} ${cy} l S`);
      lines.push(`${cx2 + 48} ${cy} m ${cx3 - 48} ${cy} l S`);
      lines.push(`0.98 0.99 1 rg ${cx1 - 44} ${cy - 22} 88 44 re B`);
      lines.push(`0.98 0.99 1 rg ${cx2 - 44} ${cy - 22} 88 44 re B`);
      lines.push(`0.98 0.99 1 rg ${cx3 - 44} ${cy - 22} 88 44 re B`);

      lines.push(`BT /F2 9.5 Tf 0.06 0.09 0.16 rg ${cx1 - 30} ${cy - 3} Td (1. Capture) Tj ET`);
      lines.push(`BT /F2 9.5 Tf 0.06 0.09 0.16 rg ${cx2 - 30} ${cy - 3} Td (2. Process) Tj ET`);
      lines.push(`BT /F2 9.5 Tf 0.06 0.09 0.16 rg ${cx3 - 26} ${cy - 3} Td (3. Output) Tj ET`);
      lines.push(
        `BT /F1 9 Tf 0.39 0.45 0.55 rg 68 ${boxY + 18} Td (${escapePdfText(p.diagramLabel)}) Tj ET`
      );
      y = boxY - 26;
    }

    // Key points box
    if (p.keyPoints.length > 0 && y > 150) {
      lines.push(`BT /F2 11 Tf 0.06 0.09 0.16 rg 54 ${y} Td (Key Study Takeaways) Tj ET`);
      y -= 20;
      for (const kp of p.keyPoints) {
        lines.push('0.85 0.47 0.02 rg ' + `56 ${y + 3} 5 5 re f`);
        const wrapped = wrapLine(kp, 72);
        for (const line of wrapped) {
          lines.push(`BT /F1 10.5 Tf 0.22 0.28 0.36 rg 70 ${y} Td (${escapePdfText(line)}) Tj ET`);
          y -= 15.5;
        }
        y -= 6;
      }
    }

    // Footer with page number
    lines.push(`BT /F1 9 Tf 0.45 0.51 0.60 rg 54 48 Td (${escapePdfText(title)}) Tj ET`);
    lines.push(`BT /F1 9 Tf 0.45 0.51 0.60 rg 474 48 Td (Page ${idx + 1} of ${pages.length}) Tj ET`);
    lines.push(`BT /F1 8.5 Tf 0.55 0.60 0.68 rg 220 48 Td (${escapePdfText(p.footer)}) Tj ET`);

    const stream = lines.join('\n');
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

function wrapLine(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      out.push(current);
      current = w;
    }
  }
  if (current) out.push(current);
  return out;
}

export function createBiologySamplePdf(): Uint8Array {
  return buildStudyPdfBytes('Cellular Biology Reference', [
    {
      kicker: 'UNIT 1  /  CELL STRUCTURE & ENERGETICS',
      heading: 'Membrane Architecture & Transport',
      paragraphs: [
        'Every eukaryotic cell maintains internal order by enclosing organelles within selectively permeable phospholipid bilayers. Hydrophobic fatty-acid tails face inward, forming a fluid barrier that restricts polar ions while permitting small nonpolar molecules such as O2 and CO2 to diffuse freely.',
        'Embedded integral membrane proteins bridge the bilayer to act as gated ion channels, active ATP-driven pumps, and signal receptors. Try highlighting key terms on this page or sketching membrane arrows directly in the margin.',
      ],
      diagramLabel: 'Figure 1.1: Simplified transmembrane signaling pathway from ligand capture to cellular response.',
      keyPoints: [
        'Passive diffusion moves solutes down their concentration gradient with zero ATP cost.',
        'Active transport (e.g., Na+/K+ pump) moves 3 Na+ out and 2 K+ in per ATP hydrolyzed.',
        'Cholesterol buffers membrane fluidity across both high and low temperature shifts.',
      ],
      footer: 'Sample Study Book',
    },
    {
      kicker: 'UNIT 1  /  LESSON 2',
      heading: 'Cellular Respiration Overview',
      paragraphs: [
        'Cellular respiration converts the chemical bond energy stored in glucose into adenosine triphosphate (ATP), the universal energy currency of living cells. The pathway spans three coordinated stages across the cytosol and mitochondrial matrix.',
        'During glycolysis, one 6-carbon glucose molecule splits into two 3-carbon pyruvate molecules, yielding a net gain of 2 ATP and 2 NADH. In the presence of oxygen, pyruvate enters the citric acid cycle before electrons drive oxidative phosphorylation.',
      ],
      diagramLabel: 'Figure 1.2: Energy flow across Glycolysis -> Citric Acid Cycle -> Electron Transport Chain.',
      keyPoints: [
        'Glycolysis occurs in the cytosol and requires no oxygen.',
        'The electron transport chain establishes a proton motive force across the inner membrane.',
        'Typical aerobic yield ranges between 30 and 32 ATP molecules per glucose.',
      ],
      footer: 'Sample Study Book',
    },
    {
      kicker: 'UNIT 1  /  LESSON 3',
      heading: 'Light Reactions & Carbon Fixation',
      paragraphs: [
        'Chloroplasts harvest solar photons inside thylakoid membranes using chlorophyll pigments grouped into Photosystems II and I. Excited electrons travel down a chain that pumps protons into the thylakoid lumen and synthesizes NADPH.',
        'In the surrounding stroma, the Calvin cycle uses ATP and NADPH to fix atmospheric CO2 into three-carbon sugars (G3P), which cells reassemble into glucose, starch, and structural cellulose.',
      ],
      keyPoints: [
        'Water splitting in Photosystem II releases molecular oxygen (O2) as a byproduct.',
        'RuBisCO catalyzes the initial carbon fixation step in the Calvin cycle.',
        'Use the Partial Eraser tool to trim just one corner of a drawn diagram without losing the rest.',
      ],
      footer: 'Sample Study Book',
    },
    {
      kicker: 'UNIT 2  /  SELF-CHECK PRACTICE',
      heading: 'Active Recall & Summary Prompts',
      paragraphs: [
        'Use the Text tool to type concise answers directly beneath each prompt, or open the Side Notes drawer to write a fuller lesson summary that auto-saves as you study.',
        '1. Compare facilitated diffusion and primary active transport across a plasma membrane.',
        '2. Explain why the proton gradient across the inner mitochondrial membrane collapses if uncoupling proteins open.',
        '3. Trace the path of a carbon atom from atmospheric CO2 to a sucrose molecule in plant leaves.',
      ],
      keyPoints: [
        'Test switching between Whole-Stroke Eraser and Partial Eraser on your practice markings.',
        'Bookmark this page to jump straight back during exam review.',
      ],
      footer: 'Sample Study Book',
    },
  ]);
}

export function createPhysicsSamplePdf(): Uint8Array {
  return buildStudyPdfBytes('Classical Mechanics Workbook', [
    {
      kicker: 'WHOLE SUBJECT  /  MECHANICS FOUNDATIONS',
      heading: 'Kinematics in Two Dimensions',
      paragraphs: [
        'Projectile motion decomposes cleanly into independent horizontal and vertical components when air resistance is negligible. Horizontal velocity remains constant, while vertical velocity accelerates downward uniformly under gravity (g = 9.81 m/s^2).',
        'Combining vector components lets you predict maximum altitude, total flight time, and horizontal range from launch speed and angle alone.',
      ],
      diagramLabel: 'Figure 2.1: Decompose motion into independent X and Y vectors before solving time of flight.',
      keyPoints: [
        'x(t) = x0 + vx0 * t (zero horizontal acceleration in ideal vacuum).',
        'y(t) = y0 + vy0 * t - 0.5 * g * t^2.',
        'Maximum range on level ground occurs at a 45-degree launch angle.',
      ],
      footer: 'Subject-Wide Reference',
    },
    {
      kicker: 'WHOLE SUBJECT  /  DYNAMICS',
      heading: 'Newtons Laws & Free-Body Diagrams',
      paragraphs: [
        'Every mechanics problem begins with a clear free-body diagram isolating the object of interest and drawing every external force acting upon it: gravity, normal force, tension, and friction.',
        'Sum forces separately along perpendicular axes chosen to align with the direction of acceleration so algebraic equations stay minimal and easy to verify.',
      ],
      keyPoints: [
        'Static friction adjusts up to mu_s * N to prevent slipping.',
        'Kinetic friction opposes sliding motion with constant magnitude mu_k * N.',
        'Net force equals mass times acceleration (F_net = m * a) along every axis.',
      ],
      footer: 'Subject-Wide Reference',
    },
    {
      kicker: 'WHOLE SUBJECT  /  ENERGY & MOMENTUM',
      heading: 'Work-Energy Theorem & Conservation',
      paragraphs: [
        'When tracking systems over curved paths or varying forces, conservation of mechanical energy offers a faster path than integrating acceleration over time. Kinetic energy (0.5 * m * v^2) trades seamlessly with gravitational and elastic potential energies.',
        'During brief collisions where external impulses are negligible, total linear momentum remains strictly conserved even when kinetic energy converts into heat or deformation.',
      ],
      keyPoints: [
        'Elastic collisions conserve both momentum and kinetic energy.',
        'Inelastic collisions conserve momentum only.',
        'Upload your own 2,000-page PDF textbook from the Library anytime — it opens locally in milliseconds.',
      ],
      footer: 'Subject-Wide Reference',
    },
  ]);
}
