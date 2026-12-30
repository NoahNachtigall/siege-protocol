const operator = (id, side, name, role, description, colors) => ({
  id,
  side,
  name,
  role,
  description,
  selectable: true,
  colors,
});

export const ATTACKERS = [
  operator('atk-wayfinder', 'attacker', 'Wayfinder', 'Point scout', 'A calm presence at the front of a coordinated entry.', {
    uniform: '#53695B', gear: '#28332F', accent: '#C18A4A', skin: '#C99B7D',
  }),
  operator('atk-anvil', 'attacker', 'Anvil', 'Entry specialist', 'A steady silhouette in practical, reinforced fieldwear.', {
    uniform: '#6D6252', gear: '#302D29', accent: '#B77945', skin: '#A87558',
  }),
  operator('atk-lumen', 'attacker', 'Lumen', 'Visual observer', 'Known for a bright marker against muted field colors.', {
    uniform: '#586A70', gear: '#293437', accent: '#D4B45E', skin: '#E0B99A',
  }),
  operator('atk-rivet', 'attacker', 'Rivet', 'Field technician', 'A detail-minded technician with a worn canvas look.', {
    uniform: '#70704F', gear: '#34372B', accent: '#B97A45', skin: '#BD8D6D',
  }),
  operator('atk-sable', 'attacker', 'Sable', 'Forward observer', 'A low-contrast profile in deep woodland tones.', {
    uniform: '#46544C', gear: '#252D2A', accent: '#A78458', skin: '#D0A486',
  }),
  operator('atk-meridian', 'attacker', 'Meridian', 'Team coordinator', 'A composed coordinator in cool, understated colors.', {
    uniform: '#526779', gear: '#28343D', accent: '#C49C61', skin: '#A9785D',
  }),
  operator('atk-cinder', 'attacker', 'Cinder', 'Breach support', 'A practical kit with warm, weathered accents.', {
    uniform: '#746054', gear: '#382D29', accent: '#C1784E', skin: '#D2A184',
  }),
  operator('atk-echo', 'attacker', 'Echo', 'Recon support', 'A quiet observer dressed in cool slate shades.', {
    uniform: '#5B6871', gear: '#30373C', accent: '#91A9A5', skin: '#BB8A6C',
  }),
  operator('atk-torque', 'attacker', 'Torque', 'Logistics support', 'A robust field uniform with restrained orange details.', {
    uniform: '#67634D', gear: '#302F29', accent: '#CE8650', skin: '#E0B99A',
  }),
  operator('atk-peregrine', 'attacker', 'Peregrine', 'Route planner', 'A lightweight-looking kit in pale, dusty greens.', {
    uniform: '#79816A', gear: '#3D4438', accent: '#C0A56F', skin: '#986B53',
  }),
];

export const DEFENDERS = [
  operator('def-bastion', 'defender', 'Bastion', 'Site anchor', 'A dependable presence in layered, muted fieldwear.', {
    uniform: '#52634D', gear: '#2B3429', accent: '#B98A56', skin: '#BD8D6D',
  }),
  operator('def-lockstep', 'defender', 'Lockstep', 'Perimeter watch', 'A precise watchstander in cool, dark tones.', {
    uniform: '#505F68', gear: '#293237', accent: '#B7A16C', skin: '#D0A486',
  }),
  operator('def-mosaic', 'defender', 'Mosaic', 'Visual observer', 'A measured observer with subtle contrasting panels.', {
    uniform: '#6A6655', gear: '#33332C', accent: '#91A878', skin: '#A9785D',
  }),
  operator('def-harbor', 'defender', 'Harbor', 'Support watch', 'A composed support presence in deep blue-grey.', {
    uniform: '#4D6170', gear: '#29343D', accent: '#C1985F', skin: '#E0B99A',
  }),
  operator('def-warden', 'defender', 'Warden', 'Interior patrol', 'A traditional field palette with practical dark gear.', {
    uniform: '#656B50', gear: '#30352A', accent: '#B78C56', skin: '#986B53',
  }),
  operator('def-kestrel', 'defender', 'Kestrel', 'Overwatch', 'A lightweight profile in desaturated green and slate.', {
    uniform: '#5A6A5B', gear: '#2D3731', accent: '#A9A77A', skin: '#C99B7D',
  }),
  operator('def-keystone', 'defender', 'Keystone', 'Site support', 'A sturdy uniform in warm stone and charcoal shades.', {
    uniform: '#77705E', gear: '#37352E', accent: '#C18A4A', skin: '#A87558',
  }),
  operator('def-bramble', 'defender', 'Bramble', 'Route watch', 'A subdued woodland look with earthy details.', {
    uniform: '#4B5C4B', gear: '#28332C', accent: '#9C8158', skin: '#D2A184',
  }),
  operator('def-sentinel', 'defender', 'Sentinel', 'Entry watch', 'A formal, dark uniform with restrained brass accents.', {
    uniform: '#555B65', gear: '#292D34', accent: '#C2A76C', skin: '#BB8A6C',
  }),
  operator('def-tidemark', 'defender', 'Tidemark', 'Shift lead', 'A calm shift lead in muted coastal colors.', {
    uniform: '#59716E', gear: '#2D3937', accent: '#C3A56C', skin: '#D8AD8D',
  }),
];

export const OPERATORS = [...ATTACKERS, ...DEFENDERS];

export const SKINS = [
  {
    id: 'field',
    name: 'Field',
    colors: { uniform: '#53695B', gear: '#28332F', accent: '#C18A4A', skin: '#C99B7D' },
  },
  {
    id: 'slate',
    name: 'Slate',
    colors: { uniform: '#586673', gear: '#2B333A', accent: '#A8B2B3', skin: '#C99B7D' },
  },
  {
    id: 'dune',
    name: 'Dune',
    colors: { uniform: '#88765C', gear: '#40382D', accent: '#C69B62', skin: '#C99B7D' },
  },
  {
    id: 'night',
    name: 'Night',
    colors: { uniform: '#414A59', gear: '#222831', accent: '#79939A', skin: '#C99B7D' },
  },
];

export const DEFAULT_OPERATOR = ATTACKERS[0];
export const DEFAULT_SKIN = SKINS[0];

export function getOperator(id) {
  return OPERATORS.find((entry) => entry.id === id) ?? DEFAULT_OPERATOR;
}

export function getSkin(id) {
  return SKINS.find((entry) => entry.id === id) ?? DEFAULT_SKIN;
}
