const E=require('../src/engine.js');const fs=require('fs');
const F={routes:'90',c0:'14',ld:'1',sweeps:'2',fdt:'1',vto:'8',buds:'3',budNote:'(All upgraded)',pickups:'8',hub:'8',early:'Driver A',ncns:'Driver B, Driver C',lastVan:'12:35 PM'};
const L={ney:'12',dvic:'100',rts:'91',done:'7',edv:'1',signin:'1',phones:'1',roster:'1',incidents:'One pickup cancelled by customer',pace:'Brayden W (2h 14m)\nJames Q (1h 44m)\nDriver M (1h 0m)',sweeps:'SWEEPS (Sweeper 1)\n→ Driver G (Pace)\n→ Driver H (Pace)\n\nSWEEPS (Sweeper 2)\n→ Driver I (late start)',rescues:'Driver K → Driver J'};
fs.writeFileSync(__dirname+'/../samples/first-DII5-example.txt',E.buildFirst(F,'2026-12-11')+'\n');
fs.writeFileSync(__dirname+'/../samples/last-DII5-example.txt',E.buildLast(L,F,'2026-12-11')+'\n');