// Corridors, bridges and junctions. Small encounter budget (ambushes) at most.
export const CONNECTOR_TEMPLATES = [
  {
    id: 'corridor_straight', type: 'corridor', weight: 3, maxUses: 4, name: 'Conduit Passage',
    grid: [
      '#DD#',
      '#..#',
      '#l.#',
      '#..#',
      '#..#',
      '#..#',
      '#.l#',
      '#..#',
      '#DD#',
    ],
  },
  {
    id: 'corridor_bend', type: 'corridor', weight: 3, maxUses: 4, name: 'Bent Gallery',
    grid: [
      '#DD#    ',
      '#..#    ',
      '#..#    ',
      '#..#####',
      '#l.....D',
      '#......D',
      '########',
    ],
  },
  {
    id: 'bridge_chasm', type: 'corridor', weight: 2, maxUses: 2, name: 'Chasm Span', tags: ['bridge'],
    grid: [
      '###DD###',
      '#......#',
      '#l....l#',
      '#PP==PP#',
      '#PP==PP#',
      '#PP==PP#',
      '#PP==PP#',
      '#PP==PP#',
      '#PP==PP#',
      '#l....l#',
      '#......#',
      '###DD###',
    ],
  },
  {
    id: 'junction', type: 'corridor', weight: 2, maxUses: 3, name: 'Crossing Vestibule',
    grid: [
      '###DD###',
      '#l....l#',
      '#......#',
      'D..*...D',
      'D......D',
      '#......#',
      '#l....l#',
      '###DD###',
    ],
  },
];
