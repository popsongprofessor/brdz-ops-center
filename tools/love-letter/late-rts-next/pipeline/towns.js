/* Approximate town centers (lat, lng) for naming risk areas "by nearby town".
   Public geography, rounded to ~0.01 deg (about 0.5 mi). Used ONLY for labels, never for math that
   feeds a number on screen. Add towns here if a label looks wrong. Verify with a live map run. */
(function (root) {
  var T = [
    // DII5 area (Elkhart / South Bend / La Porte / Plymouth / Warsaw / SW Michigan)
    ['Elkhart', 41.68, -85.98], ['South Bend', 41.68, -86.25], ['Mishawaka', 41.66, -86.16], ['Goshen', 41.58, -85.83],
    ['Osceola', 41.66, -86.08], ['Bristol', 41.72, -85.82], ['Middlebury', 41.68, -85.71], ['Granger', 41.75, -86.11],
    ['Plymouth', 41.34, -86.31], ['La Porte', 41.61, -86.72], ['Michigan City', 41.71, -86.90], ['Knox', 41.30, -86.62],
    ['Walkerton', 41.47, -86.48], ['Bremen', 41.45, -86.15], ['Nappanee', 41.44, -86.00], ['Wakarusa', 41.54, -85.99],
    ['Warsaw', 41.24, -85.85], ['Milford', 41.41, -85.85], ['Syracuse', 41.43, -85.75], ['Culver', 41.22, -86.42],
    ['North Liberty', 41.53, -86.43], ['Lakeville', 41.52, -86.27], ['La Paz', 41.46, -86.31], ['Union Mills', 41.49, -86.79],
    ['Kingsbury', 41.53, -86.70], ['New Carlisle', 41.70, -86.51], ['Rolling Prairie', 41.67, -86.62], ['Westville', 41.54, -86.90],
    ['Argos', 41.24, -86.25], ['Bourbon', 41.30, -86.12], ['Rochester', 41.06, -86.22], ['Winamac', 41.05, -86.60],
    ['North Judson', 41.21, -86.78], ['Hamlet', 41.38, -86.60], ['Koontz Lake', 41.42, -86.48], ['Leesburg', 41.33, -85.85],
    ['North Webster', 41.33, -85.70], ['Etna Green', 41.28, -86.05], ['Mentone', 41.17, -86.03], ['Ligonier', 41.47, -85.59],
    ['Shipshewana', 41.67, -85.58], ['LaGrange', 41.64, -85.42], ['Niles', 41.83, -86.25], ['Edwardsburg', 41.80, -86.08],
    ['Cassopolis', 41.91, -86.01], ['Buchanan', 41.83, -86.36], ['Dowagiac', 41.98, -86.11], ['Three Oaks', 41.80, -86.61],
    ['New Buffalo', 41.79, -86.74], ['Chesterton', 41.61, -87.06], ['Valparaiso', 41.47, -87.06],
    // DII4 area (Crown Point / Lowell / Kankakee River / Illinois line)
    ['Crown Point', 41.42, -87.37], ['Lowell', 41.29, -87.42], ['Cedar Lake', 41.36, -87.44], ['St. John', 41.45, -87.47],
    ['Schererville', 41.48, -87.45], ['Merrillville', 41.48, -87.33], ['Hobart', 41.53, -87.26], ['Dyer', 41.49, -87.52],
    ['Munster', 41.56, -87.51], ['Highland', 41.55, -87.45], ['Hebron', 41.32, -87.20], ['Kouts', 41.32, -87.03],
    ['Roselawn', 41.14, -87.32], ['Lake Village', 41.14, -87.44], ['Schneider', 41.19, -87.45], ['DeMotte', 41.20, -87.20],
    ['Wheatfield', 41.19, -87.05], ['Rensselaer', 40.94, -87.15], ['Momence', 41.16, -87.66], ['Grant Park', 41.24, -87.65],
    ['Hopkins Park', 41.07, -87.62], ['Sun River Terrace', 41.13, -87.59], ['St. Anne', 41.02, -87.71], ['Beecher', 41.34, -87.62]
  ].map(function (t) { return { name: t[0], lat: t[1], lng: t[2] }; });
  if (typeof module !== 'undefined' && module.exports) module.exports = T; else root.LR_TOWNS = T;
})(this);
