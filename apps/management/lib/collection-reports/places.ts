/**
 * Where a collection centre is, worked out from its Altrumo name. Names start with a route
 * ("Ambalangoda - ...") and often end with the real town ("... Baddegama"), so the last town
 * mentioned wins. Town coordinates from GeoNames (CC BY 4.0). A centre set up in the management
 * app uses its own coordinates instead (dashboard.ts).
 */
type Place = { name: string; lat: number; lng: number; also?: string[] };

const PLACES: Place[] = [
  { name: 'Ahungalla', lat: 6.3136, lng: 80.0322 },
  { name: 'Akuressa', lat: 6.1007, lng: 80.4693, also: ['Akurassa'] },
  { name: 'Ambalangoda', lat: 6.2355, lng: 80.0538 },
  { name: 'Ampegama', lat: 6.1916, lng: 80.1463 },
  { name: 'Baddegama', lat: 6.1652, lng: 80.1782 },
  { name: 'Balapitiya', lat: 6.278, lng: 80.0366 },
  { name: 'Batapola', lat: 6.2216, lng: 80.1254 },
  { name: 'Bentota', lat: 6.426, lng: 79.9958 },
  { name: 'Bogahagoda', lat: 6.0379, lng: 80.299 },
  { name: 'Boossa', lat: 6.0733, lng: 80.1577 },
  { name: 'Borakanda', lat: 6.263, lng: 80.1007 },
  { name: 'Elpitiya', lat: 6.2908, lng: 80.1626, also: ['Eliptiya'] },
  { name: 'Galle', lat: 6.0461, lng: 80.2103 },
  { name: 'Gonapinuwala', lat: 6.1458, lng: 80.1384 },
  { name: 'Habaraduwa', lat: 5.9977, lng: 80.2958 },
  { name: 'Hapugala', lat: 6.0741, lng: 80.1942 },
  { name: 'Hegoda', lat: 6.0897, lng: 80.1769 },
  { name: 'Hikkaduwa', lat: 6.1407, lng: 80.1012 },
  { name: 'Hiniduma', lat: 6.3126, lng: 80.3116 },
  { name: 'Imaduwa', lat: 6.0355, lng: 80.3857 },
  { name: 'Karapitiya', lat: 6.0722, lng: 80.2268 },
  { name: 'Kosgoda', lat: 6.338, lng: 80.0262 },
  { name: 'Kurundugaha', lat: 6.2692, lng: 80.1356 },
  { name: 'Madampagama', lat: 6.2112, lng: 80.0624 },
  { name: 'Matara', lat: 5.9485, lng: 80.5353 },
  { name: 'Nagoda', lat: 6.1958, lng: 80.2742 },
  { name: 'Neluwa', lat: 6.3757, lng: 80.3604 },
  { name: 'Pitigala', lat: 6.3517, lng: 80.2162 },
  { name: 'Poddala', lat: 6.112, lng: 80.2105 },
  { name: 'Rathgama', lat: 6.0941, lng: 80.1429, also: ['Rajgama', 'Ratgama'] },
  { name: 'Thalgaswala', lat: 6.2575, lng: 80.2754 },
  { name: 'Thawalama', lat: 6.3387, lng: 80.3437, also: ['Tawalama'] },
  { name: 'Thiniyawala', lat: 6.4179, lng: 80.311 },
  { name: 'Udugama', lat: 6.2211, lng: 80.3336 },
  { name: 'Unanvitiya', lat: 6.1604, lng: 80.2517 },
  { name: 'Unawatuna', lat: 6.0212, lng: 80.2503 },
  { name: 'Uragaha', lat: 6.3429, lng: 80.0927 },
  { name: 'Walahanduwa', lat: 6.0568, lng: 80.2475 },
  { name: 'Wanduramba', lat: 6.1305, lng: 80.2521 },
  { name: 'Wathugedara', lat: 6.2545, lng: 80.0576 },
  { name: 'Weligama', lat: 5.975, lng: 80.4297, also: ['Welligama'] },
  { name: 'Welipitiya', lat: 6.0119, lng: 80.4458 },
  { name: 'Yakkalamulla', lat: 6.1098, lng: 80.3454 },
  { name: 'Yatalamatta', lat: 6.1619, lng: 80.2766, also: ['Yatalamaththa'] }
];

/** Places named by centres that we can't put on the map for certain: no location, rather than a guess. */
const UNSURE = ['Hirigalkatiya', 'Jayanthiya', 'Mapalagama', 'Pelawaththa', 'Pelawatta', 'Pinnaduwa', 'Thanipolgaha', 'Wawlugala'];
const UNSURE_RE = new RegExp(`\\b(${UNSURE.join('|')})\\b`, 'i');

export function placeOf(centre: string): { name: string; lat: number; lng: number } | null {
  if (UNSURE_RE.test(centre)) return null;
  let found: Place | null = null;
  let at = -1;
  for (const place of PLACES) {
    for (const spelling of [place.name, ...(place.also ?? [])]) {
      const last = [...centre.matchAll(new RegExp(`\\b${spelling}\\b`, 'gi'))].at(-1)?.index ?? -1;
      if (last > at) [found, at] = [place, last];
    }
  }
  return found && { name: found.name, lat: found.lat, lng: found.lng };
}
