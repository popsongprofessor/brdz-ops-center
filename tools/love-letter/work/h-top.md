
## ROUND 2 (Clifford, Dec 14 11:19 PM): what changed

1. **Rescue threshold = PACKAGES.** A rescue = a driver who has their own route and pulled MORE THAN 2 PACKAGES from someone else's route. Sweepers are unchanged (no own route, pulled from others). Pickups still count stops.
   - Package counts come from Cortex route-details: each stop has a `tasks[]` list, and **one DROP_OFF task = one package** (every task carries its own dimensions, weight and container id). `capture-onroad.js` now saves `pkgs` per stop (number of DROP_OFF tasks; null when the stop lists no tasks), and `late-rts-core.js` adds `pkgs` and `pkgsDone` to each `rescue.byDetail` entry (null when any of that rescuer's stops has no package count).
   - **Not yet verified against live Cortex** (no live capture was allowed). After the first live run, spot-check one route where a rescue happened: byDetail pkgs should equal the packages Cortex shows for those stops. If Cortex lists packages differently (for example one task for a multi-package stop), tell Puddleglum; it is a one-line change in capture-onroad.js.
   - Until the updated Late RTS pipeline runs live (section 6a), the page says "counted by stops; package counts unavailable" and the Pending note shows it.
2. **POST DVIC = Fleet dashboard post-trip figure against the pre-trip DVIC count.** The letter prints `41/44 POST DVIC completed (93%)`. New LetterStats metric `fleet_post_trip`: value = Fleet dashboard post-trip count, total = pre-trip DVIC count. **DISCOVERY NEEDED** (section 3b). The computed-from-DVIRs figure (section 3, metric `post_trip_pct`) stays only as a labelled FALLBACK: the page shows it as "FALLBACK computed from DVIRs" and warns when it is used.
3. The page has an on-page **Pending** note (Last letter) listing what is still waiting: Fleet dashboard post-trip, Netradyne, Packages RTS, rescue package counts / the Late RTS pipeline update. It disappears item by item as data arrives.

Test counts at this point: site engine 165, UI 50, capture scripts 40, Late RTS staged suite 460 (all pass).

---

