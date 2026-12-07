/**
 * TEMPORARY client review: home-page image slots that show several candidate
 * photos in a swipeable carousel so the client can pick one. Photo 1 is the
 * image the slot uses today; the rest are free-licence candidates (sources in
 * links-air-automation/new-images/IMAGE-SOURCES.md).
 *
 * Once the client has chosen: point the slot at the chosen key, delete this
 * file's entries (or set SHOW_IMAGE_CHOICES = false) and remove the unused
 * docs/choice-* entries from lib/images.docs.json and public/img.
 */
export const SHOW_IMAGE_CHOICES = true;

/** slot id ('pillar:<href>' or a gallery manifest key) -> manifest keys, current first */
export const IMAGE_CHOICES: Record<string, string[]> = {
  'pillar:/ac-services': [
    'docs/ac-services-1.png',
    'docs/choice-ac-g01-1.jpg',
    'docs/choice-ac-g01-2.jpg',
    'docs/choice-ac-g01-3.jpg',
    'docs/choice-ac-g01-5.jpg',
    'docs/choice-ac-g01-6.jpg',
    'docs/choice-ac-g01-7.jpg',
  ],
  'pillar:/electrical-services': [
    'docs/electrical-services-1.png',
    'docs/choice-electrical-g06-2.jpg',
    'docs/choice-electrical-g06-3.jpg',
    'docs/choice-electrical-g06-4.jpg',
    'docs/choice-electrical-g06-5.jpg',
    'docs/choice-electrical-g06-6.jpg',
    'docs/choice-electrical-g06-7.jpg',
    'docs/choice-electrical-g06-8.jpg',
  ],
  'pillar:/building-and-construction': [
    'docs/building-and-construction-1.png',
    'docs/choice-building-g20-2.jpg',
    'docs/choice-building-g20-3.jpg',
    'docs/choice-building-g20-4.jpg',
    'docs/choice-building-g20-5.jpg',
    'docs/choice-building-g20-6.jpg',
    'docs/choice-building-g20-7.jpg',
    'docs/choice-building-g20-8.jpg',
  ],
  '2024/09/EV-Charger.png': [
    '2024/09/EV-Charger.png',
    'docs/choice-ev-g16-1.jpg',
    'docs/choice-ev-g16-2.jpg',
  ],
  '2024/09/Cooktop.png': [
    '2024/09/Cooktop.png',
    'docs/choice-cooktop-g15-1.jpg',
    'docs/choice-cooktop-g15-2.jpg',
    'docs/choice-cooktop-g15-3.jpg',
    'docs/choice-cooktop-g15-4.jpg',
  ],
  '2024/09/NICEIC.jpg': [
    '2024/09/NICEIC.jpg',
    'docs/choice-switchboard-g07-1.jpg',
    'docs/choice-switchboard-g07-2.jpg',
    'docs/choice-switchboard-g07-3.jpg',
    'docs/choice-switchboard-g07-4.jpg',
    'docs/choice-switchboard-g07-5.jpg',
  ],
  '2024/09/LED_lights.jpeg': [
    '2024/09/LED_lights.jpeg',
    'docs/choice-downlights-g11-1.jpg',
    'docs/choice-downlights-g11-2.jpg',
    'docs/choice-downlights-g11-3.jpg',
    'docs/choice-downlights-g11-4.jpg',
    'docs/choice-downlights-g11-5.jpg',
  ],
  '2024/09/Fan-Pic-04.jpg.webp': [
    '2024/09/Fan-Pic-04.jpg.webp',
    'docs/choice-fan-g13-1.jpg',
    'docs/choice-fan-g13-2.jpg',
    'docs/choice-fan-g13-3.jpg',
    'docs/choice-fan-g13-4.jpg',
    'docs/choice-fan-g13-5.jpg',
    'docs/choice-fan-g13-6.jpg',
  ],
};

export const choicesFor = (slot: string): string[] | null =>
  SHOW_IMAGE_CHOICES && IMAGE_CHOICES[slot]?.length > 1 ? IMAGE_CHOICES[slot] : null;
