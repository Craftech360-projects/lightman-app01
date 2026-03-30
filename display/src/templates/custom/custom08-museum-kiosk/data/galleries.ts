import type { Gallery } from '../types';

export const galleries: readonly Gallery[] = [
  {
    id: 'wipro-experience',
    name: 'The Wipro Ethos',
    color: 'var(--color-wipro-experience)',
    cardColor: '#C96D69',
    categoryId: 'origin',
    svgGroupId: 'wiproexperience',
    textGroupId: 'Layer_1-2-g-1-text-6',
    timeToExplore: '15\u201320 min',
    description:
      'The values and culture that have shaped Wipro from the beginning.',
    highlightIds: ['wipro-exp-immersive', 'wipro-exp-timeline'],
  },
  {
    id: 'prologue',
    name: 'A Very Small Company',
    color: 'var(--color-prologue)',
    cardColor: '#A67C5A',
    categoryId: 'origin',
    svgGroupId: 'Proluge',
    textGroupId: 'Layer_1-2-g-1-text-7',
    timeToExplore: '10\u201315 min',
    description:
      'Early milestones and pivotal choices that set Wipro on its path.',
    highlightIds: ['prologue-desk', 'prologue-timeline'],
  },
  {
    id: 'people-garden',
    name: 'People Garden',
    color: 'var(--color-people-garden)',
    cardColor: '#A67C5A',
    categoryId: 'origin',
    svgGroupId: 'gallery_people_garden',
    textGroupId: 'Layer_1-2-g-1-text-8',
    timeToExplore: '10\u201315 min',
    description:
      'The people, across generations, who built and shaped Wipro.',
    highlightIds: [],
  },
  {
    id: 'it-story',
    name: 'Wipro Ltd.',
    color: 'var(--color-it-story)',
    cardColor: '#6393D7',
    categoryId: 'businesses',
    svgGroupId: 'IT_Story',
    textGroupId: '',
    timeToExplore: '15\u201320 min',
    description:
      'Five decades of reinvention: from hardware beginnings to the age of Artificial Intelligence.',
    highlightIds: ['it-story-server', 'it-story-milestones'],
  },
  {
    id: 'consumer-care',
    name: 'Wipro Consumer Care & Lighting Group',
    color: 'var(--color-consumer-care)',
    cardColor: '#FFC474',
    categoryId: 'businesses',
    svgGroupId: 'Consumer_c',
    textGroupId: 'Layer_1-2-g-1-text-2',
    timeToExplore: '10\u201315 min',
    description:
      'The making of an Indian multinational: driven by Santoor, one of India\'s most trusted brands.',
    highlightIds: ['consumer-care-products', 'consumer-care-ads'],
  },
  {
    id: 'factory-experience',
    name: 'A Factory Experience',
    color: 'var(--color-factory-experience)',
    cardColor: '#639A93',
    categoryId: 'businesses',
    svgGroupId: 'FACTORY_Experience',
    textGroupId: 'Layer_1-2-g-1-text-3',
    timeToExplore: '15\u201320 min',
    description:
      'An immersive recreation of manufacturing at Wipro\'s Amalner factory.',
    highlightIds: ['factory-line', 'factory-machines'],
  },
  {
    id: 'wintrol',
    name: 'Wipro Infrastructure Engineering',
    color: 'var(--color-wintrol)',
    cardColor: '#7877C9',
    categoryId: 'businesses',
    svgGroupId: 'wintrol',
    textGroupId: 'Layer_1-2-g-1-text-4',
    timeToExplore: '10\u201315 min',
    description:
      'From a modest diversification to a global presence in precision engineering and manufacturing.',
    highlightIds: ['wintrol-innovation', 'wintrol-collab'],
  },
  {
    id: 'spirit-of-wipro',
    name: 'Spirit of Wipro',
    color: 'var(--color-spirit-of-wipro)',
    cardColor: '#57B276',
    categoryId: 'community',
    svgGroupId: 'spirit_of_Wipro',
    textGroupId: 'Layer_1-2-g-1-text-5',
    timeToExplore: '10\u201315 min',
    description:
      'How responsibility evolved into a defining part of Wipro\'s identity.',
    highlightIds: ['spirit-pillars', 'spirit-values'],
  },
  {
    id: 'foundation',
    name: 'Azim Premji Foundation',
    color: 'var(--color-foundation)',
    cardColor: '#5CB8D2',
    categoryId: 'community',
    svgGroupId: 'Foundation',
    textGroupId: 'Layer_1-2-g-1-text-1',
    timeToExplore: '10\u201315 min',
    description:
      'The Foundation\'s work across education, health, and livelihoods\u2014and its role as the majority shareholder of Wipro Limited.',
    highlightIds: ['foundation-education', 'foundation-impact'],
  },
] as const;

export const galleriesById = Object.fromEntries(
  galleries.map((g) => [g.id, g])
) as Record<string, Gallery>;

export const galleryBySvgGroupId = new Map(
  galleries.map((g) => [g.svgGroupId, g])
);
