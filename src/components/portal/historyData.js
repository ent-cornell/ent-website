/*
  The portal's History page. Newest semester first.

  `people` is a list because some positions are shared. Write names as they appear in
  BrothersData.js or AlumniData.js, so they link to that person in the directory.
  Past e-boards were recovered from earlier versions of this site.
*/
export const pastEboards = [
  {
    semester: "Fall 2026",
    positions: [
      { role: "President", people: ["Sadie Schnierow"] },
      { role: "VP Recruitment", people: ["Finn Clancy"] },
      { role: "VP NME", people: ["Pradhi Pakkerakari", "Sebastian Dominguez"] },
      { role: "VP Professional Events", people: ["Alix Martini"] },
      { role: "VP Professional Connects", people: ["Christine Zhou"] },
      { role: "VP Finance", people: ["Noel Blackwell"] },
      { role: "VP Marketing", people: ["Samantha Vaca"] },
      { role: "VP SBC", people: ["Mahin Hardaway"] },
      { role: "VP Brotherhood", people: ["Jackson Hutchison"] },
      { role: "VP Philanthropy", people: ["Olivia Buvanova"] },
    ],
  },
  {
    semester: "Spring 2026",
    positions: [
      { role: "President", people: ["Sadie Schnierow"] },
      { role: "VP Recruitment", people: ["Krish Patel"] },
      { role: "VP NME", people: ["Pradhi Pakkerakari", "Julius Behner"] },
      { role: "VP Professional Events", people: ["Alix Martini"] },
      { role: "VP Professional Connects", people: ["Diya Sheth"] },
      { role: "VP Finance", people: ["Noel Blackwell"] },
      { role: "VP Marketing", people: ["Samantha Vaca"] },
      { role: "VP SBC", people: ["Matt Kahn"] },
      // Jad started the semester and Finn took over by March.
      { role: "VP Brotherhood", people: ["Jad Alsouss", "Finn Clancy"] },
      { role: "VP Philanthropy", people: ["Mahin Hardaway"] },
    ],
  },
  {
    semester: "Fall 2025",
    positions: [
      { role: "President", people: ["Matt Kahn"] },
      { role: "VP Recruitment", people: ["Dillon Gordon"] },
      { role: "VP NME", people: ["Brij Garg"] },
      { role: "VP Professional Events", people: ["Sadie Schnierow"] },
      { role: "VP Professional Connects", people: ["Hongjin Fang"] },
      { role: "VP Finance", people: ["Noel Blackwell"] },
      { role: "VP Marketing", people: ["Samantha Vaca"] },
      { role: "VP SBC", people: ["Mihir Kulshreshtha"] },
      { role: "VP Brotherhood", people: ["Finn Clancy"] },
      { role: "VP Philanthropy", people: ["Shannon Lin"] },
    ],
  },
];

// Add each result like this: { place: "1st", venture: "Name", people: ["First Last"] }
export const pitchComps = [
  { semester: "Fall 2026", results: [] },
  { semester: "Spring 2026", results: [] },
];
