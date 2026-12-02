// Historic geomagnetic storms for scale (Learn page + Storm Live). Minimum
// Dst values are published estimates; older ones are uncertain (see dstNote).
export const GREAT_STORMS: { name: string; date: string; dst: number; dstNote: string; text: string }[] = [
  {
    name: "Carrington Event",
    date: "1–2 Sep 1859",
    dst: -850,
    dstNote: "estimates range from about −850 to −1,750 nT",
    text: "Aurora was reported from the Caribbean and other low-latitude places; telegraph systems failed or ran on induced current alone. It followed the first observed solar flare, seen by Richard Carrington and Richard Hodgson.",
  },
  {
    name: "Québec blackout",
    date: "13–14 Mar 1989",
    dst: -589,
    dstNote: "Kyoto Dst minimum −589 nT",
    text: "Induced currents collapsed the Hydro-Québec grid in about 90 seconds, leaving roughly six million people without power for about nine hours. Aurora was seen far south across North America.",
  },
  {
    name: "Halloween storms",
    date: "29–31 Oct 2003",
    dst: -383,
    dstNote: "Kyoto Dst about −383 nT",
    text: "A burst of major flares, including on 4 November the strongest X-ray flare on record (it saturated the GOES sensors). The storms reached G5; a power outage hit Malmö, Sweden, and aircraft were rerouted away from the poles.",
  },
  {
    name: "Gannon storm",
    date: "10–11 May 2024",
    dst: -412,
    dstNote: "Kyoto Dst about −412 nT",
    text: "The first G5 storm since 2003, with Kp 9. Aurora was photographed across Europe, much of the United States and far into the southern hemisphere, often by people who had never seen it before.",
  },
];
