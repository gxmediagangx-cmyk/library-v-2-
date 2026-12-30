'use client';

import {
  getMeta,
  putLocalBook,
  putLocalLesson,
  putLocalPageAnnotation,
  putLocalPdfBlob,
  putLocalSubject,
  putLocalUnit,
  setMeta,
} from './localDb';
import { createBiologySamplePdf, createPhysicsSamplePdf } from './samplePdf';
import { pageDocId } from './format';

const SEED_FLAG = 'starter_workspace_seeded_v1';

export async function ensureStarterWorkspaceSeeded(): Promise<boolean> {
  const alreadySeeded = await getMeta<boolean>(SEED_FLAG);
  if (alreadySeeded) return false;

  const now = Date.now();

  // Subject 1: Biology (shows Subject -> Unit -> Lesson + Unit Book + Lesson Book)
  const subjBio = {
    id: 'subj_bio',
    title: 'Cellular Biology',
    color: '#1B3A32',
    description: 'Core biology notes, cell energetics, and practice sets.',
    order: 0,
    updatedAt: now,
  };
  const unitBio1 = {
    id: 'unit_bio_1',
    subjectId: subjBio.id,
    title: 'Unit 1: Cell Structure & Energy',
    description: 'Membranes, respiration, and photosynthesis.',
    order: 0,
    updatedAt: now,
  };
  const unitBio2 = {
    id: 'unit_bio_2',
    subjectId: subjBio.id,
    title: 'Unit 2: Exam Review & Active Recall',
    description: 'Practice questions and summary checklists.',
    order: 1,
    updatedAt: now,
  };
  const lessonBio1 = {
    id: 'les_bio_1',
    subjectId: subjBio.id,
    unitId: unitBio1.id,
    title: 'Lesson 1: Membrane Transport',
    summary: 'Compare passive diffusion against ATP-driven active pumps.',
    order: 0,
    updatedAt: now,
  };
  const lessonBio2 = {
    id: 'les_bio_2',
    subjectId: subjBio.id,
    unitId: unitBio1.id,
    title: 'Lesson 2: Cellular Respiration',
    summary: 'Track ATP yield through glycolysis, Krebs cycle, and ETC.',
    order: 1,
    updatedAt: now,
  };

  // Subject 2: Physics (shows a Whole-Subject Reference Book attached to the entire subject)
  const subjPhys = {
    id: 'subj_phys',
    title: 'Physics & Mechanics',
    color: '#6E2B2A',
    description: 'Kinematics, forces, and conservation laws.',
    order: 1,
    updatedAt: now,
  };
  const unitPhys1 = {
    id: 'unit_phys_1',
    subjectId: subjPhys.id,
    title: 'Unit 1: Motion & Forces',
    description: 'Projectile motion and Newtons laws.',
    order: 0,
    updatedAt: now,
  };
  const lessonPhys1 = {
    id: 'les_phys_1',
    subjectId: subjPhys.id,
    unitId: unitPhys1.id,
    title: 'Lesson 1: 2D Kinematics',
    summary: 'Decompose motion into horizontal and vertical components.',
    order: 0,
    updatedAt: now,
  };

  const bioPdfBytes = createBiologySamplePdf();
  const bioBlob = new Blob([bioPdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const physPdfBytes = createPhysicsSamplePdf();
  const physBlob = new Blob([physPdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });

  const bioBook = {
    id: 'book_sample_bio',
    title: 'Cellular Biology Reference (Sample)',
    fileName: 'cellular-biology-reference.pdf',
    fileSize: bioBlob.size,
    pageCount: 4,
    scope: 'unit' as const,
    subjectId: subjBio.id,
    unitId: unitBio1.id,
    lastPage: 1,
    bookmarks: [1, 4],
    isSample: true,
    updatedAt: now,
  };

  const physBook = {
    id: 'book_sample_phys',
    title: 'Classical Mechanics Workbook (Sample)',
    fileName: 'classical-mechanics-workbook.pdf',
    fileSize: physBlob.size,
    pageCount: 3,
    scope: 'subject' as const,
    subjectId: subjPhys.id,
    lastPage: 1,
    bookmarks: [2],
    isSample: true,
    updatedAt: now - 1000,
  };

  await Promise.all([
    putLocalSubject(subjBio),
    putLocalSubject(subjPhys),
    putLocalUnit(unitBio1),
    putLocalUnit(unitBio2),
    putLocalUnit(unitPhys1),
    putLocalLesson(lessonBio1),
    putLocalLesson(lessonBio2),
    putLocalLesson(lessonPhys1),
    putLocalBook(bioBook),
    putLocalBook(physBook),
    putLocalPdfBlob(bioBook.id, bioBlob),
    putLocalPdfBlob(physBook.id, physBlob),
    // Seed one sample highlight & margin note so the user immediately sees live annotations & can test both erasers!
    putLocalPageAnnotation({
      id: pageDocId(bioBook.id, 1),
      bookId: bioBook.id,
      pageNumber: 1,
      strokes: [
        {
          id: 'demo_hl_1',
          tool: 'highlighter',
          color: '#EED27C',
          width: 22,
          opacity: 0.46,
          points: [
            { x: 0.095, y: 0.215 },
            { x: 0.56, y: 0.215 },
          ],
          createdAt: now,
        },
        {
          id: 'demo_pen_1',
          tool: 'pen',
          color: '#1B3A32',
          width: 3,
          opacity: 1,
          points: [
            { x: 0.1, y: 0.722 },
            { x: 0.42, y: 0.722 },
            { x: 0.72, y: 0.722 },
          ],
          createdAt: now,
        },
      ],
      textNotes: [
        {
          id: 'demo_txt_1',
          x: 0.1,
          y: 0.77,
          width: 0.44,
          text: 'Tip: Toggle Highlighter between Freehand & Snap to text, or trim the line above with Partial Eraser.',
          color: '#1B1917',
          fontSize: 16,
          background: 'tint',
          createdAt: now,
          updatedAt: now,
        },
      ],
      pageNote:
        'Key focus: memorize the 3 Na+ out / 2 K+ in ratio for primary active transport. Try adding your own typed summary here — everything auto-saves instantly.',
      updatedAt: now,
    }),
  ]);

  await setMeta(SEED_FLAG, true);
  return true;
}
