export const GYM = {
  name: 'KONNI MMA GYM',
  legalName: 'KONNI MMA GYM GbR',
  short: 'KONNI',
  city: 'Leipzig',
  street: 'Wittenberger Straße 15, Aufgang B',
  zip: '04129',
  country: 'Deutschland',
  email: 'info@mma-in-leipzig.de',
  legalEmail: 'info@mma-in-leipzig.de',
  phone: '+49 1522 1872354',
  phoneHref: 'tel:+4915221872354',
  whatsapp: 'https://wa.me/4915221872354',
  instagram: 'https://www.instagram.com/konnimmagym/',
  instagramHandle: '@konnimmagym',
  konradInstagram: 'https://www.instagram.com/konrad_dyrschka/',
  konradInstagramHandle: '@konrad_dyrschka',
  mehmetInstagram: 'https://www.instagram.com/memosch__/',
  mehmetInstagramHandle: '@memosch__',
  openingDate: '2026-11-02',
  partners: ['Konrad Dyrschka', 'Mehmet-Deniz Celik'] as const,
  /** Umsatzsteuer-Identifikationsnummer (§ 27a UStG) */
  vatId: 'DE465785228',
  agbStand: '15. November 2026',
  agbDate: '15.11.2026',
  privacyStand: '19. November 2026',
  mapsUrl:
    'https://www.openstreetmap.org/search?query=Wittenberger%20Stra%C3%9Fe%2015%2C%20Aufgang%20B%2C%2004129%20Leipzig',
  mapsEmbed:
    'https://www.openstreetmap.org/export/embed.html?bbox=12.3846%2C51.3564%2C12.3886%2C51.3585&layer=mapnik&marker=51.3574773%2C12.3866214',
  /** Google Unternehmensprofil — nur Link, kein Embed. */
  googleProfile: 'https://share.google/00Lw4PnXTlsVnnkKO',
  googleReviews: 'https://www.google.com/search?q=KONNI+MMA+GYM+Leipzig&kgmid=/g/11zy1q9d8k',
  logo: '/brand/konni-logo-ui.webp',
  konrad: '/brand/konrad.png',
  konradCage: '/brand/konrad-cage.jpg',
  mehmet: '/brand/mehmet.png',
  esn: {
    name: 'ESN',
    logo: '/brand/esn-logo.png',
    code: 'KONNI',
    discount: '10%',
    url: 'https://www.esn.com/instagram/KONNI/aktion',
  },
  hall: {
    cage: '/brand/halle/cage.jpg',
    cageStrip: '/brand/halle/halle-kaefig-weit.jpg',
    floor: '/brand/halle/floor.jpg',
    depth: '/brand/halle/depth.jpg',
    marks: '/brand/halle/marks.jpg',
    ropes: '/brand/halle/halle-kaefig-front.jpg',
  },
  tour: {
    video: '/brand/tour/reelgym.mp4',
    poster: '/brand/tour/reelgym-poster.jpg',
  },
  hoursNote: 'Anhand des Kursplans. Feiertage und Änderungen möglich.',
  siteBy: {
    name: 'Scholtz-Webdesign',
    url: 'https://www.scholtz-webdesign.de/',
  },
} as const

export const GYM_ADDRESS = `${GYM.street}, ${GYM.zip} ${GYM.city}`
