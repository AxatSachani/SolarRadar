// Aurora-relevant places for /aurora/<slug> pages (SEO surface, CLAUDE.md §7).
// Coordinates are city centres to ~0.1°; the API rounds to whole degrees
// anyway (D-006). Zones are IANA names so pages show local times.

export interface City {
  slug: string;
  name: string;
  region: string; // country or state, for display
  lat: number;
  lon: number;
  tz: string;
}

const C = (name: string, region: string, lat: number, lon: number, tz: string, slug?: string): City => ({
  slug:
    slug ??
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ø/g, "o")
      .replace(/æ/g, "ae")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase(),
  name,
  region,
  lat,
  lon,
  tz,
});

export const CITIES: City[] = [
  // Norway & Svalbard
  C("Tromsø", "Norway", 69.65, 18.96, "Europe/Oslo"),
  C("Alta", "Norway", 69.97, 23.27, "Europe/Oslo"),
  C("Hammerfest", "Norway", 70.66, 23.68, "Europe/Oslo"),
  C("Kirkenes", "Norway", 69.73, 30.05, "Europe/Oslo"),
  C("Narvik", "Norway", 68.44, 17.43, "Europe/Oslo"),
  C("Svolvær", "Lofoten, Norway", 68.23, 14.57, "Europe/Oslo"),
  C("Bodø", "Norway", 67.28, 14.4, "Europe/Oslo"),
  C("Trondheim", "Norway", 63.43, 10.4, "Europe/Oslo"),
  C("Bergen", "Norway", 60.39, 5.32, "Europe/Oslo"),
  C("Oslo", "Norway", 59.91, 10.75, "Europe/Oslo"),
  C("Longyearbyen", "Svalbard", 78.22, 15.65, "Arctic/Longyearbyen"),
  // Sweden
  C("Abisko", "Sweden", 68.35, 18.83, "Europe/Stockholm"),
  C("Kiruna", "Sweden", 67.86, 20.23, "Europe/Stockholm"),
  C("Luleå", "Sweden", 65.58, 22.15, "Europe/Stockholm"),
  C("Umeå", "Sweden", 63.83, 20.26, "Europe/Stockholm"),
  C("Stockholm", "Sweden", 59.33, 18.07, "Europe/Stockholm"),
  C("Gothenburg", "Sweden", 57.71, 11.97, "Europe/Stockholm"),
  // Finland
  C("Inari", "Finland", 68.91, 27.03, "Europe/Helsinki"),
  C("Saariselkä", "Finland", 68.42, 27.41, "Europe/Helsinki"),
  C("Levi", "Finland", 67.8, 24.81, "Europe/Helsinki"),
  C("Rovaniemi", "Finland", 66.5, 25.73, "Europe/Helsinki"),
  C("Oulu", "Finland", 65.01, 25.47, "Europe/Helsinki"),
  C("Tampere", "Finland", 61.5, 23.76, "Europe/Helsinki"),
  C("Helsinki", "Finland", 60.17, 24.94, "Europe/Helsinki"),
  // Iceland, Greenland, Faroe
  C("Reykjavík", "Iceland", 64.15, -21.94, "Atlantic/Reykjavik"),
  C("Akureyri", "Iceland", 65.68, -18.09, "Atlantic/Reykjavik"),
  C("Vík", "Iceland", 63.42, -19.01, "Atlantic/Reykjavik", "vik"),
  C("Nuuk", "Greenland", 64.18, -51.69, "America/Nuuk"),
  C("Kangerlussuaq", "Greenland", 67.01, -50.69, "America/Nuuk"),
  C("Ilulissat", "Greenland", 69.22, -51.1, "America/Nuuk"),
  C("Tórshavn", "Faroe Islands", 62.01, -6.77, "Atlantic/Faroe"),
  // UK & Ireland
  C("Lerwick", "Shetland, Scotland", 60.15, -1.15, "Europe/London"),
  C("Kirkwall", "Orkney, Scotland", 58.98, -2.96, "Europe/London"),
  C("Portree", "Isle of Skye, Scotland", 57.41, -6.19, "Europe/London"),
  C("Inverness", "Scotland", 57.48, -4.22, "Europe/London"),
  C("Aberdeen", "Scotland", 57.15, -2.09, "Europe/London"),
  C("Edinburgh", "Scotland", 55.95, -3.19, "Europe/London"),
  C("Glasgow", "Scotland", 55.86, -4.25, "Europe/London"),
  C("Belfast", "Northern Ireland", 54.6, -5.93, "Europe/London"),
  C("Newcastle", "England", 54.98, -1.61, "Europe/London"),
  C("Manchester", "England", 53.48, -2.24, "Europe/London"),
  C("London", "England", 51.51, -0.13, "Europe/London"),
  C("Malin Head", "Donegal, Ireland", 55.37, -7.37, "Europe/Dublin"),
  C("Dublin", "Ireland", 53.35, -6.26, "Europe/Dublin"),
  // Continental Europe
  C("Copenhagen", "Denmark", 55.68, 12.57, "Europe/Copenhagen"),
  C("Hamburg", "Germany", 53.55, 9.99, "Europe/Berlin"),
  C("Berlin", "Germany", 52.52, 13.4, "Europe/Berlin"),
  C("Amsterdam", "Netherlands", 52.37, 4.9, "Europe/Amsterdam"),
  C("Gdańsk", "Poland", 54.35, 18.65, "Europe/Warsaw"),
  C("Tallinn", "Estonia", 59.44, 24.75, "Europe/Tallinn"),
  C("Riga", "Latvia", 56.95, 24.11, "Europe/Riga"),
  C("Vilnius", "Lithuania", 54.69, 25.28, "Europe/Vilnius"),
  C("Murmansk", "Russia", 68.97, 33.08, "Europe/Moscow"),
  C("Saint Petersburg", "Russia", 59.94, 30.31, "Europe/Moscow"),
  C("Moscow", "Russia", 55.76, 37.62, "Europe/Moscow"),
  // Canada
  C("Inuvik", "Northwest Territories", 68.36, -133.72, "America/Inuvik"),
  C("Dawson City", "Yukon", 64.06, -139.43, "America/Dawson"),
  C("Whitehorse", "Yukon", 60.72, -135.05, "America/Whitehorse"),
  C("Yellowknife", "Northwest Territories", 62.45, -114.37, "America/Edmonton"),
  C("Iqaluit", "Nunavut", 63.75, -68.52, "America/Iqaluit"),
  C("Churchill", "Manitoba", 58.77, -94.17, "America/Winnipeg"),
  C("Fort McMurray", "Alberta", 56.73, -111.38, "America/Edmonton"),
  C("Edmonton", "Alberta", 53.55, -113.49, "America/Edmonton"),
  C("Jasper", "Alberta", 52.87, -118.08, "America/Edmonton"),
  C("Banff", "Alberta", 51.18, -115.57, "America/Edmonton"),
  C("Calgary", "Alberta", 51.05, -114.07, "America/Edmonton"),
  C("Saskatoon", "Saskatchewan", 52.13, -106.67, "America/Regina"),
  C("Regina", "Saskatchewan", 50.45, -104.61, "America/Regina"),
  C("Winnipeg", "Manitoba", 49.9, -97.14, "America/Winnipeg"),
  C("Prince George", "British Columbia", 53.92, -122.75, "America/Vancouver"),
  C("Vancouver", "British Columbia", 49.28, -123.12, "America/Vancouver"),
  C("Thunder Bay", "Ontario", 48.38, -89.25, "America/Toronto"),
  C("Sudbury", "Ontario", 46.49, -80.99, "America/Toronto"),
  C("Ottawa", "Ontario", 45.42, -75.7, "America/Toronto"),
  C("Toronto", "Ontario", 43.65, -79.38, "America/Toronto"),
  C("Montreal", "Quebec", 45.5, -73.57, "America/Toronto"),
  C("Quebec City", "Quebec", 46.81, -71.21, "America/Toronto"),
  C("Halifax", "Nova Scotia", 44.65, -63.58, "America/Halifax"),
  C("St. John's", "Newfoundland", 47.56, -52.71, "America/St_Johns", "st-johns"),
  // USA
  C("Utqiaġvik", "Alaska", 71.29, -156.79, "America/Anchorage", "utqiagvik"),
  C("Coldfoot", "Alaska", 67.25, -150.18, "America/Anchorage"),
  C("Fairbanks", "Alaska", 64.84, -147.72, "America/Anchorage"),
  C("Anchorage", "Alaska", 61.22, -149.9, "America/Anchorage"),
  C("Juneau", "Alaska", 58.3, -134.42, "America/Juneau"),
  C("Seattle", "Washington", 47.61, -122.33, "America/Los_Angeles"),
  C("Spokane", "Washington", 47.66, -117.43, "America/Los_Angeles"),
  C("Portland", "Oregon", 45.52, -122.68, "America/Los_Angeles", "portland-oregon"),
  C("Glacier National Park", "Montana", 48.5, -113.98, "America/Denver"),
  C("Missoula", "Montana", 46.87, -113.99, "America/Denver"),
  C("Bozeman", "Montana", 45.68, -111.04, "America/Denver"),
  C("Boise", "Idaho", 43.62, -116.2, "America/Boise"),
  C("Salt Lake City", "Utah", 40.76, -111.89, "America/Denver"),
  C("Denver", "Colorado", 39.74, -104.99, "America/Denver"),
  C("Bismarck", "North Dakota", 46.81, -100.78, "America/Chicago"),
  C("Fargo", "North Dakota", 46.88, -96.79, "America/Chicago"),
  C("Sioux Falls", "South Dakota", 43.55, -96.73, "America/Chicago"),
  C("Duluth", "Minnesota", 46.79, -92.1, "America/Chicago"),
  C("Minneapolis", "Minnesota", 44.98, -93.27, "America/Chicago"),
  C("Marquette", "Michigan", 46.55, -87.4, "America/Detroit"),
  C("Madison", "Wisconsin", 43.07, -89.4, "America/Chicago"),
  C("Milwaukee", "Wisconsin", 43.04, -87.91, "America/Chicago"),
  C("Chicago", "Illinois", 41.88, -87.63, "America/Chicago"),
  C("Detroit", "Michigan", 42.33, -83.05, "America/Detroit"),
  C("Buffalo", "New York", 42.89, -78.88, "America/New_York"),
  C("Burlington", "Vermont", 44.48, -73.21, "America/New_York"),
  C("Bar Harbor", "Maine", 44.39, -68.2, "America/New_York"),
  C("Portland", "Maine", 43.66, -70.26, "America/New_York", "portland-maine"),
  C("Boston", "Massachusetts", 42.36, -71.06, "America/New_York"),
  C("New York", "New York", 40.71, -74.01, "America/New_York"),
  // Southern hemisphere
  C("Hobart", "Tasmania, Australia", -42.88, 147.33, "Australia/Hobart"),
  C("Launceston", "Tasmania, Australia", -41.44, 147.14, "Australia/Hobart"),
  C("Melbourne", "Victoria, Australia", -37.81, 144.96, "Australia/Melbourne"),
  C("Adelaide", "South Australia", -34.93, 138.6, "Australia/Adelaide"),
  C("Stewart Island", "New Zealand", -46.9, 168.13, "Pacific/Auckland"),
  C("Invercargill", "New Zealand", -46.41, 168.35, "Pacific/Auckland"),
  C("Dunedin", "New Zealand", -45.87, 170.5, "Pacific/Auckland"),
  C("Queenstown", "New Zealand", -45.03, 168.66, "Pacific/Auckland"),
  C("Lake Tekapo", "New Zealand", -44.0, 170.48, "Pacific/Auckland"),
  C("Christchurch", "New Zealand", -43.53, 172.64, "Pacific/Auckland"),
  C("Wellington", "New Zealand", -41.29, 174.78, "Pacific/Auckland"),
  C("Ushuaia", "Argentina", -54.8, -68.3, "America/Argentina/Ushuaia"),
  C("Punta Arenas", "Chile", -53.16, -70.91, "America/Punta_Arenas"),
];

export const citiesBySlug = new Map(CITIES.map((c) => [c.slug, c]));

/** Nearest other cities (great-circle), for internal links. */
export function nearby(c: City, n = 6): City[] {
  const r = (d: number) => (d * Math.PI) / 180;
  const dist = (a: City) =>
    Math.acos(
      Math.min(1, Math.sin(r(c.lat)) * Math.sin(r(a.lat)) + Math.cos(r(c.lat)) * Math.cos(r(a.lat)) * Math.cos(r(a.lon - c.lon))),
    );
  return CITIES.filter((a) => a.slug !== c.slug)
    .sort((a, b) => dist(a) - dist(b))
    .slice(0, n);
}
