/**
 * Authors and licences of the demo tree's photos (Wikimedia Commons, CC BY /
 * BY-SA / GFDL), by position on the tree. The demo tree must credit them.
 */
export interface PhotoCredit {
  position: number;
  title: string;
  page: string;
  artist: string;
  license: string;
  licenseUrl: string;
}

const CC_BY_SA_2 = 'https://creativecommons.org/licenses/by-sa/2.0/';
const CC_BY_SA_4 = 'https://creativecommons.org/licenses/by-sa/4.0/';
const CC_BY_2 = 'https://creativecommons.org/licenses/by/2.0/';
const GFDL = 'https://www.gnu.org/licenses/fdl-1.3.html';

export const DEMO_SLUG = 'demo';

export const DEMO_PHOTO_CREDITS: PhotoCredit[] = [
  {
    position: 1,
    title: 'Minion Xmas Tree 1',
    page: 'https://commons.wikimedia.org/wiki/File%3AMinion_Xmas_Tree_1_(23803541903).jpg',
    artist: 'daryl_mitchell from Saskatoon, Saskatchewan, Canada',
    license: 'CC BY-SA 2.0',
    licenseUrl: CC_BY_SA_2,
  },
  {
    position: 2,
    title: 'Торта Мињон, Minion cake',
    page: 'https://commons.wikimedia.org/wiki/File%3A%D0%A2%D0%BE%D1%80%D1%82%D0%B0_%D0%9C%D0%B8%D1%9A%D0%BE%D0%BD%2C_Minion_cake.jpg',
    artist: 'Gurman chef',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
  },
  {
    position: 3,
    title: 'Our minions are one of our popular combinations!! Banana Bongo and Bubblegum ice-cream!',
    page: 'https://commons.wikimedia.org/wiki/File%3AOur_minions_are_one_of_our_popular_combinations!!_Banana_Bongo_and_Bubblegum_ice-cream!_(19383502011).jpg',
    artist: 'Cold Rock ice creamery aspley from Aspley, Australia',
    license: 'CC BY 2.0',
    licenseUrl: CC_BY_2,
  },
  {
    position: 4,
    title: 'VietJet Airlines VN-A650 A320 in Cam Ranh Airport with Minions Livery',
    page: 'https://commons.wikimedia.org/wiki/File%3AVietJet_Airlines_VN-A650_A320_in_Cam_Ranh_Airport_with_Minions_Livery.jpg',
    artist: 'UR-SDV',
    license: 'GFDL',
    licenseUrl: GFDL,
  },
  {
    position: 5,
    title: 'Keloy',
    page: 'https://commons.wikimedia.org/wiki/File%3AKeloy.JPG',
    artist: 'Keloy',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
  },
  {
    position: 6,
    title: 'Minion stumps in Izmail, 2020.02.09',
    page: 'https://commons.wikimedia.org/wiki/File%3AMinion_stumps_in_Izmail%2C_2020.02.09.jpg',
    artist: 'VileGecko',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
  },
  {
    position: 7,
    title: 'Minion - Paynes Find',
    page: 'https://commons.wikimedia.org/wiki/File%3AMinion_-_Paynes_Find.jpg',
    artist: 'Dan arndt',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
  },
];
