export type Photo = { src: string; alt: string; caption: string };

export const photo = (src: string, alt: string, caption: string): Photo => ({ src, alt, caption });
export const selection = (file: string, alt: string, caption: string) =>
  photo('/photos/' + file + '.webp', alt, caption);

export const grower = photo('/tree5.webp', 'A grower inspects moringa foliage', 'Grower among the moringa trees');
export const farm = photo('/farm22.webp', 'Young moringa trees in rows on reddish soil', 'Moringa field');
export const foliage = selection('sunlit-moringa', 'A mature moringa branch in sunlight', 'Sunlit moringa canopy');
export const blossoms = selection('moringa-flowers', 'Cream flowers above dark green moringa leaflets', 'Moringa flowers');
export const greenhouse = selection('field-and-greenhouse', 'A yellow flowering field in front of white greenhouse roofs', 'Flowering field and greenhouse');
export const bowl = selection('powder-and-leaves', 'A wooden bowl of green powder beside fresh leaves', 'Moringa powder and leaves');
export const texture = selection('powder-texture', 'A close view of green moringa powder on a wooden spoon', 'Powder texture');
export const powderLabel = selection('powder-label', 'Back of the 100 g moringa powder pouch', '100 g label');
export const powderPhotos = [
  selection('smoothie', 'Moringa powder pouch beside a banana smoothie', 'Smoothie'),
  selection('powder-bowl', 'Bowl of powder with a wooden spoon and moringa leaves', 'Powder and leaves'),
  selection('powder-closeup', 'Fine green powder in a ceramic bowl', 'Texture'),
];

export const galleryGroups = [
  { title: 'Around the farm', photos: [farm, greenhouse,
    selection('greenhouse-aisle', 'A central path between covered beds inside the greenhouse', 'Inside the greenhouse'),
    selection('yellow-horizon', 'A yellow flowering field with trees on the horizon', 'Flowering field at the farm')] },
  { title: 'Moringa leaves, flowers and powder', photos: [
    selection('leaf-texture', 'Close-up of small oval moringa leaflets on their stems', 'Fresh moringa leaflets'),
    blossoms, bowl, texture] },
];

export const pouch = photo('/powder_packaging.webp', 'Front of the Nexa Grow Farms moringa powder pouch', 'Powder pouch');
export const capsule = photo('/capsule.webp', 'Front of the Nexa Grow Farms moringa capsule bottle', 'Capsule bottle');
